# TCS34725 colour sensors (pack drv-tcs34725) on an I2C bus of the board: TCS34725(i2c) takes the machine.I2C object of
# the program's bus (makerblocks.i2c(n)). Uploaded to /lib/tcs34725.py.
#
# Registers, times and gains are from the data sheet (TAOS/ams TCS3472, TAOS135, August 2012). The chip counts light in
# four channels: clear, red, green and blue.
#   - The gain follows the light, so that neither a lamp nor a dark corner spoils the colour.
#   - Every channel sees some of its neighbours' light too. UNMIX takes that out again: it is the inverse of the matrix
#     of what each channel counts for red, green and blue light (615, 525, 465 nm), with the middles of the data sheet's
#     ranges.
#   - Colour names go by hue and saturation. Their limits were worked out from sRGB colours in linear light, and WHITE
#     is an estimate for white paper a finger's width away, lit by the module's own LED: neither was tried on a sensor
#     yet. white() sets the white point, and with it what counts as black, from what the sensor sees.
import time
from math import log

ADDRESS = 0x29
IDS = (0x44, 0x4D)  # TCS34721 / TCS34725, TCS34723 / TCS34727

_COMMAND = 0x80
_INCREMENT = 0x20  # read one register after the other
_ENABLE = 0x00
_ATIME = 0x01
_CONTROL = 0x0F
_ID = 0x12
_STATUS = 0x13
_CLEAR = 0x14  # clear, red, green, blue: 16 bits each, low byte first
_PON = 0x01
_AEN = 0x02
_AVALID = 0x01

STEPS = 21  # of 2.4 ms: 50 ms, a whole number of flickers of a lamp on 50 or 60 Hz
MOST = STEPS * 1024  # counts
CYCLE_MS = 58  # one start and one integration at the slowest (22 steps of 2.56 ms)
GAINS = (1, 4, 16, 60)
TOP = MOST * GAINS[-1]  # the brightest light the sensor can measure, in counts at the highest gain

# (red, green, blue) light from the red, green and blue counts; 1 in each gives equal light of the three colours
UNMIX = (
    (0.0550, -0.0103, -0.0019),
    (-0.0021, 0.0958, -0.0323),
    (-0.0138, -0.0387, 0.1092),
)
WHITE = 60000  # clear counts at the highest gain
GREY = 0.35  # less saturated than this is white or black
BLACK_PART = 10  # black sends back less than a tenth of what white does
DARK_PART = 40  # a colour can be darker than that, but below a fortieth nothing counts as one
HUES = ((8, "red"), (30, "orange"), (75, "yellow"), (165, "green"), (248, "blue"), (335, "purple"), (361, "red"))


class TCS34725:
    def __init__(self, i2c):
        self.i2c = i2c
        self._gain = None  # index in GAINS, None before the sensor is started
        self._white = (1, 1, 1)
        self._white_clear = WHITE

    def _write(self, register, value):
        self.i2c.writeto_mem(ADDRESS, _COMMAND | register, bytes((value,)))

    def _read(self, register, n=1):
        return self.i2c.readfrom_mem(ADDRESS, _COMMAND | _INCREMENT | register, n)

    def _start(self):
        found = self.i2c.scan()
        if ADDRESS not in found:
            raise RuntimeError("no colour sensor at 0x29 (I2C devices: %s)" % [hex(a) for a in found])
        if self._read(_ID)[0] not in IDS:
            raise RuntimeError("the part at 0x29 is not a TCS34725 colour sensor")
        self._write(_ENABLE, _PON)
        time.sleep_ms(3)
        self._write(_ATIME, 256 - STEPS)
        self._set_gain(2)

    def _set_gain(self, gain):
        """Measure with another gain, from the start of a new cycle."""
        self._write(_ENABLE, _PON)
        self._write(_CONTROL, gain)
        self._write(_ENABLE, _PON | _AEN)
        self._gain = gain
        time.sleep_ms(CYCLE_MS)

    def counts(self):
        """(clear, red, green, blue) as the chip counted them, with the gain that fits the light."""
        if self._gain is None:
            self._start()
        for _ in range(len(GAINS)):
            for _ in range(CYCLE_MS):
                if self._read(_STATUS)[0] & _AVALID:
                    break
                time.sleep_ms(1)
            else:
                raise RuntimeError("the colour sensor does not measure")
            d = self._read(_CLEAR, 8)
            c, r, g, b = (d[i] | d[i + 1] << 8 for i in range(0, 8, 2))
            gain = self._gain
            if c > MOST * 3 // 4 and gain > 0:
                self._set_gain(gain - 1)
            elif gain < len(GAINS) - 1 and c * GAINS[gain + 1] < GAINS[gain] * MOST * 3 // 5:
                self._set_gain(gain + 1)
            else:
                break
        return c, r, g, b

    def _look(self):
        """The clear counts at the highest gain, and the red, green and blue light."""
        c, r, g, b = self.counts()
        light = [max(0, a * r + e * g + i * b) for a, e, i in UNMIX]
        return c * GAINS[-1] // GAINS[self._gain], light

    def _colour(self):
        """The clear counts at the highest gain, and red, green and blue, the strongest of them 1; all 0 for black."""
        clear, light = self._look()
        light = [v / w for v, w in zip(light, self._white)]
        most = max(light)
        grey = most - min(light) < GREY * most
        if most <= 0 or clear < self._white_clear / (BLACK_PART if grey else DARK_PART):
            return clear, (0, 0, 0)
        return clear, [v / most for v in light]

    def value(self, channel):
        """0 to 100. "red", "green", "blue": how much of it the colour has, 100 for the strongest of the three, whatever
        the brightness, and 0 for black. "brightness": 0 for darkness, 100 for the brightest light the sensor can
        measure; 16 more is ten times the light."""
        clear, colour = self._colour()
        if channel == "brightness":
            return round(100 * log(max(1, clear)) / log(TOP))
        return round(100 * colour[("red", "green", "blue").index(channel)])

    def name(self):
        """"red", "orange", "yellow", "green", "blue", "purple", "white" or "black" (also when nothing is there)."""
        r, g, b = self._colour()[1]
        most = max(r, g, b)
        if not most:
            return "black"
        span = most - min(r, g, b)
        if span < GREY:
            return "white"
        if most == r:
            hue = (g - b) / span * 60 % 360
        elif most == g:
            hue = (b - r) / span * 60 + 120
        else:
            hue = (r - g) / span * 60 + 240
        for limit, name in HUES:
            if hue < limit:
                return name

    def sees(self, name):
        return self.name() == name

    def white(self):
        """What the sensor sees now is white: from now on colours are compared with it."""
        clear, light = self._look()
        if min(light) <= 0:
            raise RuntimeError("too dark for white: hold the colour sensor close to white paper")
        self._white = [v / max(light) for v in light]
        self._white_clear = clear
