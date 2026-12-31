# The simulator's `requests`: only getting what is at an address, over its `socket`.
import socket

import _web


class Response:
    def __init__(self, sock):
        self.raw = sock
        self.status_code = int(sock.readline().split(b" ")[1])
        self.headers = {}
        while True:
            line = sock.readline().decode().strip()
            if not line:
                break
            name, _, value = line.partition(":")
            self.headers[name] = value.strip()
        self._content = None

    @property
    def content(self):
        if self._content is None:
            self._content = self.raw.read()
            self.close()
        return self._content

    @property
    def text(self):
        return self.content.decode()

    def json(self):
        import json

        return json.loads(self.content)

    def close(self):
        self.raw.close()


def get(url, headers=None, timeout=None, **kwargs):
    kind, _, rest = url.partition("://")
    if kind not in ("http", "https"):
        raise ValueError("Unsupported protocol: " + kind)
    host, _, path = rest.partition("/")
    sock = socket.socket()
    sock.settimeout(timeout)
    sock._secret = kind == "https"
    sock.connect((host, 0))
    sock.write("GET /%s HTTP/1.0\r\nHost: %s\r\n\r\n" % (path, host))
    try:
        return Response(sock)
    except OSError:
        sock.close()
        raise


def _send(url, *args, **kwargs):
    host = url.partition("://")[2].partition("/")[0]
    _web.refuse(host, "sending")
    raise OSError(111, "ECONNREFUSED")


post = put = patch = delete = _send
