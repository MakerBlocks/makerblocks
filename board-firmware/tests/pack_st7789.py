# board: ESP32S3DEVKIT
# The drv-st7789 pack's driver (openblocks/packages/makerblocks-boards/packs/drv-st7789/colour_screen.py) against a pretend
# ST7789: what it sends at the start, the colours with 256 and with 16 places for them, what is sent of a change, the speed of
# the bus before and after, and a screen without CS.
import array
import sys

PACK = __file__.rsplit("/", 1)[0] + "/../../openblocks/packages/makerblocks-boards/packs/drv-st7789"
sys.path.append(PACK)
sys.path.append(PACK + "/../../shared")


class Clock:
    now = 0

    @classmethod
    def sleep_ms(cls, ms):
        cls.now += ms


levels = {}
CS, DC, RST, BL = 7, 4, 3, 1


class Pin:
    OUT = 1

    def __init__(self, n, mode=None, value=None):
        self.n = n
        if value is not None:
            self(value)

    def init(self, mode):
        pass

    def __call__(self, value):
        levels[self.n] = value


class PWM:
    def __init__(self, pin, freq):
        self.pin = pin

    def duty_u16(self, duty):
        levels[self.pin.n] = duty

    def deinit(self):
        pass


class Timer:
    ONE_SHOT = 0
    waiting = []

    def __init__(self, n):
        pass

    def init(self, mode, period, callback):
        self.callback = callback
        Timer.waiting.append(self)

    def deinit(self):
        Timer.waiting.remove(self)


class Machine:
    Pin = Pin
    PWM = PWM
    Timer = Timer


sys.modules["machine"] = Machine


class Board:
    pin_gpio = int


sys.modules["makerblocks"] = Board
import time

real_time = time


class Time:
    sleep_ms = Clock.sleep_ms


sys.modules["time"] = Time
import colour_screen
import makerblocks_picture

sys.modules["time"] = real_time


class Bus:
    """The bus with one ST7789 on it: commands with their data, and its memory as it is filled."""

    def __init__(self, has_cs=True):
        self.log = []
        self.modes = []
        self.has_cs = has_cs
        self.memory = array.array("H", bytes(2 * 320 * 320))

    def __str__(self):
        return "SPI(id=1, baudrate=2500000, polarity=0, phase=0, bits=8, firstbit=0, sck=12, mosi=11)"

    def init(self, baudrate, polarity, phase):
        self.modes.append((baudrate, polarity, phase))

    def write(self, data):
        assert levels.get(CS) == 0 or not self.has_cs
        data = bytes(data)
        if levels[DC] == 0:
            self.log.append([data[0], b""])
            if data[0] == 0x2C:
                window = {code: args for code, args in self.log}
                self.x1, self.x2 = (window[0x2A][0] << 8 | window[0x2A][1], window[0x2A][2] << 8 | window[0x2A][3])
                self.y, self.y2 = (window[0x2B][0] << 8 | window[0x2B][1], window[0x2B][2] << 8 | window[0x2B][3])
                self.x = self.x1
                self.sent = 0
            return
        if self.log[-1][0] != 0x2C:
            self.log[-1][1] += data
            return
        for i in range(0, len(data), 2):
            self.memory[self.y * 320 + self.x] = data[i] << 8 | data[i + 1]
            self.sent += 1
            self.x += 1
            if self.x > self.x2:
                self.x = self.x1
                self.y += 1
        assert self.y <= self.y2 + 1

    def last(self):
        """Where it was filled last, and with how many pixels."""
        return self.x1, self.x2, self.y - 1, self.y2, self.sent

    def count(self, color):
        return sum(1 for c in self.memory if c == color)


def start(size='2.25"', cs=CS, **more):
    bus = Bus(cs is not None)
    screen = colour_screen.Screen(size, bus, cs, DC, RST, BL, **more)
    return bus, screen


# the start, without what fills the memory
bus, screen = start()
print([(hex(code), args.hex()) for code, args in bus.log])
print(bus.last(), "black", bus.count(0) == 320 * 320)
print("lit", levels[BL], "bus", bus.modes[0], bus.modes[-1])

# the other ways
for way in (90, 180, 270):
    screen.turn(way)
    screen.show()
    print(way, screen.width, screen.height, bus.log[-4][1].hex(), bus.last())
# with a change that was not sent yet, which lies beyond the turned picture
screen.turn(0)
screen.show()
screen.rect(200, 0, 84, 76)
screen.turn(90)
print("turned", screen._new)
screen.turn(0)
screen.show()

# the timer may send while the next change is noted
class Min:
    asked = 0

    def __call__(self, *numbers):
        Min.asked += 1
        if Min.asked == 3:  # after the edges of the screen
            sending = Timer.waiting[0]
            sending.callback(sending)
        return min(*numbers)


screen.pixel(5, 5)
makerblocks_picture.min = Min()
screen.pixel(7, 7)
del makerblocks_picture.min
print("noted", screen._new, len(Timer.waiting))
Timer.waiting[0].callback(Timer.waiting[0])

# a change goes out once, a moment later, and only what is around it
screen.rect(10, 20, 30, 5, 0xFF0000)
screen.pixel(60, 30, 0x0000FF)
print("waiting", len(Timer.waiting))
Timer.waiting[0].callback(Timer.waiting[0])
print("sent", bus.last(), len(Timer.waiting))
print([hex(bus.memory[(y + 82) * 320 + x + 18]) for x, y in ((10, 20), (39, 24), (40, 24), (60, 30))])
before = len(bus.log)
screen.show()
print("nothing new", len(bus.log) - before)

# outside of the screen, and partly
screen.rect(-50, -50, 20, 20)
screen.circle(500, 500, 10)
screen.line(-10, -10, 5, 5)
print(screen._new)
screen.show()

# more colours than places: the nearest one
screen.clear(0)
for i in range(300):
    screen.pixel(i % 280, i // 280, (i % 32) << 19 | (i // 32) << 12)
print("colours", len(screen._known))
screen.show()
screen.clear(0x0000FF)
screen.show()
print("after clear", len(screen._known), bus.count(0x1F))

# letters
screen.clear()
screen.text("Hi\nÄ", 4, 4, 24, 0xFFFF00)
screen.show()
print("text", bus.count(0xFFE0) > 100, screen.text_width("Hi", 24), screen.text_width("Hi", 48))

# its brightness
for percent in (50, 0, 100):
    screen.brightness(percent)
    print("BL", percent, levels[BL])
_, high = start(lit="HIGH")
for percent in (25, 0, 100):
    high.brightness(percent)
    print("BL", percent, levels[BL])

# 16 colours where the memory is short, also with an odd width
real = bytearray


def short(n):
    if isinstance(n, int) and n > 20000:
        raise MemoryError
    return real(n)


colour_screen.bytearray = short
bus, screen = start('1.14"')
print("16:", screen._colour_count, screen.width, screen.height, len(screen._buf))
for way in (0, 90):
    screen.turn(way)
    screen.show()
    screen.rect(1, 1, 3, 2, 0x00FF00)
    screen.pixel(screen.width - 1, screen.height - 1, 0xFF0000)
    for i in range(30):
        screen.pixel(10 + i, 10, i << 19)
    screen.show()
    print(way, screen.width, screen.height, bus.last(), bus.count(0x07E0), bus.count(0xF800), len(screen._known))
    screen.clear(0x0000FF)
    screen.show()
    print("blue", bus.count(0x1F))
colour_screen.bytearray = lambda n: short(30000) if n > 10000 else real(n)
try:
    start('2.0"')
except MemoryError as e:
    print(e)
colour_screen.bytearray = real

# without CS it stays selected: the clock rests high, and the bus is its own
levels.pop(CS)
bus, screen = start('1.3"', cs=None)
print("no CS", CS in levels, set(bus.modes))

try:
    start('9"')
except ValueError as e:
    print(e)
