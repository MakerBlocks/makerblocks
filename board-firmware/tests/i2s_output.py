# board: SPOTPEARS3AIDOG
# makerblocks_i2s against an I2S output that plays in real time, on a pretend clock: buffers of 256 samples, full of
# silence when it starts, and a write() that waits for room. The program must never wait there, "until done" must mean
# heard, and a program that is late for a moment must not be heard as a gap.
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
    TX, MONO, STEREO = 1, 0, 1
    last = None

    def __init__(self, id, sck, ws, sd, mode, bits, format, rate, ibuf):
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

    def deinit(self):
        self.alive = False


def ms():
    return Clock.us / 1000


time_module = type("time", (), {
    "ticks_us": staticmethod(lambda: int(Clock.us) & 0x3FFFFFFF),
    "ticks_ms": staticmethod(lambda: int(Clock.us / 1000)),
    "ticks_add": staticmethod(time.ticks_add if hasattr(time, "ticks_add") else None),
    "ticks_diff": staticmethod(lambda a, b: ((a - b + 0x20000000) & 0x3FFFFFFF) - 0x20000000),
    "sleep_ms": staticmethod(lambda v: pass_time(v * 1000)),
})
time_module.ticks_add = staticmethod(lambda a, b: (a + b) & 0x3FFFFFFF)
machine.I2S, machine.Timer = I2S, Timer
real, sys.modules["time"] = time, time_module
import makerblocks_engines as engines
import makerblocks_i2s
import makerblocks_sound as sound

sys.modules["time"] = real
sound.SOUND_DIR = "."


def wav(name, values, rate):
    pcm = bytes(array("h", values))
    with open(name, "wb") as f:
        f.write(b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVEfmt "
                + struct.pack("<IHHIIHH", 16, 1, 1, rate, rate * 2, 2, 16) + b"data" + struct.pack("<I", len(pcm)) + pcm)


def report(what, values, took):
    i2s = I2S.last
    at = sorted(i2s.heard)
    got = [i2s.heard[i] for i in at]
    first = i2s.start / 1000 + at[0] * 1000 / i2s.rate
    print(what, "| all heard", got == values, "without a gap", at[-1] - at[0] == len(values) - 1,
          "| the program waited %.0f ms in write()" % (i2s.waited / 1000), "| took %d ms" % took)
    return first, i2s.start / 1000 + (at[-1] + 1) * 1000 / i2s.rate


out = makerblocks_i2s.I2sOutput(15, 16, 7)
engines._engines.clear()
engines.register_sound_output("speaker", 1, out)
print("the chip swaps", out._swap is not None)

for rate in (16000, 22050):
    long = [(i % 30000) + 1 for i in range(rate * 4)]
    wav("long.wav", long, rate)
    t = ms()
    sound.sound_play("long.wav")
    took = ms() - t
    busy = 0
    while sound.sound_playing():
        pass_time(1000)  # the program does something else, and now and then something long: nothing runs meanwhile
        busy += 1
        if busy % 500 == 0:
            Clock.us += 150000
    end = ms()
    _, over = report("start sound at %d" % rate, long, took)
    print("  said to be over %d ms after it was heard" % (end - over), 0 <= end - over < 40)
    out.deinit()

short = [(i % 100) + 1 for i in range(8000)]
wav("short.wav", short, 16000)
for i in range(3):
    t = ms()
    sound.sound_play("short.wav", True)
    print("until done: %d ms for 500 ms" % (ms() - t), "| the same output", I2S.last.alive, "| waited", I2S.last.waited)

I2S.last.heard.clear()
t = ms()
for _ in range(4):
    out.tone(500, 250)
at = sorted(I2S.last.heard)
print("4 tones of 250 ms: %d ms" % (ms() - t), "| without a gap", at[-1] - at[0] + 1 == 16000)

Clock.us += 2 ** 29 + 1000  # nine minutes later the microsecond clock is on its other side
print("after nine minutes nothing is waiting", out.queued())
sound.sound_play("long.wav")
pass_time(500000)
sound.sound_stop()
print("stopped", not I2S.last.alive, "playing", sound.sound_playing(), "timers", len(Clock.timers))

out.tone_start(440)
heard = I2S.last.heard
pass_time(3000000)
print("a held tone", len(heard) >= 2.7 * 16000, "without a gap", max(heard) - min(heard) + 1 == len(heard), "waited", I2S.last.waited)
out.set_volume(50)
pass_time(500000)
print("quieter from then on", max(heard[i] for i in sorted(heard)[-1000:]), "the same output", I2S.last.alive)
out.tone_stop()
print("over", not I2S.last.alive, "timers", len(Clock.timers))
out.set_volume(100)

# the original ESP32 sends the samples of one channel as 1 0 3 2
import esp32

esp32.raw_temperature = lambda: 0
out = makerblocks_i2s.I2sOutput(26, 25, 33)
engines.register_sound_output("speaker", 1, out)
odd = [(i % 100) + 1 for i in range(5001)]
wav("odd.wav", odd, 16000)
sound.sound_play("odd.wav", True)
at = sorted(I2S.last.heard)
got = [I2S.last.heard[i ^ 1] for i in at]
print("in the order the original ESP32 sends", got[:5001] == odd, got[5001:], "without a gap", at[-1] - at[0] + 1 == len(at))
four = bytearray(struct.pack("<4h", 1, -2, 3, -4))
out._swap(four, 2)
print("swapped", struct.unpack("<4h", four))
out.start(16000)
pass_time(300000)
print("an array", out.write(array("h", [1, 2, 3, 4])), "bytes; two channels stay", end=" ")
out.start(16000, 2)
pass_time(600000)
out.write(struct.pack("<4h", 1, 2, 3, 4))
print(sorted(I2S.last.heard.values()))
