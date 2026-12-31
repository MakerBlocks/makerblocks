# The simulator's `socket`: a connection to a web server, whose answer the browser gets (src/web.ts, the module `_web`). Nobody
# visits the board, and packets (SOCK_DGRAM) reach nobody.
import io
import time
from binascii import unhexlify

import _web

AF_INET = 2
SOCK_STREAM = 1
SOCK_DGRAM = 2
SOL_SOCKET = 1
SO_REUSEADDR = 4
SO_BROADCAST = 32
IPPROTO_TCP = 6
TCP_NODELAY = 1

_EAGAIN = 11
_ETIMEDOUT = 116  # as the ESP32's C library counts
_ECONNREFUSED = 111

_POLL = 3
_POLLIN = 1
_POLLOUT = 4


def getaddrinfo(host, port, family=0, type=0, proto=0, flags=0):
    return [(AF_INET, type or SOCK_STREAM, 0, "", (host, port))]


class socket(io.IOBase):
    def __init__(self, family=AF_INET, type=SOCK_STREAM, proto=0):
        self._kind = type
        self._where = None
        self._secret = False
        self._timeout = None
        self._asked = b""
        self._id = None
        self._rest = b""  # came, but was not read yet
        self._has_head = False

    def settimeout(self, seconds):
        self._timeout = seconds

    def setblocking(self, flag):
        self._timeout = None if flag else 0

    def setsockopt(self, *args):
        pass

    def connect(self, where):
        self._where = where

    def bind(self, where):
        pass

    def listen(self, backlog=1):
        pass

    def accept(self):
        self._until(lambda: False)

    def recvfrom(self, size):
        self._until(lambda: False)

    def sendto(self, data, where):
        first, _, last = where[0].partition(".")
        # to one computer; a call to all in the network (broadcast, multicast) is heard by no other board
        if last and not where[0].endswith(".255") and not (first.isdigit() and 224 <= int(first) < 240):
            self._where = where
            self._refuse("raw")
        return len(data)

    def _refuse(self, why):
        _web.refuse(self._where[0], why)

    def _until(self, ready):
        """Wait as long as the timeout says."""
        begin = time.ticks_ms()
        while not ready():
            if self._timeout == 0:
                raise OSError(_EAGAIN, "EAGAIN")
            if self._timeout is not None and time.ticks_diff(time.ticks_ms(), begin) >= self._timeout * 1000:
                if self._id is None and self._where:
                    self._refuse("raw")
                raise OSError(_ETIMEDOUT, "ETIMEDOUT")
            time.sleep_ms(5)

    def write(self, data):
        self._asked += data.encode() if isinstance(data, str) else bytes(data)
        first, end, _ = self._asked.partition(b"\n")
        if self._id is None and end and b" HTTP/1." not in first:
            self._refuse("raw")
            raise OSError(_ECONNREFUSED, "ECONNREFUSED")
        if self._id is None and end and not first.startswith(b"GET /"):
            self._refuse("sending")
            raise OSError(_ECONNREFUSED, "ECONNREFUSED")
        head, end, _ = self._asked.partition(b"\r\n\r\n")
        if self._id is None and end:
            lines = head.decode().split("\r\n")
            about = {}
            for line in lines[1:]:
                name, _, value = line.partition(":")
                about[name.lower()] = value.strip()
            host = about.get("host") or "%s:%d" % self._where
            self._id = _web.open(("https://" if self._secret else "http://") + host + lines[0].split(" ")[1], about.get("range", ""))
        return len(data)

    send = write

    def sendall(self, data):
        self.write(data)

    def _more(self):
        """Whether something can be read, be it the end."""
        if self._rest:
            return True
        if self._id is None:
            return False
        state = _web.state(self._id)
        if state == 2:
            raise OSError(_ECONNREFUSED, "ECONNREFUSED")
        if state == 0:
            return False
        if not self._has_head:
            self._has_head = True
            self._rest = _web.head(self._id).encode()
            return True
        came = _web.read(self._id, 4096)
        if came is None:
            return True
        self._rest = unhexlify(came)
        return bool(self._rest)

    def recv(self, size):
        self._until(self._more)
        part = self._rest[:size]
        self._rest = self._rest[size:]
        return part

    def read(self, size=-1):
        """None when nothing is there and the socket does not wait, as MicroPython's does; else all that was asked for."""
        if self._timeout == 0:
            try:
                return self.recv(4096 if size < 0 else size)
            except OSError as e:
                if e.args[0] == _EAGAIN:
                    return None
                raise
        parts = []
        while size:
            part = self.recv(4096 if size < 0 else size)
            if not part:
                break
            parts.append(part)
            if size > 0:
                size -= len(part)
        return b"".join(parts)

    def readinto(self, buf, size=-1):
        part = self.read(len(buf) if size < 0 else min(size, len(buf)))
        if part is None:
            return None
        buf[: len(part)] = part
        return len(part)

    def readline(self):
        line = b""
        while not line.endswith(b"\n"):
            part = self.recv(1)
            if not part:
                break
            line += part
        return line

    def makefile(self, mode="rb", buffering=0):
        return self

    def ioctl(self, request, arg):
        if request != _POLL:
            return 0
        ready = _POLLOUT if self._where else 0
        try:
            if self._more():
                ready |= _POLLIN
        except OSError:
            ready |= _POLLIN
        return ready & arg

    def close(self):
        if self._id is not None:
            _web.close(self._id)
            self._id = None
        self._where = None
