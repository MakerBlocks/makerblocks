# machine.I2S as an output that plays in real time, on a pretend clock: buffers of 256 samples, full of silence when it starts, and
# a write() that waits for room. Import it before the modules under test, then call done().
import struct
import sys
from array import array

import machine
import time


class Clock:
    us = 0.0
    timers = []


def pass_time(us):
    """The clock goes on; the timers run when they are due."""
    end = Clock.us + us
    while True:
        due = [t for t in Clock.timers if t.next <= end]
        if not due:
            break
        t = min(due, key=lambda t: t.next)
        Clock.us = max(Clock.us, t.next)
        t.next += t.period * 1000
        t.callback(t)
    Clock.us = max(Clock.us, end)


class Timer:
    PERIODIC = 1

    def __init__(self, id):
        pass

    def init(self, mode, period, callback):
        self.period, self.callback, self.next = period, callback, Clock.us + period * 1000
        Clock.timers.append(self)

    def deinit(self):
        if self in Clock.timers:
            Clock.timers.remove(self)


class I2S:
    RX, TX, MONO, STEREO = 0, 1, 0, 1
    last = None

    def __init__(self, id, sck, ws, sd, mode, bits, format, rate, ibuf, mck=None):
        self.mode = mode
        self.frame = 4 if format == I2S.STEREO else 2
        self.rate = rate
        self.pieces = ibuf // (256 * self.frame)
        self.start = Clock.us
        self.free_at = 256 * self.pieces  # the sample (since the start) the next one written is heard as
        self.heard = {}  # sample -> value of the first channel
        self.waited = 0
        self.alive = True
        I2S.last = self

    def sent(self):
        return int((Clock.us - self.start) * self.rate / 1000000) // 256 * 256

    def write(self, buf):
        n = len(bytes(buf)) // self.frame
        values = struct.unpack("<%dh" % (n * self.frame // 2), bytes(buf))
        # dried out: the next free buffer is the one after the one that plays
        self.free_at = max(self.free_at, self.sent() + 256)
        for i in range(n):
            while self.free_at >= self.sent() + 256 * self.pieces:  # its buffer has not been sent yet
                Clock.us += 100
                self.waited += 100
            self.heard[self.free_at] = values[i * self.frame // 2]
            self.free_at += 1
        return len(bytes(buf))

    def readinto(self, buf):
        """A quiet microphone, at its pace."""
        n = len(bytes(buf))
        pass_time(n // self.frame * 1000000 / self.rate)
        return n

    def deinit(self):
        self.alive = False


def ms():
    return Clock.us / 1000


time_module = type("time", (), {name: getattr(time, name) for name in dir(time) if not name.startswith("__")})
time_module.ticks_us = staticmethod(lambda: int(Clock.us) & 0x3FFFFFFF)
time_module.ticks_ms = staticmethod(lambda: int(Clock.us / 1000))
time_module.ticks_add = staticmethod(lambda a, b: (a + b) & 0x3FFFFFFF)
time_module.ticks_diff = staticmethod(lambda a, b: ((a - b + 0x20000000) & 0x3FFFFFFF) - 0x20000000)
time_module.sleep_ms = staticmethod(lambda v: pass_time(v * 1000))
machine.I2S, machine.Timer = I2S, Timer
sys.modules["time"] = time_module  # until the modules under test are imported: done() puts the real one back


def done():
    sys.modules["time"] = time


def wav(name, values, rate):
    pcm = bytes(array("h", values))
    with open(name, "wb") as f:
        f.write(b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVEfmt "
                + struct.pack("<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16) + b"data" + struct.pack("<I", len(pcm)) + pcm)
