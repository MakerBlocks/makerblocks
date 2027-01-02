# board: ESP32S3DEVKIT
# The drv-epaper pack's driver (openblocks/packages/makerblocks-boards/packs/drv-epaper/epaper.py) against pretend
# panels: controllers of both families that keep the memories the driver writes and show them on a refresh. Checks for
# every panel that the picture arrives the right way round, that each refresh ends asleep, which kind of refresh show()
# makes, what a partial one gets as the old picture, and the errors a person with a wrong wire meets.
import sys

PACK = __file__.rsplit("/", 1)[0] + "/../../openblocks/packages/makerblocks-boards/packs/drv-epaper"
sys.path.append(PACK)
sys.path.append(PACK + "/../../shared")


class Clock:
    """Time that only passes in sleeps and looks."""

    now = 0

    @classmethod
    def sleep_ms(cls, ms):
        cls.now += ms

    @classmethod
    def ticks_ms(cls):
        cls.now += 1
        return cls.now

    @staticmethod
    def ticks_add(a, b):
        return a + b

    @staticmethod
    def ticks_diff(a, b):
        return a - b


CS, DC, RST, BUSY, PWR = 10, 9, 8, 7, 6
levels = {}
panel = None


class Pin:
    IN = 0
    OUT = 1

    def __init__(self, n, mode, value=None):
        self.n = n
        if value is not None:
            self(value)

    def __call__(self, value=None):
        if value is None:
            return panel.busy() if self.n == BUSY else levels[self.n]
        old = levels.get(self.n)
        levels[self.n] = value
        if self.n == RST and old == 0 and value == 1 and panel:
            panel.reset()


class Panel:
    """What both families share: commands with their data, asleep until a reset."""

    def __init__(self, w, h, needs_pwr=False):
        self.w, self.h = w, h
        self.needs_pwr = needs_pwr
        self.asleep = True
        self.done = 0
        self.log = []
        self.frame = None
        self.reset()

    def powered(self):
        return not self.needs_pwr or levels.get(PWR) == 1

    def write(self, data):
        if levels[CS] or not self.powered() or self.asleep:
            return
        if levels[DC] == 0:
            self.code = data[0]
            self.data = b""
            self.count = 0
            self.command(self.code)
        else:
            self.take(self.code, bytes(data))


class Ssd(Panel):
    idle = 0

    def reset(self):
        if self.powered():
            self.asleep = False
            self.data = b""
            self.regs = {}
            self.ram = {}
            self.done = Clock.now + 5

    def busy(self):
        return int(Clock.now < self.done)

    def command(self, code):
        assert not self.busy(), "command %02x while busy" % code
        if code == 0x20:
            self.log.append(self.regs.get(0x22, b"\xff")[0])
            if self.regs.get(0x22, b"\xff")[0] not in (0xB1, 0x91, 0xC0):
                self.show(self.regs.get(0x22, b"\xff")[0])
            self.done = Clock.now + 300
        elif code in (0x24, 0x26):
            self.ram[code] = bytearray()
        elif code == 0x10:
            self.asleep = True

    def take(self, code, data):
        if code in (0x24, 0x26):
            self.ram[code].extend(data)
        else:
            self.regs[code] = self.regs[code] + data if self.data else data
            self.data = data

    def show(self, how):
        assert self.regs[0x45] == bytes((0, 0, (self.h - 1) & 255, (self.h - 1) >> 8)), self.regs[0x45]
        assert self.regs[0x4F] == b"\0\0"
        self.frame = self.ram[0x24]
        self.second = self.ram.get(0x26)


class Uc(Panel):
    idle = 1

    def reset(self):
        if self.powered():
            self.asleep = False
            self.on = False
            self.regs = {}
            self.ram = {}

    def busy(self):
        # low while it works, or without power
        return int(Clock.now >= self.done) if self.powered() else 0

    def command(self, code):
        assert self.busy(), "command %02x while busy" % code
        if code == 0x04:
            self.on = True
            self.done = Clock.now + 96
        elif code == 0x02:
            self.on = False
            self.done = Clock.now + 60  # as measured on a 5.65" (F), 96 ms for the start too
        elif code == 0x12:
            assert self.on, "refresh without power"
            self.log.append(self.regs[0x00][0])
            self.frame = self.ram.get(0x13, self.ram[0x10])
            self.second = self.ram[0x10]
            self.done = Clock.now + 300
        elif code in (0x10, 0x13):
            self.ram[code] = bytearray()

    def take(self, code, data):
        if code in (0x10, 0x13):
            self.ram[code].extend(data)
        elif code == 0x07:
            assert not self.on
            self.asleep = True
        else:
            self.regs[code] = data


class Spi:
    def write(self, data):
        panel.write(data)


class FakeMachine:
    pass


class FakeMakerBlocks:
    @staticmethod
    def pin_gpio(pin):
        return {"CS": CS}.get(pin, pin)


FakeMachine.Pin = Pin
sys.modules["machine"] = FakeMachine
sys.modules["makerblocks"] = FakeMakerBlocks
sys.modules["time"] = Clock

import epaper

names = []
with open(PACK + "/epaper.py") as f:
    for line in f:
        if line.startswith("#panel ") and "|" in line:
            names.append(line.split()[1:7])


def make(name, pwr=None, rotation=0):
    global panel
    levels.clear()
    head = [n for n in names if n[0] == name][0]
    panel = None
    e = epaper.EPaper(name, Spi(), "CS", DC, RST, BUSY, pwr, rotation)
    panel = (Ssd if head[1] == "ssd" else Uc)(int(head[2]), int(head[3]), pwr is not None)
    return e, head


def seen(x, y, data=None, stride=None):
    """A pixel of the panel's own memory: 1 white."""
    data = data or panel.frame
    at = y * ((panel.w + 7) // 8 * 8) + x
    return data[at >> 3] >> (7 - (at & 7)) & 1


print("panels", len(names))
for head in names:
    name = head[0]
    if name.endswith("U"):
        continue
    e, _ = make(name)
    w, h = panel.w, panel.h
    e.pixel(3, 0)
    e.pixel(e.width - 1, 2, epaper.RED)
    e.show()
    assert panel.asleep, name
    if head[4] == "seven":
        assert len(panel.frame) == w * h // 2 and panel.frame[1] == 0x10
        assert panel.frame[2 * w // 2 + w // 2 - 1] == 0x14
    else:
        # The picture's left edge is the panel's last row on a tall panel (as Waveshare turns it).
        place = (lambda x, y: (x, y)) if w >= h else (lambda x, y: (y, h - 1 - x))
        dark = [(x, y) for y in range(h) for x in range(w) if not seen(x, y)] if w < 300 else None
        assert len(panel.frame) == (w + 7) // 8 * h, name
        colour_dark = head[4] == "bw"  # red is drawn black where there is no colour
        if head[1] == "uc" and head[4] == "red":
            black, red = panel.second, panel.frame
        else:
            black, red = panel.frame, panel.second
        assert not seen(*place(3, 0), black), name
        assert seen(*place(e.width - 1, 2), black) == (0 if colour_dark else 1), name
        if head[4] == "red":
            on = 0 if "v" in head[5] else 1
            assert seen(*place(e.width - 1, 2), red) == on and seen(*place(3, 0), red) == 1 - on, name
        if dark is not None and head[4] == "bw":
            assert sorted(dark) == sorted((place(3, 0), place(e.width - 1, 2))), (name, dark[:5])
    first = e.last
    e.pixel(5, 5)
    e.show()
    second = e.last
    e.show()
    print(name, e.width, e.height, e.colours, first, second, e.last)
    e.pixel(6, 6)
    e.show("fast")
    assert e.last == ("fast" if e._fast else "full"), name

print("turned")
for name in ("2.9V2", "4.2V2", "2.13V4"):
    for rotation in (0, 90, 180, 270):
        e, _ = make(name, rotation=rotation)
        e.pixel(1, 0)
        e.show()
        print(name, rotation, e.width, e.height, [(x, y) for y in range(panel.h) for x in range(panel.w) if not seen(x, y)])
e, _ = make("5.65F", rotation=90)
e.pixel(1, 0, epaper.BLUE)
e.show()
print("5.65F 90", [(i, hex(v)) for i, v in enumerate(panel.frame) if v != 0x11])

print("partial refreshes")
e, _ = make("2.9V2")
for i in range(8):
    e.pixel(i, 0)
    e.show()
    print(e.last, end=" ")
print([hex(v) for v in panel.log])
before = bytes(panel.frame)
e.clear()
e.show("partial")
print(e.last, bytes(panel.second) == before, all(v == 0xFF for v in panel.frame))
e.wipe()
print(e.last)
e.turn(90)
e.show("partial")
print("after turning:", e.last)

# A turned picture has the memory of the one before (a small board has no room for two), and starts white.
for name in ("5.65F", "7.5BV2", "2.13V4"):
    e, _ = make(name)
    e.pixel(3, 3, epaper.RED)
    planes = [id(p) for p in e._planes]
    e.turn(90)
    white = all(e.fb.pixel(x, y) == 1 for y in range(0, e.height, 3) for x in range(0, e.width, 3))
    print(name, "turned:", [id(p) for p in e._planes] == planes, white, e.width, e.height)

print("two controllers")
e, _ = make("4.2BV2")
panel = Uc(400, 300)
e.pixel(0, 0, epaper.YELLOW)
e.show()
print(e._controller, hex(panel.frame[0]), hex(panel.second[0]))

print("power pin")
e, _ = make("7.5V2", pwr=PWR)
print("before", levels)
e.show()
print("after", levels, all(v == 0xFF for v in panel.frame), set(panel.second))

print("wrong wires")
for name, busy in (("2.9V2", 0), ("2.9V2", 1), ("7.5V2", 1), ("7.5V2", 0)):
    e, _ = make(name, pwr=PWR)
    panel.busy = lambda: busy
    try:
        e.show()
    except OSError as error:
        print(name, busy, error, levels[PWR])
for name in ("–", "9.9 V1", ""):
    try:
        epaper.EPaper(name, Spi(), CS, DC, RST, BUSY)
    except ValueError as error:
        print(error)

print("letters")
e, _ = make("2.13V4")
e.text("Aé°", 0, 0, 16)
e.text("€\u4f60", 60, 0, 24, epaper.RED)
for y in range(0, 32):
    print("".join("#" if not e.fb.pixel(x, y) else "." for x in range(100)))
print(e.text_width("Hello"), e.text_width("Hello", 24), e.text_width("Hello\nHello you", 48), e._font(72)[1], e._font(32)[1])
for size in (16, 24):
    font = e._font(size)[0]
    total = 0
    for code in list(range(0x20, 0x7F)) + list(range(0xA0, 0x100)):
        g = font.glyph(chr(code))
        assert len(g) >= 5 + (g[3] * g[4] + 7) // 8, code
        assert g[2] + g[4] <= font.height + 1, (code, g[2], g[4], font.height)
        total += g[0]
    print(size, font.height, total)

print("shapes")
e, _ = make("1.54BV2")
e.rect(2, 1, 6, 4, epaper.RED, False)
e.rect(12, 1, 5, 4)
e.circle(25, 5, 4)
e.line(32, 1, 40, 8, epaper.BLACK, 2)
e.image(b"\xc0\x80", 2, 2, 45, 3)
for y in range(11):
    print("".join("R" if e._fbs[1].pixel(x, y) else "#" if not e.fb.pixel(x, y) else "." for x in range(50)))
