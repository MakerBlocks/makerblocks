# board: ESP32S3DEVKIT
# The bluetooth-sound pack against an adapter that answers as the real one did on 2026-12-31 (bluetooth-adapter/).
import sys
import time

for pack in ("bluetooth-sound", "drv-i2s-speaker"):
    sys.path.append(__file__.rsplit("/", 1)[0] + "/../../openblocks/packages/makerblocks-boards/packs/" + pack)
now = [0]


def sleep_ms(ms):
    now[0] += ms


time.ticks_ms = lambda: now[0]
time.sleep_ms = sleep_ms
import bluetooth_sound as bt
import makerblocks
import makerblocks_engines as engines

WIRES = (1, 7, 15, 5, 4, 6)


class Adapter:
    """What it says comes after a delay, a few bytes at a time."""

    def __init__(self):
        self.out = []  # (when, bytes)
        self.asked = []
        self.silent = False
        self.refuse = 0
        self.state = ["state free volume 50 frames 0"]

    def say(self, *lines):
        at = now[0]
        for line in lines:
            if isinstance(line, int):
                at += line
            else:
                self.out.append((at, line.encode() + b"\r\n"))

    def write(self, data):
        line = data.decode().strip()
        if not line or self.silent:
            return
        self.asked.append(line)
        word, _, rest = line.partition(" ")
        if word == "state":
            self.say(5, *self.state)
        elif word == "find":
            self.say(5, "finding", 900, "found 1 speaker -50 02:00:00:00:00:01 Boom", 100, "found 3 headset -70 02:00:00:00:00:03 M\u00f6we 2",
                     int(rest) * 1000, "found 2 headphones -81 02:00:00:00:00:02 ", 5, "searched 3")
        elif word == "connect":
            if rest == "nobody":
                self.say(5, "unknown nobody")
            elif self.refuse:
                self.refuse -= 1
                self.say(5, "connecting 02:00:00:00:00:01 Boom", 4000, "failed connect")
            else:
                self.say(5, "connecting 02:00:00:00:00:01 Boom", 2000, "paired Boom", 900, "connected 02:00:00:00:00:01 Boom", 100, "ready")
        elif word == "disconnect":
            self.say(300, "disconnected")

    def any(self):
        return sum(len(d) for t, d in self.out if t <= now[0])

    def read(self, n):
        n = min(n, 7)
        data = b""
        while self.out and self.out[0][0] <= now[0] and len(data) < n:
            t, d = self.out.pop(0)
            take = n - len(data)
            data += d[:take]
            if d[take:]:
                self.out.insert(0, (t, d[take:]))
        return data


it = Adapter()
makerblocks.enable_uart = lambda n, tx, rx, baud=115200: print("uart", n, tx, rx, baud) or it


def timed(what, fn, *args):
    start = now[0]
    try:
        got = fn(*args)
    except (ValueError, RuntimeError) as e:
        got = "%s: %s" % (type(e).__name__, e)
    print("%-22s %r after %.1f s" % (what, got, (now[0] - start) / 1000))


timed("before setup", bt.search)
timed("connected", bt.connected)
it.silent = True
timed("no answer", bt.setup, *WIRES)
it.silent = False
it.out.append((0, b"\xff\xfe\x00garbage"))
timed("set up", bt.setup, *WIRES)
print(engines.sound_output_name(), engines.engines())
timed("search", bt.search)
print([bt.device(i) for i in range(5)], bt.count())
it.refuse = 1
timed("connect, refused once", bt.connect, "bt7")
print(bt.connected(), bt.name())
asked = len(it.asked)
timed("connect again", bt.connect, "Boom")
print("asked", len(it.asked) - asked)
timed("somebody unknown", bt.connect, "nobody")
print(bt.connected(), repr(bt.name()))
timed("the one before", bt.connect)
bt.volume(250)
print(it.asked[-1])
it.say("button play", "button pause", "button other", "button next", "button")
now[0] += 10
print([bt.pressed("next"), bt.pressed("play"), bt.pressed("play"), bt.pressed("play"), bt.pressed("previous")])
it.say("disconnected")
now[0] += 10
print(bt.connected())
timed("connect", bt.connect)
it.say("bluetooth-adapter 0.1")  # its power was off for a moment
now[0] += 10
print(bt.connected(), repr(bt.name()))
it.state = ["state ready volume 60 frames 5820", "connected 02:00:00:00:00:01 Boom", "ready"]
timed("set up, the program started again", bt.setup, *WIRES)
print(bt.connected(), bt.name(), bt.connect("Boom"))
bt.disconnect()
print(bt.connected())
bt.forget()
print(it.asked[-1])
bt.forget("Boom")
print(it.asked[-1])
it.refuse = 9
timed("never", bt.connect, "Boom")
import makerblocks_i2s

timed("a speaker beside it", makerblocks_i2s.setup, 1, 18, 10, 11)
timed("a pin twice", bt.setup, 1, 7, 15, 5, 4, 5)
