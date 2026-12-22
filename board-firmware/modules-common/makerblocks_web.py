# makerblocks_web.py - things from the network: a text, its lines, JSON or an image from an address, and conversations with
# a TCP server.
#
# An address is "http://...", "https://...", or "tcp://host:port/what to send first" for a server that just talks: the
# text after the slash is sent with a line end (nothing when it is empty), and everything until the server closes the
# connection, or is quiet for QUIET_MS, is the answer.
#
# A fetch that fails gives an empty text, list or image and says why on the console; error() has the reason. HTTPS is
# encrypted, but MicroPython does not check who the server is.
import time

import makerblocks_net

TIMEOUT = 10
QUIET_MS = 2000
MOST = 200000  # bytes a fetch may bring; set_limit() changes it
_error = ""
_connections = {}


def error():
    """Why the last fetch or connection failed; "" when it did not."""
    return _error


def set_limit(size):
    global MOST
    MOST = int(size)


def _failed(what, why):
    global _error
    _error = "%s: %s" % (what, why)
    print(_error)


def _reason(e):
    if isinstance(e, OSError) and e.args and e.args[0] == 116:
        return "no answer in time"
    if isinstance(e, OSError) and e.args and e.args[0] == -202:
        return "no such name"
    return str(e) or type(e).__name__


def _all(read, size=None):
    """Everything read(n) gives, at most MOST bytes."""
    if size is not None and size > MOST:
        raise ValueError("%d bytes are too many (at most %d)" % (size, MOST))
    parts = []
    got = 0
    while size is None or got < size:
        part = read(2048 if size is None else min(2048, size - got))
        if not part:
            break
        got += len(part)
        if got > MOST:
            raise ValueError("more than %d bytes" % MOST)
        parts.append(part)
    return b"".join(parts)


def _tcp(address):
    rest = address[6:]
    host, _, say = rest.partition("/")
    host, _, port = host.partition(":")
    s = _open(host, int(port or 80))
    try:
        if say:
            s.write(say.encode() + b"\r\n")
        s.settimeout(QUIET_MS / 1000)

        def read(n):
            try:
                return s.recv(n)
            except OSError as e:
                if e.args[0] in (11, 110, 116):
                    return b""
                raise

        s.settimeout(TIMEOUT)
        first = s.recv(1024)
        s.settimeout(QUIET_MS / 1000)
        return first + _all(read) if first else b""
    finally:
        s.close()


def fetch(address):
    """The bytes at an address, None when they cannot be had."""
    global _error
    address = str(address).strip()
    if not makerblocks_net.connected():
        _failed(address, "the board is on no Wi-Fi network")
        return None
    try:
        if address.startswith("tcp://"):
            data = _tcp(address)
        else:
            import requests

            if "://" not in address:
                address = "http://" + address
            r = requests.get(address, headers={"User-Agent": "MakerBlocks"}, timeout=TIMEOUT)
            try:
                if r.status_code != 200:
                    raise ValueError("the server answered %d" % r.status_code)
                size = None
                for name, value in (getattr(r, "headers", None) or {}).items():
                    if name.lower() == "content-length":
                        size = int(value)
                data = _all(r.raw.read, size)
            finally:
                r.close()
    except Exception as e:
        _failed(address, _reason(e))
        return None
    _error = ""
    return data


def text(address):
    """The text at an address, "" when it cannot be had."""
    data = fetch(address)
    if data is None:
        return ""
    try:
        return data.decode()
    except (UnicodeError, ValueError):
        return "".join(chr(b) for b in data)


def lines(address):
    """The lines of the text at an address as a list."""
    t = text(address)
    return t.replace("\r\n", "\n").rstrip("\n").split("\n") if t else []


def json(address):
    """The JSON at an address as lists and objects, None when there is none."""
    import makerblocks_json

    t = text(address)
    if not t:
        return None
    value = makerblocks_json.parse(t)
    if makerblocks_json.error():
        _failed(str(address), makerblocks_json.error())
    return value


def image(address):
    """The picture (JPEG or BMP) at an address as an image, a black 1 x 1 one when it cannot be had."""
    import makerblocks_image

    data = fetch(address)
    if data is not None:
        try:
            return makerblocks_image.decode(data)
        except (ValueError, MemoryError) as e:
            _failed(str(address), _reason(e))
    return makerblocks_image.Image(1, 1)


def save(address, path):
    """Save what is at an address in a file: True when it is there."""
    data = fetch(address)
    if data is None:
        return False
    with open(str(path), "wb") as f:
        f.write(data)
    return True


# ---- conversations ----------------------------------------------------------------------------------------------------

def _open(host, port):
    import socket

    where = socket.getaddrinfo(host, int(port))[0][-1]
    s = socket.socket()
    s.settimeout(TIMEOUT)
    try:
        s.connect(where)
    except OSError:
        s.close()
        raise
    return s


def connect(n, host, port):
    """Connect to a TCP server as connection n: True when it answered."""
    global _error
    close(n)
    if not makerblocks_net.connected():
        _failed(str(host), "the board is on no Wi-Fi network")
        return False
    try:
        _connections[int(n)] = _open(str(host).strip(), port)
    except (OSError, ValueError) as e:
        _failed("%s:%s" % (host, port), _reason(e))
        return False
    _error = ""
    return True


def connected(n):
    return int(n) in _connections


def send(n, line):
    """Send a line to connection n: False when it is gone."""
    s = _connections.get(int(n))
    if s is None:
        return False
    try:
        s.write(str(line).encode() + b"\n")
        return True
    except OSError as e:
        _failed("connection %d" % int(n), _reason(e))
        close(n)
        return False


def read_line(n, seconds=5):
    """The next line of connection n, without its end; "" when none comes in time."""
    s = _connections.get(int(n))
    if s is None:
        return ""
    s.settimeout(max(0.01, float(seconds)))
    try:
        line = s.readline()
    except OSError as e:
        if e.args and e.args[0] not in (11, 110, 116):
            close(n)
        return ""
    if not line:
        close(n)  # the server hung up
        return ""
    try:
        return line.decode().rstrip("\r\n")
    except (UnicodeError, ValueError):
        return "".join(chr(b) for b in line).rstrip("\r\n")


def close(n):
    s = _connections.pop(int(n), None)
    if s is not None:
        s.close()
