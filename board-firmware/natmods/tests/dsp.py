# The sound functions of makerblocks_dsp against what they should be, on this computer: micropython natmods/tests/dsp.py after build.sh.
import sys

sys.path.insert(0, __file__.rsplit("/", 1)[0] + "/../build/host")
from array import array
from math import cos, log, pi, sin, sqrt

import makerblocks_dsp as dsp

RATE = 16000


def tone(freq, n=1600, loud=10000, rate=RATE):
    return array("h", [int(loud * sin(2 * pi * freq * i / rate)) for i in range(n)])


def loudness(buf):
    return dsp.level(buf)[0]


def near(what, got, want, off):
    ok = abs(got - want) <= off
    print("ok  " if ok else "BAD ", what, "" if ok else "%s, expected %s" % (got, want))


# level
near("level of a sine", loudness(tone(500)), 7071, 5)
near("its peak", dsp.level(tone(500))[1], 10000, 60)
near("level of nothing", loudness(array("h")), 0, 0)
near("level of full scale", loudness(array("h", [-32768] * 1000)), 32768, 0)
# gain
b = tone(500)
dsp.gain(b, 2048, 2048)
near("half", loudness(b), 3535, 3)
b = array("h", [30000, -30000] * 50)
dsp.gain(b, 8192, 8192)
near("too loud is held at the top", dsp.level(b)[1], 32768, 0)
b = array("h", [10000] * 640)
dsp.gain(b, 0, 4096)
near("a fade starts quiet", b[0], 10000 // 64, 5)
near("and ends as it was", b[-1], 10000, 0)
print("ok  " if all(b[i] <= b[i + 1] for i in range(639)) else "BAD ", "and never goes back")
# mix
a, c = array("h", [1000] * 10), array("h", [500] * 6)
dsp.mix(a, c, 4096, 8192)
print("ok  " if list(a) == [2000] * 6 + [1000] * 4 else "BAD ", "mix, the other one shorter")


# filter: Bristow-Johnson's low pass
def low(freq, rate=RATE, q=0.7071):
    w = 2 * pi * freq / rate
    a = sin(w) / (2 * q)
    c = cos(w)
    k = (1 << 28) / (1 + a)
    return array("i", [int((1 - c) / 2 * k), int((1 - c) * k), int((1 - c) / 2 * k), int(-2 * c * k), int((1 - a) * k)])


def through(numbers, buf, channels=1, piece=256):
    state = array("i", [0] * (len(numbers) * channels))
    v = memoryview(buf)
    for i in range(0, len(v), piece):
        dsp.filter(state, numbers, v[i:i + piece], channels)
    return buf


def db(a, b):
    return 20 * log(a / b) / log(10)


for freq, want in ((100, 0), (1000, -3.01), (4000, -28.5)):
    out = through(low(1000), tone(freq, 6400))
    near("low pass 1000 Hz at %d Hz, dB" % freq, db(loudness(memoryview(out)[1600:]), 7071), want, 0.6)
stereo = array("h")
one = tone(100, 3200)
other = tone(4000, 3200)
for i in range(3200):
    stereo.append(one[i])
    stereo.append(other[i])
through(low(1000), stereo, 2)
left, right = (array("h", [stereo[i] for i in range(at, 6400, 2)]) for at in (0, 1))
near("stereo: the low one stays", db(loudness(left), 7071), 0, 0.1)
near("stereo: the high one goes", db(loudness(memoryview(right)[800:]), 7071), -28.5, 1)
twice = array("i", list(low(1000)) + list(low(1000)))
near("two in a row", db(loudness(memoryview(through(twice, tone(1000, 6400)))[1600:]), 7071), -6.02, 0.1)
quiet = through(low(60, 44100), tone(30, 44100, 40, 44100))
near("a deep filter with a very quiet sound", db(loudness(memoryview(quiet)[22050:]), 28.3), -0.26, 0.5)
b = array("h", [32767, -32768] * 800)
boost = array("i", [2 * x if i < 3 else x for i, x in enumerate(low(7000))])
through(boost, b)
near("a filter that makes too loud", dsp.level(b)[1], 32767, 1)
# echo
line = array("h", [0] * 100)
b = array("h", [8000] + [0] * 399)
at = dsp.echo(line, 0, b, 2048, 4096)
print("ok  " if (b[0], b[100], b[200], b[300], sum(b)) == (8000, 8000, 4000, 2000, 22000) and at == 0 else "BAD ", "echoes")
# robot
b = tone(500, 3200)
phase = dsp.robot(b, 1, 0, 50 * 65536 // RATE)
near("robot, at a sine's share", db(loudness(b), 7071), -2.72, 0.2)
near("its wave goes on", phase, 3200 * (50 * 65536 // RATE) % 65536, 0)
# limit
state = array("i", [0])
b = tone(500, 3200, 30000)
dsp.limit(state, b, 1, 8000, 11)
print("ok  " if 7000 < dsp.level(b)[1] <= 8000 else "BAD ", "limiter")
b = tone(500, 1600, 5000)
dsp.limit(array("i", [0]), b, 1, 8000, 11)
print("ok  " if b == tone(500, 1600, 5000) else "BAD ", "the limiter leaves the rest alone")
# gate
state = array("i", [0, 0])
b = tone(500, 3200, 10000)
dsp.gate(state, b, 1, 500, 800)
near("gate: loud goes through", db(loudness(memoryview(b)[800:]), 7071), 0, 0.05)
b = tone(500, 6400, 200)
dsp.gate(state, b, 1, 500, 800)
near("gate: quiet does not", loudness(memoryview(b)[2400:]), 0, 0)
# resample
for into in (44100, 8000, 16000, 22050):
    src = memoryview(tone(500, 16000))
    out = memoryview(array("h", [0] * 50000))
    state = array("i", [0, 0, 0])
    used = made = 0
    while used < 16000:
        u, m = dsp.resample(state, src[used:used + 300], out[made:made + 200], 1, RATE * 65536 // into)
        if not u and not m:
            break
        used += u
        made += m
    near("to %d Hz: as long" % into, made, into, into // 1000 + 2)
    near("to %d Hz: as loud" % into, loudness(out[:made]), 7071, 60)
    cross = sum(1 for i in range(1, made) if out[i - 1] < 0 <= out[i])
    near("to %d Hz: as high" % into, cross, 499, 1)
# channels
s = array("h", [100, 300, -50, -150])
m = array("h", [0, 0])
print("ok  " if dsp.one(s, m) == 2 and list(m) == [200, -100] else "BAD ", "to one channel")
print("ok  " if dsp.two(m, s) == 4 and list(s) == [200, 200, -100, -100] else "BAD ", "to two")
raw = array("i", [1 << 30, -(1 << 20), 2147483647])
print("ok  " if dsp.from32(raw, s, 14) == 3 and list(s)[:3] == [32767, -64, 32767] else "BAD ", "a microphone's 32 bits")
# pitch
for freq in (80, 110, 220, 440, 987, 2000, 3000):
    t = array("h", [int(6000 * sin(2 * pi * freq * i / RATE) + 3000 * sin(4 * pi * freq * i / RATE + 1)) for i in range(640)])
    period, clear = dsp.pitch(t, 4, 250)
    near("pitch %d Hz" % freq, RATE * 256 / period if period else 0, freq, freq * 0.012)
    if clear < 800:
        print("BAD  clear", clear)
seed = 1
noise = array("h")
for i in range(640):
    seed = (seed * 1103515245 + 12345) & 0x7FFFFFFF
    noise.append((seed >> 12) % 20000 - 10000)
print("ok  " if dsp.pitch(noise, 4, 250)[1] < 400 else "BAD ", "noise has no clear pitch")
print("ok  " if dsp.pitch(array("h", [0] * 640), 4, 250) == (0, 0) else "BAD ", "nor has silence")


# adpcm, taken apart again as makerblocks_adpcm does
def undo(block, n):
    table = (7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88, 97, 107, 118, 130,
             143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166, 1282, 1411,
             1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493, 10442,
             11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767)
    v = block[0] | block[1] << 8
    v = v - 65536 if v & 32768 else v
    index = block[2]
    out = array("h", [v])
    for i in range(1, n):
        code = block[4 + (i - 1) // 2] >> (0 if i & 1 else 4) & 15
        step = table[index]
        d = step >> 3
        d += step if code & 4 else 0
        d += step >> 1 if code & 2 else 0
        d += step >> 2 if code & 1 else 0
        v = max(-32768, min(32767, v - d if code & 8 else v + d))
        index = max(0, min(88, index + (-1, -1, -1, -1, 2, 4, 6, 8)[code & 7]))
        out.append(v)
    return out, index


t = tone(700, 1010)
back = array("h")
index = 0
for i in range(0, 1010, 505):
    block = bytearray(256)
    index = dsp.adpcm(memoryview(t)[i:i + 505], block, index)
    part, end = undo(block, 505)
    print("ok  " if end == index else "BAD ", "adpcm: the step goes on")
    back.extend(part)
near("adpcm: from silence to loud", back[40], t[40], 700)
noise = sqrt(sum((t[i] - back[i]) ** 2 for i in range(505, 1010)) / 505)
print("ok  " if db(7071, noise) > 25 else "BAD ", "adpcm: sounds the same (%d dB)" % db(7071, noise))
