# board: ESP32S3DEVKIT
# The drv-inmp441 pack's driver (openblocks/packages/makerblocks-boards/packs/drv-inmp441/i2s_mic.py) against a pretend
# microphone: samples of a tone, a clap or silence that become ready with a pretend clock, in the 32-bit left slots of
# the real I2S input, whose buffer drops the oldest when it is full.
import math
import sys

PACK = __file__.rsplit("/", 1)[0] + "/../../openblocks/packages/makerblocks-boards/packs/drv-inmp441"
sys.path.append(PACK)

import machine
import time


class Clock:
    now = 0.0


time_module = type("time", (), {
    "ticks_ms": staticmethod(lambda: int(Clock.now)),
    "ticks_diff": staticmethod(lambda a, b: a - b),
    "sleep_ms": staticmethod(lambda ms: setattr(Clock, "now", Clock.now + ms)),
})

OFFSET = 300 << 12  # the zero line of the microphone
sound = lambda t: 0.0  # what is to be heard at a time in seconds, -1 to 1


class I2S:
    RX, TX, MONO, STEREO = 0, 1, 0, 1

    def __init__(self, id, sck, ws, sd, mode, bits, format, rate, ibuf):
        print("I2S", id, sck.id, ws.id, sd.id, mode == I2S.RX, bits, format == I2S.MONO, rate, ibuf)
        self.start = Clock.now
        self.at = 0
        self.rate = rate
        self.frames = ibuf // 4

    def readinto(self, buf):
        ready = lambda: int((Clock.now - self.start) * self.rate / 1000) // 256 * 256
        self.at = max(self.at, ready() - self.frames)
        while ready() < self.at + len(buf):
            Clock.now += 1
        for i in range(len(buf)):
            v = sound(self.start / 1000 + (self.at + i) / self.rate)
            buf[i] = max(-1 << 31, min((1 << 31) - 1, int(v * 0x7FFFFF) * 256 + OFFSET))
        self.at += len(buf)
        return len(buf) * 4

    def deinit(self):
        print("I2S off")


machine.I2S = I2S
sys.modules["time"], real_time = time_module, time
import i2s_mic as mic

sys.modules["time"] = real_time


def tone(amplitude, hz=440):
    return lambda t: amplitude * math.sin(2 * math.pi * hz * t)


def clap_at(when, amplitude=0.6, before=lambda t: 0.0):
    return lambda t: before(t) + (amplitude * math.exp((when - t) / 0.02) * math.sin(t * 9000) if t >= when else 0)


try:
    mic.loudness()
except RuntimeError as e:
    print("without setup:", e)

mic.setup(6, 5, 4)
mic.setup(6, 5, 4)
print("silence", mic.loudness())
for db in (-80, -56, -36, -26, 0):
    sound = tone(10 ** (db / 20))
    Clock.now += 300
    mic.loudness()
    Clock.now += 100
    print("tone at", db, "dB:", mic.loudness())

# a clap in silence, over a quiet voice, and what is none
sound = lambda t: 0.0


def claps(seconds, every_ms=0):
    until = Clock.now + seconds * 1000
    count = 0
    while Clock.now < until:
        count += mic.clap()
        Clock.now += every_ms or 1
    return count


claps(0.5)
for name, thing, pause in (
    ("clap", clap_at(Clock.now / 1000 + 0.5), 0),
    ("clap, looked for every 150 ms", clap_at(Clock.now / 1000 + 1.5 + 0.03), 150),
    ("clap over a voice", clap_at(Clock.now / 1000 + 2.5, before=tone(10 ** (-60 / 20))), 0),
    ("a lasting tone", tone(0.1), 0),
):
    sound = thing
    print(name + ":", claps(1, pause))
sound = lambda t: 0.0
claps(0.5)

# a melody the program plays itself is dropped with the pause it makes
sound = clap_at(Clock.now / 1000 + 0.1)
Clock.now += 1000
print("a clap during a pause:", claps(0.5))

# what it records it plays, 16 times as loud, without the offset
sound = tone(0.01)
mic.record(0.5)
samples = [v for piece in mic._recording for v in piece]
late = samples[1000:]
print("recorded", len(samples), "samples in", len(mic._recording), "pieces, up to", round(max(late), -2),
      round(min(late), -2))
sound = lambda t: 0.0
mic.record(99)
print("at most", sum(len(p) for p in mic._recording) // mic.RECORD_RATE, "seconds")
mic.record(0)
print("nothing:", len(mic._recording))

import makerblocks_engines as engines

try:
    mic.play()
except RuntimeError as e:
    print("without an output:", e)


class Output:
    sampled = True
    got = 0
    left = 2

    def start(self, rate, channels):
        print("output", rate, channels)

    def write(self, buf):
        n = min(len(bytes(buf)), 3000)
        self.got += n
        return n

    def queued(self):
        self.left -= 1
        return max(0, self.left)


out = Output()
engines.sampled_output = lambda: out
mic.record(0.5)
mic.play()
print("played", out.got, "bytes")
