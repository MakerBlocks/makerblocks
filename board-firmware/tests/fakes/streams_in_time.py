# What the tests of the audio-streams pack share: the pack's driver (openblocks/packages/makerblocks-boards/packs/audio-streams) with the
# real MP3 decoder and sound functions (natmods/build.sh host), a speaker that plays in real time on a pretend clock, and a web server.
import sys

HERE = __file__.rsplit("/", 2)[0]
sys.path.append(HERE + "/../natmods/build/host")
sys.path.append(HERE + "/../../openblocks/packages/makerblocks-boards/packs/audio-streams")
sys.path.append(HERE + "/../../openblocks/packages/makerblocks-boards/packs/drv-i2s-speaker")  # where the firmware does not have its driver
from array import array
from math import pi, sin

import i2s_in_time
from i2s_in_time import Clock, I2S, ms, pass_time, wav

import makerblocks_engines as engines
import makerblocks_i2s
import makerblocks_sound as sound
import streams

MP3 = open(HERE + "/data/tone.mp3", "rb").read()


class Socket:
    """What the server says comes at so many bytes a millisecond."""

    answers = []
    asked = []

    def __init__(self, *a):
        self.sent = 0

    def setblocking(self, on):
        pass

    def connect(self, where):
        self.speed, self.answer = Socket.answers.pop(0)
        self.since = ms()
        raise OSError(119)

    def write(self, data):
        Socket.asked.append(bytes(data).decode().replace("\r\n", "|"))
        return len(data)

    def read(self, n):
        n = min(n, int((ms() - self.since) * self.speed) - self.sent)
        if self.sent >= len(self.answer):
            return b""
        if n <= 0:
            return None
        part = self.answer[self.sent:self.sent + n]
        self.sent += len(part)
        return part

    def readinto(self, buf):
        part = self.read(len(buf))
        if part is None:
            return None
        buf[:len(part)] = part
        return len(part)

    def close(self):
        pass


sys.modules["socket"] = type("socket", (), {"socket": Socket, "SOCK_STREAM": 1, "getaddrinfo": staticmethod(lambda *a: [(0, 0, 0, "", a[:2])])})
sys.modules["select"] = type("select", (), {"POLLOUT": 4, "POLLERR": 8, "POLLHUP": 16, "poll": lambda: type("P", (), {
    "register": lambda self, s, f: None, "poll": lambda self, t: [(None, 4)]})()})
sys.modules["makerblocks_net"] = type("net", (), {"connected": staticmethod(lambda: True)})
i2s_in_time.done()

out = makerblocks_i2s.I2sOutput(15, 16, 7)
engines._engines.clear()
engines.register_sound_output("speaker", 1, out)


def play(n):
    if I2S.last is not None:
        I2S.last.heard.clear()
    streams.play(n)


def heard():
    i2s = I2S.last
    at = sorted(i2s.heard)
    return [i2s.heard[i] for i in at], at[-1] - at[0] + 1 - len(at)


def until_over(n, most=20000, late=0):
    """The program does something else, and now and then something long."""
    start = ms()
    while not streams.ended(n):
        pass_time(5000)
        if late and int(ms() - start) % 500 < 5:
            Clock.us += late * 1000
        if ms() - start > most:
            print("  not over")
            break
    return ms() - start


def loud(values):
    return round((sum(v * v for v in values) / len(values)) ** 0.5)


def rounds(values):
    return sum(1 for a, b in zip(values, values[1:]) if a < 0 <= b)


def tone(freq, count, rate, level=10000):
    return [int(level * sin(2 * pi * freq * i / rate)) for i in range(count)]
