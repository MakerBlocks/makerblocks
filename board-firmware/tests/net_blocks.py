# board: SPOTPEARS3LCD128BOX
# What the Network, Messages, JSON, QR code and Pictures blocks call, against a small network that lives in this file.
import sys
import makerblocks_net as net
import network

net.FILE = "wifi.ini"


class Sock:
    """A socket whose other end is a script: what it is sent, and what it answers."""

    made = []
    answers = b""
    fail = None

    def __init__(self, *a):
        self.sent = b""
        self.rest = Sock.answers
        self.inbox = []
        Sock.made.append(self)

    def connect(self, where):
        if Sock.fail:
            raise OSError(Sock.fail)
        self.where = where

    def settimeout(self, t):
        pass

    def setsockopt(self, *a):
        pass

    def setblocking(self, on):
        pass

    def bind(self, where):
        pass

    def write(self, data):
        self.sent += data

    def sendto(self, data, where):
        self.sent = data
        self.where = where

    def recvfrom(self, n):
        if not self.inbox:
            raise OSError(11)
        return self.inbox.pop(0), ("192.168.1.9", 8267)

    def recv(self, n):
        data, self.rest = self.rest[:n], self.rest[n:]
        return data

    def readline(self):
        line, end, self.rest = self.rest.partition(b"\n")
        return line + end

    def close(self):
        pass


class socket:
    AF_INET = SOCK_DGRAM = SOL_SOCKET = SO_REUSEADDR = SO_BROADCAST = 0
    socket = Sock

    @staticmethod
    def getaddrinfo(host, port):
        return [(0, 0, 0, "", (host, port))]


class Reply:
    def __init__(self, status, body):
        self.status_code = status
        self.body = body
        self.raw = self
        self.headers = {"Content-Length": str(len(body))}

    def read(self, n):
        data, self.body = self.body[:n], self.body[n:]
        return data

    def close(self):
        pass


class requests:
    pages = {}

    @staticmethod
    def get(url, headers=None, timeout=None):
        if url not in requests.pages:
            return Reply(404, b"nope")
        return Reply(200, requests.pages[url])


sys.modules["socket"] = socket
sys.modules["requests"] = requests
import makerblocks_web as web
import makerblocks_json as js
import makerblocks_msg as msg

print("offline", repr(web.text("http://a/x")))
network.WLAN(0)._connected = True
network.WLAN(0)._active = True
requests.pages = {"http://a/x": b"one\r\ntwo\n", "https://a/j": b'{"weather": [{"temp": 7}, {"temp": 9}], "n": null}',
                  "http://a/bad": b"{", "http://a/big": bytes(300000), "http://a/bytes": b"\xff\xfe"}
print("text", repr(web.text("a/x")), web.lines("http://a/x"), repr(web.error()))
print("missing", repr(web.text("http://a/y")), web.lines("http://a/y"))
print("too big", repr(web.text("http://a/big")))
print("no text", repr(web.text("http://a/bytes")))
data = web.json("https://a/j")
print("json", js.get(data, "weather[2].temp"), js.get(data, "weather.1.temp"), repr(js.get(data, "n")), web.json("http://a/bad"))
Sock.answers = b"hello\nworld\n"
print("tcp", web.lines("tcp://srv:7000/GIMME"), Sock.made[-1].where, Sock.made[-1].sent)
print("connection", web.connect(1, "srv", 7000), web.send(1, "hi"), repr(web.read_line(1)), repr(web.read_line(1)),
      repr(web.read_line(1)), web.connected(1), web.send(1, "gone"))
Sock.fail = 111
print("refused", web.connect(2, "srv", 1), repr(web.error()))
Sock.fail = None

# ---- JSON -----------------------------------------------------------------------------------------------------------
o = {}
js.put(o, "a.b[1].c", 5)
js.put(o, "a.b[2]", "x")
js.put(o, "a.b[1].c", 6)
print("put", js.text(o), js.has(o, "a.b[2]"), js.has(o, "a.b[3]"), js.array(o, "a.b")[1], js.array(o), js.array(o, "nope"))
for bad in ("a.b[9]", ""):
    try:
        js.put(o, bad, 1)
    except ValueError as e:
        print("ValueError", e)
print("nothing", repr(js.get(None, "x")), js.parse("no"), repr(js.error()), js.parse("[1]"), repr(js.error()))

# ---- messages -------------------------------------------------------------------------------------------------------
print("wifi", msg.send("Grüße"), msg._sock.sent, msg._sock.where, msg.received())
me = net.name().encode()
msg._sock.inbox = [b"MBm1" + bytes((len(me),)) + me + b"my own", b"junk", b"MBm1\x05robothallo", b"MBm1\x05robot\xff",
                   b"MBm1\x05robotnoch eins"]
while msg.received():
    print("from", msg.sender(), repr(msg.text()))
print("cut", len(msg._cut("ü" * 600, 1000)), msg._cut("aü", 2))
import bluetooth

text = "Bluetooth in Teilen: äöü 123"
seen = []
b = bluetooth.BLE()
b.gap_scan = lambda *a: seen.append(("scan",) + a)
real = b.gap_advertise
b.gap_advertise = lambda interval, **kw: seen.append(kw.get("adv_data")) or real(interval, **kw)
bluetooth.BLE = lambda: b
msg.send(text, "bluetooth")
adverts = [s for s in seen if isinstance(s, bytes) and b"MB" in s]
print("parts", len(adverts), max(len(a) for a in adverts), msg._read_advertisement(adverts[0])[2:4])
for a in (adverts[1], adverts[0], adverts[0], adverts[1]):  # out of order and repeated
    if len(adverts) == 2 or True:
        s, n, part, parts, d = msg._read_advertisement(a)
        msg._take_part((b"\x99\x01", n, part, parts, d))
print("whole", msg.received("bluetooth"), repr(msg.text("bluetooth")), msg.sender("bluetooth"), msg.received("bluetooth"))
print("others'", msg._read_advertisement(b"\x02\x01\x06\x05\xff\x4c\x00\x01\x02"), msg._read_advertisement(b"\x1f\xff"))

# ---- QR codes (checked with a reader once; their fingerprint here) and pictures -------------------------------------
import hashlib
import binascii
import makerblocks_qr as qr

for t in ("A", "x" * 213, "Grüße"):
    n, m = qr.encode(t)
    print("qr", n, binascii.hexlify(hashlib.sha256(m).digest())[:16].decode())
try:
    qr.encode("x" * 214)
except ValueError as e:
    print("ValueError", e)
for kind, t in (("url", " makerblocks.github.io "), ("wifi", "My;Net, p"), ("wifi", "Open"), ("phone", "+49 (30) 1"), ("place", "1, 2"),
                ("email", "a@b.c"), ("text", " as it is ")):
    print(kind, repr(qr.content(kind, t)))
import makerblocks as mb

mb.init_display()
print("drawn", qr.draw("text", "A", 10, 10, 120), hex(mb._canvas.fb.pixel(11, 11)))

import makerblocks_image as mi

bmp = mi.Image(3, 2)
bmp.set(0, 0, 0xFF0000)
bmp.set(2, 1, 0x0000FF)
with open("p.bmp", "wb") as f:
    f.write(bmp.bmp())
p = mb.load_image("p.bmp")
print("bmp", p, hex(p.get(0, 0)), hex(p.get(2, 1)), hex(p.get(1, 1)))
requests.pages["http://a/p"] = bmp.bmp()
print("fetched", web.image("http://a/p"), web.image("http://a/nothing"), web.image("http://a/x"))
for junk in (b"BM", bmp.bmp()[:60], b"\x89PNG....", b"BM" + bytes(26) + b"\x01" + bytes(40)):
    try:
        mi.decode(junk)
    except ValueError as e:
        print("ValueError", e)
