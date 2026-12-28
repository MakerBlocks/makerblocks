# board: ESP32S3DEVKIT
# The drv-tcs34725 pack's driver (openblocks/packages/makerblocks-boards/packs/drv-tcs34725/tcs34725.py) against a
# pretend chip that counts light as the data sheet says: the command byte, the times and gains, the colour names in bright and
# dim light, a lamp with a tint, and the errors a person with a wrong wire meets.
import sys

sys.path.append(__file__.rsplit("/", 1)[0] + "/../../openblocks/packages/makerblocks-boards/packs/drv-tcs34725")

import time


class Clock:
    ms = 0


def passes(ms):
    Clock.ms += ms


time_module = type("time", (), {"sleep_ms": staticmethod(passes)})
sys.modules["time"], real_time = time_module, time
import tcs34725

sys.modules["time"] = real_time

# counts in 24 ms at gain 16 for 1 uW/cm2 of light of 615, 525 and 465 nm, the middles of the data sheet's ranges
CLEAR = (19.5, 16.6, 13.8)
SHARES = ((0.95, 0.145, 0.075), (0.07, 0.725, 0.26), (0.145, 0.275, 0.765))


class Chip:
    id = 0x44

    def __init__(self):
        self.regs = {0x00: 0, 0x01: 0xFF, 0x0F: 0}
        self.light = (0, 0, 0)  # red, green, blue in uW/cm2
        self.since = None  # when the measuring began
        self.writes = []

    def write(self, reg, value):
        self.writes.append((reg, value))
        before = self.regs[0x00]
        self.regs[reg] = value
        if reg == 0x00:
            if value & 2 and not before & 2:
                assert before & 1, "AEN before PON"
                self.since = Clock.ms
            elif not value & 2:
                self.since = None

    def read(self, reg):
        steps = 256 - self.regs[0x01]
        if reg == 0x12:
            return self.id
        if reg == 0x13:
            return int(self.since is not None and Clock.ms >= self.since + 2.4 * (steps + 1))
        channel, high = divmod(reg - 0x14, 2)
        scale = steps / 10 * (1, 4, 16, 60)[self.regs[0x0F]] / 16
        shares = (1, 1, 1) if channel == 0 else SHARES[channel - 1]
        count = sum(v * c * s for v, c, s in zip(self.light, CLEAR, shares)) * scale
        return min(int(count), steps * 1024, 65535) >> (8 * high) & 0xFF


class I2C:
    def __init__(self, devices):
        self.devices = devices

    def scan(self):
        return sorted(self.devices)

    def writeto_mem(self, addr, reg, buf):
        assert reg & 0x80, "no command bit"
        self.devices[addr].write(reg & 0x1F, buf[0])

    def readfrom_mem(self, addr, reg, n):
        assert reg & 0x80, "no command bit"
        assert n == 1 or reg & 0x20, "the same register again and again"
        return bytes(self.devices[addr].read((reg & 0x1F) + i) for i in range(n))


chip = Chip()
sensor = tcs34725.TCS34725(I2C({0x29: chip}))
print("nothing done yet:", chip.writes)

# sRGB colours as light, white as bright as WHITE takes it to be
LIT = tcs34725.WHITE / 60 * 16 * 10 / tcs34725.STEPS / sum(CLEAR)


def linear(v):
    v /= 255
    return v / 12.92 if v <= 0.04045 else ((v + 0.055) / 1.055) ** 2.4


def show(rgb, lit=LIT, lamp=(1, 1, 1)):
    chip.light = tuple(linear(v) * lit * w for v, w in zip(rgb, lamp))


show((255, 255, 255))
sensor.counts()
print("start:", chip.writes)
print("white:", [sensor.value(c) for c in ("red", "green", "blue", "brightness")])

COLOURS = (
    ("red", (255, 0, 0)), ("red", (200, 30, 30)), ("red", (255, 99, 71)),
    ("orange", (255, 165, 0)), ("orange", (255, 128, 0)), ("orange", (240, 120, 20)),
    ("yellow", (255, 255, 0)), ("yellow", (255, 215, 0)), ("yellow", (250, 220, 40)),
    ("green", (0, 255, 0)), ("green", (0, 128, 0)), ("green", (150, 205, 50)),
    ("blue", (0, 0, 255)), ("blue", (65, 105, 225)), ("blue", (30, 144, 255)),
    ("purple", (128, 0, 128)), ("purple", (153, 102, 255)), ("purple", (150, 50, 200)),
    ("white", (255, 255, 255)), ("white", (230, 230, 220)),
    ("black", (0, 0, 0)), ("black", (40, 40, 40)),
)
for name, rgb in COLOURS:
    show(rgb)
    seen = sensor.name()
    print(name, rgb, [sensor.value(c) for c in ("red", "green", "blue", "brightness")], end=" ")
    print("ok" if seen == name and sensor.sees(name) else "is seen as " + seen)

# the same colours in light a third and thirty times as bright: only the brightness and the gain change
for factor in (1 / 3, 30):
    wrong = []
    for name, rgb in COLOURS[:18]:
        show(rgb, LIT * factor)
        if sensor.name() != name:
            wrong.append((name, rgb, sensor.name()))
    print("light x %.2g, gain %d, wrong:" % (factor, tcs34725.GAINS[sensor._gain]), wrong)

# darkness, and more light than it can measure
show((0, 0, 0))
print("dark:", sensor.value("brightness"), sensor.value("red"), sensor.name())
show((255, 255, 255), 1e6)
print("too bright:", sensor.value("brightness"), tcs34725.GAINS[sensor._gain])

# a warm, dim lamp: white paper looks coloured until the sensor is told that it is white
LAMP = (1, 0.6, 0.3)
show((255, 255, 255), LIT / 10, LAMP)
print("white paper in a warm, dim light:", sensor.name(), sensor.value("brightness"))
sensor.white()
print("after white():", sensor.name(), [sensor.value(c) for c in ("red", "green", "blue")])
wrong = []
for name, rgb in COLOURS:
    show(rgb, LIT / 10, LAMP)
    if sensor.name() != name:
        wrong.append((name, rgb, sensor.name()))
print("the colours there, wrong:", wrong)

show((0, 0, 0))
try:
    sensor.white()
except RuntimeError as e:
    print(e)
for devices in ({}, {0x3C: None}):
    try:
        tcs34725.TCS34725(I2C(devices)).name()
    except RuntimeError as e:
        print(e)
laser = Chip()
laser.id = 0xEE
try:
    tcs34725.TCS34725(I2C({0x29: laser})).name()
except RuntimeError as e:
    print(e)
