# board: ESP32S3DEVKIT
# The board-link pack's driver (openblocks/packages/makerblocks-boards/packs/board-link/board_link.py): two UARTs whose wires
# cross, a radio that loses, repeats and spoils frames, and a device that sends lines and packets.
import sys

sys.path.append(__file__.rsplit("/", 1)[0] + "/../../openblocks/packages/makerblocks-boards/packs/board-link")

import time

now = [1000]
time.ticks_ms, time.ticks_diff, time.ticks_add = lambda: now[0], lambda a, b: a - b, lambda a, b: a + b

import machine


class Timer:
    PERIODIC = 1
    running = None

    def __init__(self, n):
        pass

    def init(self, mode, period, callback):
        print("timer", period)
        Timer.running = callback

    def deinit(self):
        print("timer off")
        Timer.running = None


machine.Timer = Timer

import makerblocks


class Uart:
    def __init__(self):
        self.box, self.other = bytearray(), None

    def init(self, **kw):
        print("UART", sorted(kw.items()))

    def write(self, data):
        self.other.box.extend(data)
        return len(data)

    def any(self):
        return len(self.box)

    def read(self, n):
        n = min(n, 7)  # frames come in pieces
        data, self.box = bytes(self.box[:n]), self.box[n:]
        return data


uarts = {1: Uart(), 2: Uart()}
uarts[1].other, uarts[2].other = uarts[2], uarts[1]
makerblocks.enable_uart = lambda n, tx, rx, baud=115200: print("enable", n, tx, rx, baud) or uarts[n]
makerblocks.uart = lambda n=1: uarts[n]
import board_link as bl

bl._me = lambda: "robot"
bl.setup_wire(1, 17, 18)
bl.setup_wire(2, 4, 5)

print("-- values")
for v in (42, -1.5, "hé llo", True, [1, "a", 2.5], b"\x00\xb5\x4c\xff", "", "50", "-2.5", "007"):
    print(bl.send(1, "v", v), bl.arrived(2, "v"), repr(bl.value()), bl.name(), bl.sender(), bl.arrived(2, "v"))

print("-- several askers")
bl.send(1, "speed", 5)
bl.send(1, "stop")
bl.send(1, "speed", 7)
print(bl.arrived(2, "stop"), bl.arrived(2, "stop"))
print([(bl.arrived(2, "speed"), bl.value()) for _ in range(3)])
got = []
while bl.arrived(2):
    got.append(bl.name())
print(got[-3:], bl.arrived(2, "other"))
for i in range(40):
    bl.send(1, "many", i)
got = []
while bl.arrived(2, "many"):
    got.append(bl.value())
print("the last", len(got), got[0], got[-1])

print("-- damage")
uarts[2].box.extend(b"noise\xb5\xb5\x4c\xff\xff..")
uarts[1].write(b"\xb5")
bl.send(1, "after", 1)
print(bl.arrived(2, "after"))
frame = bytearray(bl._frame(bl.MESSAGE, 9, b"abc\x01a\x04damgj1"))
frame[12] ^= 1
uarts[1].write(frame)
bl.send(1, "good", 2)
print(bl.arrived(2, "damg"), bl.arrived(2, "good"), bl.link(2).damaged > 0)
try:
    bl.send(1, "long", "x" * 1100)
except ValueError as e:
    print(e)

print("-- connected")
print(bl.connected(1), bl.connected(2))
now[0] += 4000
bl._links[1].greeted = bl._links[2].greeted = now[0]
print(bl.connected(1), bl.connected(2))
now[0] += 1000
print(bl.connected(2), bl.connected(1), bl.connected(2))

print("-- password")
bl.protect(1, "secret")
bl.send(1, "p", "hidden")
print(bl.arrived(2, "p"))
bl.protect(2, "wrong")
bl.send(1, "p", "hidden")
print(bl.arrived(2, "p"))
bl.protect(2, "secret")
for v in ("", "x" * 100, 3):
    bl.send(1, "p", v)
    print(bl.arrived(2, "p"), bl.value() == v)
bl.protect(1, "")
bl.protect(2, "")

print("-- radio")
air = []
makerblocks.radio_on = lambda channel=None: print("radio on")
makerblocks.radio_send = lambda data: air.append(bytes(data)) or True
makerblocks._radio_drain = lambda e: None
joined = [True]
channels = []
makerblocks._radio_sta = type(
    "Sta", (), {"isconnected": staticmethod(lambda: joined[0]), "config": staticmethod(lambda _: channels[-1] if channels else 11)}
)
makerblocks.radio_set_channel = channels.append
bl.setup_radio(3, 7)
print("group", makerblocks._radio_group, makerblocks._radio_hook is bl._from_radio)
bl.send(3, "hi", 1)
while Timer.running:
    Timer.running(None)
sent = air[1:]
print(len(air), len(set(sent)), len(sent))


def hear(data):
    makerblocks._radio_push(bytes((7,)) + data)


other = lambda f: bl._frame(f[4], f[5], b"abc" + bytes(f[9:-2]))  # as if another board had sent it
sent = [other(f) for f in sent]
del air[:]
for f in sent[1:]:  # the first one is lost
    hear(f)
bl.link(3).read()
print("confirmed", [(f[4], f[5], f[9:-2] == b"abc") for f in air])
bad = bytearray(sent[0])
bad[-3] ^= 4
hear(bad)
hear(b"plain text")  # for the Wireless blocks
print(bl.arrived(3, "hi"), bl.arrived(3, "hi"), repr(makerblocks._radio_queue))
print("-- confirmed or not")
for confirms in (True, False):
    del air[:]
    bl.send(3, "sure", 1)
    number = air[-1][5]
    for _ in range(3):
        Timer.running(None)
    if confirms:
        hear(bl._frame(bl.GOT, number, b"abd" + bl.ID))  # by a board that was not there
        hear(bl._frame(bl.GOT, number, b"abc" + bl.ID))
        bl.connected(3)
    while Timer.running:
        Timer.running(None)
    print(len(air))
    bl.link(3).others.pop(b"abd", None)
try:
    bl.send(3, "long", "x" * 240)
except ValueError as e:
    print(e)
try:
    bl.send(9, "x")
except ValueError as e:
    print(e)

print("-- the search for a channel")
one = bl.link(3)
now[0] += 5000
joined[0] = False
one.hopped = now[0]
for _ in range(60):
    now[0] += 60
    bl.connected(3)
print(channels)
one.heard, one.hop, channels[:] = None, 0, []
one.hopped = now[0] - 3000
for _ in range(9):
    bl.connected(3)
    now[0] += 100
    if channels[-1] == 7:  # there somebody answers
        hear(bl._frame(bl.HELLO, 1, b"abc\x00\x07\x00"))
print(channels, bl.connected(3))
print("-- the other board's channel")
print(bl.ID)
for text, who, ask, channel, stays, here in (
    ("asks", b"abc", 1, channels[-1], 0, False),
    ("a higher number", b"\xff\xff\xff", 0, 8, 0, False),
    ("a lower number", b"\x00\x00\x00", 0, 8, 0, False),
    ("has to stay", b"\xff\xff\xff", 0, 9, 1, False),
    ("this one has to stay", b"\x00\x00\x00", 1, 4, 1, True),
    ("an older hello", b"\x00\x00\x00", None, 0, 0, False),
):
    del air[:]
    joined[0] = here
    hear(bl._frame(bl.HELLO, 2, who + (b"" if ask is None else bytes((ask, channel, stays)))))
    bl.link(3).read()
    print(text, channels[-1], [tuple(f[9:-2]) for f in air])
joined[0] = False

print("-- lines")
uarts[1].box, uarts[2].box = bytearray(), bytearray()
uarts[1].write(b"BT=on|aa:bb|Speaker\r\nCMD=VOL+\nhal")
print(bl.line_arrived(2, "BT="), [bl.part(i, bl.line(), "|") for i in (1, 2, 3, 4)])
print(bl.line_arrived(2, "CMD="), bl.line(), bl.line_arrived(2, "CMD="))
uarts[1].write(b"f\n")
print(bl.line_arrived(2, "half"), repr(bl.line()), bl.line_arrived(2), bl.line())

print("-- packets")
bl.packets(2, "0xAA 0x55", 6)
uarts[1].write(b"\x01\xaa\xaa\x55\x10\x27\xfe\xff" + b"\xaa\x55\x01\x00\x02\x00")
print(bl.packet_arrived(2), bl.packet(), bl.number_at(3, "<H"), bl.number_at(5, "<h"), bl.number_at(3), bl.number_at(6, "<h"))
print(bl.packet_arrived(2), bl.number_at(5, "<h"), bl.packet_arrived(2))
bl.packets(2, "0x42", 4, 2)
uarts[1].write(b"\x42\x03abcXY\x42\x00XY\x42\x01")
print(bl.packet_arrived(2), bl.packet(), bl.packet_arrived(2), bl.packet(), bl.packet_arrived(2))
for bad in (("", 4), ("0xAA 0x55", 1)):
    try:
        bl.packets(2, *bad)
    except ValueError as e:
        print(e)
