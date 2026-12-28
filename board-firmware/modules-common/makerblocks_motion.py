# makerblocks_motion: the motion sensor of the boards that have one (the Motion blocks). A board names its sensor once,
# in configure(); the chip is started at the first question.
#
# The axes are those of the board held upright in front of you, screen towards you, in g (1.0 = the pull of the earth):
# x is +1 with the right edge down, y is +1 with the top edge down (so -1 when upright), z is +1 lying on its back.
import time

TILT = 0.5  # g along an edge that counts as tilted: 30 degrees
SHAKE = 0.7  # g away from the 1 g of a board at rest that counts as a shake
SHAKE_READS = 8  # shaken() looks this many times, SHAKE_MS apart
SHAKE_MS = 10

_factory = None
_axes = (1, 2, 3)
_sensor = None


def configure(factory, axes=(1, 2, 3)):
    """factory() gives a sensor with read() -> (x, y, z) in g. axes says which of the chip's axes (1 to 3, negative when it
    points the other way) is the board's x, y and z."""
    global _factory, _axes, _sensor
    _factory = factory
    _axes = axes
    _sensor = None


def read():
    """(x, y, z) in g, along the board's own axes."""
    global _sensor
    if _sensor is None:
        if _factory is None:
            raise RuntimeError("this board has no motion sensor")
        _sensor = _factory()
    raw = _sensor.read()
    return tuple(raw[abs(a) - 1] * (1 if a > 0 else -1) for a in _axes)


def acceleration(axis="x"):
    """The acceleration along an axis ("x", "y", "z") or its size in any direction ("strength"), in thousandths of g."""
    v = read()
    if axis == "strength":
        return int(round(_size(v) * 1000))
    return int(round(v["xyz".index(axis)] * 1000))


def _size(v):
    return (v[0] * v[0] + v[1] * v[1] + v[2] * v[2]) ** 0.5


def tilted(direction="any"):
    """Whether the board is tilted "left", "right", "forward" (its top edge down), "back" (its bottom edge down, as when you
    hold it upright), in "any" of these ways, or lies "faceup" or "facedown"."""
    x, y, z = read()
    if direction == "left":
        return x < -TILT
    if direction == "right":
        return x > TILT
    if direction == "forward":
        return y > TILT
    if direction == "back":
        return y < -TILT
    if direction == "faceup":
        return z > 0.8
    if direction == "facedown":
        return z < -0.8
    return abs(x) > TILT or abs(y) > TILT


def shaken():
    """Whether the board is being shaken: it looks for up to 0.08 seconds."""
    for i in range(SHAKE_READS):
        if abs(_size(read()) - 1.0) > SHAKE:
            return True
        time.sleep_ms(SHAKE_MS)
    return False


def _s16(lo, hi):
    v = lo | hi << 8
    return v - 65536 if v > 32767 else v


class QMI8658:
    """QST QMI8658 (I2C 0x6B or 0x6A): the accelerometer at 4 g, 112 readings a second; the gyroscope stays off."""

    def __init__(self, i2c, addr=0x6B):
        self.i2c = i2c
        self.addr = addr
        if i2c.readfrom_mem(addr, 0x00, 1)[0] != 0x05:
            raise RuntimeError("no motion sensor answers")
        i2c.writeto_mem(addr, 0x02, b"\x40")  # CTRL1: the register number goes up by itself, low byte first
        i2c.writeto_mem(addr, 0x03, b"\x16")  # CTRL2: 4 g, 112.1 Hz
        i2c.writeto_mem(addr, 0x08, b"\x01")  # CTRL7: accelerometer on
        time.sleep_ms(30)

    def read(self):
        d = self.i2c.readfrom_mem(self.addr, 0x35, 6)
        return tuple(_s16(d[i], d[i + 1]) / 8192 for i in (0, 2, 4))


class BMA423:
    """Bosch BMA423 (I2C 0x19 or 0x18): the accelerometer at 4 g, 100 readings a second. Its step counter needs a program of
    Bosch's loaded into the chip and is not used."""

    def __init__(self, i2c, addr=0x19):
        self.i2c = i2c
        self.addr = addr
        if i2c.readfrom_mem(addr, 0x00, 1)[0] != 0x13:
            raise RuntimeError("no motion sensor answers")
        i2c.writeto_mem(addr, 0x7C, b"\x00")  # PWR_CONF: advanced power save off, so that the registers answer at once
        time.sleep_ms(1)
        i2c.writeto_mem(addr, 0x40, b"\xa8")  # ACC_CONF: 100 Hz, normal filter, continuous
        i2c.writeto_mem(addr, 0x41, b"\x01")  # ACC_RANGE: 4 g
        i2c.writeto_mem(addr, 0x7D, b"\x04")  # PWR_CTRL: accelerometer on
        time.sleep_ms(30)

    def read(self):
        d = self.i2c.readfrom_mem(self.addr, 0x12, 6)
        return tuple(_s16(d[i] & 0xF0, d[i + 1]) / 8192 for i in (0, 2, 4))
