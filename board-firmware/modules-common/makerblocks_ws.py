# makerblocks_ws.py - the board's REPL over Wi-Fi: a WebSocket on port 8266 that the editor uses like the USB cable, in
# the background while a program runs.
#
#   GET /            a page that says which board this is
#   GET /info        {"name": ..., "board": ...}, for the editor to see that the board is on
#   WebSocket /      the board sends {"nonce": hex, ...}; the editor answers with the hex HMAC-SHA256 of the nonce, its
#                    key the board's code (makerblocks_net.code()); "ok", then the REPL's bytes in binary messages,
#                    and a text message "." every 3 s: a board that was reset says no goodbye, so silence means it
# The code itself never crosses the network. After five wrong answers the board refuses everyone for a minute.
import binascii
import hashlib
import io
import json
import os
import socket
import time

import makerblocks_net

PORT = 8266
_SO_CALLBACK = 20  # MicroPython: setsockopt(SOL_SOCKET, 20, function) calls it when the socket has something
_MP_STREAM_POLL = 3
_MAX_WRONG = 5
_LOCK_MS = 60000
_BEAT_MS = 3000

_server = None
_link = None  # the editor's connection
_wrong = 0
_locked_at = 0
_beat = None


def hmac(key, message):
    key = key + bytes(64 - len(key))
    inner = hashlib.sha256(bytes(b ^ 0x36 for b in key) + message).digest()
    return hashlib.sha256(bytes(b ^ 0x5C for b in key) + inner).digest()


def _accept_key(key):
    d = hashlib.sha1(key + b"258EAFA5-E914-47DA-95CA-C5AB0DC85B11").digest()
    return binascii.b2a_base64(d)[:-1]


class Kept(io.IOBase):
    """The console while no editor is connected: keeps the last of what the program printed, so that the error of a
    program that stops right after its upload is not lost while the editor connects again."""

    def __init__(self, size=1024):
        self._buf = bytearray(size)
        self._at = 0
        self._full = False

    def write(self, buf):
        n = len(buf)
        size = len(self._buf)
        part = memoryview(buf)[-size:]
        first = min(len(part), size - self._at)
        self._buf[self._at:self._at + first] = part[:first]
        rest = len(part) - first
        if rest:
            self._buf[:rest] = part[first:]
        self._full = self._full or self._at + len(part) >= size
        self._at = (self._at + len(part)) % size
        return n

    def readinto(self, buf):
        return None

    def ioctl(self, op, arg):
        return arg & 4 if op == _MP_STREAM_POLL else 0

    def _take(self):
        """What was kept, once."""
        text = bytes(self._buf[self._at:]) + bytes(self._buf[:self._at]) if self._full else bytes(self._buf[:self._at])
        self._at, self._full = 0, False
        return text


class Link(io.IOBase):
    """One editor: the stream os.dupterm() reads and writes, and firmware updates read (makerblocks_update.py)."""

    def __init__(self, sock):
        import websocket

        self.sock = sock
        self.ws = websocket.websocket(sock)
        self.nonce = os.urandom(16)
        self.open = False  # the editor proved it knows the code
        self._repl = True
        self._rx = b""
        self._before = None  # the stream the REPL used until now (Bluetooth)
        self._send(1, json.dumps({"makerblocks": 1, "name": makerblocks_net.name(), "board": board(),
                                  "nonce": binascii.hexlify(self.nonce).decode()}))
        sock.settimeout(0)
        sock.setsockopt(socket.SOL_SOCKET, _SO_CALLBACK, self._ready)

    def _send(self, opcode, data):
        """One whole message. A client that stopped reading would hold the program up, so it is dropped."""
        if self.sock is None:
            return
        n = len(data)
        head = bytes((0x80 | opcode, n)) if n < 126 else bytes((0x80 | opcode, 126, n >> 8, n & 0xFF))
        try:
            self.sock.settimeout(1)
            self.sock.write(head)
            self.sock.write(data)
            self.sock.settimeout(0)
        except OSError:
            self.close()

    def _fill(self):
        if self._rx or self.sock is None:
            return
        try:
            data = self.ws.read(1024)
        except OSError:
            data = b""
        if data is None:
            return
        if data:
            self._rx = data
        else:
            self.close()

    def _ready(self, _):
        """Something came before the link is open: the answer to the nonce."""
        self._fill()
        if self._rx:
            answer, self._rx = self._rx, b""
            self._check(answer)

    @property
    def repl(self):
        """Whether the bytes are the REPL's; False while a firmware update reads them itself."""
        return self._repl

    @repl.setter
    def repl(self, on):
        self._repl = on
        if self.sock is not None:
            # The C function itself: called from Python, a Ctrl-C it finds would be raised in that Python function
            # and lost, and the program would run on.
            self.sock.setsockopt(socket.SOL_SOCKET, _SO_CALLBACK, os.dupterm_notify if on else None)

    def _check(self, answer):
        global _link, _wrong, _locked_at
        want = binascii.hexlify(hmac(makerblocks_net.code().encode(), self.nonce))
        if answer.strip() != want:
            _wrong += 1
            if _wrong >= _MAX_WRONG:
                _locked_at = time.ticks_ms()
            self._send(1, "wrong code")
            self.close()
            return
        _wrong = 0
        if _link is not None and _link is not self:
            _link.close()  # the editor's page was reloaded: the newer connection is the one that counts
        _link = self
        self.open = True
        self._send(1, "ok")
        self._before = os.dupterm(self)
        kept = self._before._take() if hasattr(self._before, "_take") else b""
        if kept and b"raw REPL;" not in kept:  # a tool's own exchange over USB would confuse the editor's
            self._send(2, kept)
        self.repl = True
        _start_beat()

    # ---- the stream ------------------------------------------------------------------------------
    def readinto(self, buf):
        self._fill()
        if not self._rx:
            return None
        n = min(len(buf), len(self._rx))
        buf[:n] = self._rx[:n]
        self._rx = self._rx[n:]
        return n

    def write(self, buf):
        for i in range(0, len(buf), 1024):
            self._send(2, memoryview(buf)[i:i + 1024])
        return len(buf)

    def ioctl(self, op, arg):
        if op == _MP_STREAM_POLL:
            return arg & (4 | (1 if self._rx else 0))
        return 0

    def close(self):
        global _link
        sock, self.sock = self.sock, None
        if sock is None:
            return
        try:
            sock.setsockopt(socket.SOL_SOCKET, _SO_CALLBACK, None)
            sock.close()
        except OSError:
            pass
        if self.open:
            self.open = False
            os.dupterm(self._before)
        if _link is self:
            _link = None
            _beat.deinit()


def _start_beat():
    global _beat
    import machine

    if _beat is None:
        _beat = machine.Timer(-1)
    _beat.init(mode=machine.Timer.PERIODIC, period=_BEAT_MS, callback=_send_beat)


def _send_beat(_):
    if _link is not None:
        _link._send(1, ".")


def board():
    try:
        import makerblocks_board

        return makerblocks_board.BOARD
    except ImportError:
        return ""


def _reply(sock, kind, body):
    sock.write(b"HTTP/1.1 200 OK\r\nContent-Type: %s; charset=utf-8\r\nContent-Length: %d\r\n"
               b"Access-Control-Allow-Origin: *\r\nConnection: close\r\n\r\n" % (kind, len(body)))
    sock.write(body)


def _serve(sock):
    """One request: True when it became a WebSocket."""
    line = sock.readline()
    key = None
    while True:
        h = sock.readline()
        if not h or h == b"\r\n":
            break
        if h.lower().startswith(b"sec-websocket-key:"):
            key = h.split(b":", 1)[1].strip()
    if key and not (_wrong >= _MAX_WRONG and time.ticks_diff(time.ticks_ms(), _locked_at) < _LOCK_MS):
        sock.write(b"HTTP/1.1 101 Switching Protocols\r\nUpgrade: websocket\r\nConnection: Upgrade\r\n"
                   b"Sec-WebSocket-Accept: " + _accept_key(key) + b"\r\n\r\n")
        Link(sock)
        return True
    if key:
        sock.write(b"HTTP/1.1 429 Too Many Requests\r\nConnection: close\r\n\r\n")
    elif line.startswith(b"GET /info "):
        _reply(sock, b"application/json", json.dumps({"makerblocks": 1, "name": makerblocks_net.name(),
                                                      "board": board()}).encode())
    elif line.startswith(b"GET / "):
        _reply(sock, b"text/html", (
            "<!DOCTYPE html><meta name=viewport content='width=device-width'><title>MakerBlocks</title>"
            "<h1>%s</h1><p>%s</p><p><a href='https://makerblocks.github.io/'>makerblocks.github.io</a></p>"
            % (makerblocks_net.name(), board())).encode())
    else:
        sock.write(b"HTTP/1.1 404 Not Found\r\nConnection: close\r\n\r\n")
    return False


def _accept(server):
    try:
        sock, _ = server.accept()
    except OSError:
        return
    kept = False
    try:
        sock.settimeout(2)
        kept = _serve(sock)
    except Exception:
        pass  # a broken or unfinished request is the client's business, never the program's
    if not kept:
        sock.close()


def start():
    """Listen for the editor, once; Wi-Fi may join later."""
    global _server
    if _server is None:
        s = socket.socket(socket.AF_INET, socket.SOCK_STREAM)
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        s.bind(("", PORT))
        s.listen(1)
        s.setsockopt(socket.SOL_SOCKET, _SO_CALLBACK, _accept)
        _server = s
        before = os.dupterm(Kept())
        if before is not None:  # Bluetooth keeps the console's last lines itself (ble_serial.py)
            os.dupterm(before)


def stop():
    global _server
    if _link is not None:
        _link.close()
    if _server is not None:
        _server.setsockopt(socket.SOL_SOCKET, _SO_CALLBACK, None)
        _server.close()
        _server = None


def link():
    """The editor's connection, or None."""
    return _link
