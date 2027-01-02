# Colour screens with an ST7789 on an SPI bus, 76x284 to 240x320 pixels.
#
#     from makerblocks import enable_spi, spi
#     import colour_screen
#     enable_spi(1, 12, 11)
#     screen = colour_screen.Screen('2.25"', spi(1), cs=7, dc=4, rst=3, bl=1)
#     screen.text("Hello", 10, 10, 24, 0xFFFFFF)
#
# What can be drawn, and when it goes to the screen, is in makerblocks_picture (LivePicture).
#
# The picture has one byte for each pixel, which chooses one of up to 256 colours; where there is no room for it, half a
# byte and 16 colours. A new colour takes the next free place, and the nearest one when all are taken; clear() frees them.
import array
import framebuf
import gc
import time

import machine
from makerblocks_picture import LivePicture

# The controller's memory has 240 columns and 320 rows, of which a glass shows a part.
COLUMNS, ROWS = 240, 320
# size: width, height, first column, first row, its colours and the level of BL that lights it. Colours: the order in which
# they lie, and INV when the glass needs the command for inverted ones. The 2.25" is from what its owners report (Arduino forum
# 1407473 and 1425937, TFT_eSPI 3769), but the same glass is sold with other boards: hence `colours` and `lit`.
PANELS = {
    "1.14": (135, 240, 52, 40, "RGB INV", "HIGH"),
    "1.3": (240, 240, 0, 0, "RGB INV", "HIGH"),
    "1.47": (172, 320, 34, 0, "RGB INV", "HIGH"),
    "1.54": (240, 240, 0, 0, "RGB INV", "HIGH"),
    "1.69": (240, 280, 0, 20, "RGB INV", "HIGH"),
    "1.9": (170, 320, 35, 0, "RGB INV", "HIGH"),
    "2.0": (240, 320, 0, 0, "RGB INV", "HIGH"),
    "2.25": (76, 284, 82, 18, "BGR", "LOW"),
    "2.4": (240, 320, 0, 0, "RGB INV", "HIGH"),
    "2.8": (240, 320, 0, 0, "RGB INV", "HIGH"),
}
# The order of the memory for the picture wide, tall, and both upside down: columns from the right 0x40, rows from below
# 0x80, both exchanged 0x20.
WAYS = (0x60, 0x00, 0xA0, 0xC0)
SPEED = 40000000  # the controller takes 62 MHz; wires on a breadboard do not


def _out(pin, level):
    """An output at a level; None for no pin."""
    if pin in (None, "", "None"):
        return None
    try:
        from makerblocks import pin_gpio
    except ImportError:
        pin_gpio = int
    return machine.Pin(pin_gpio(pin), machine.Pin.OUT, value=level)


@micropython.viper
def _colours(src: ptr8, out: ptr8, table: ptr8, box: ptr32):
    """The colours of box: the place of its first pixel, pixels from one row to the next, columns, rows."""
    at = box[0]
    stride = box[1]
    columns = box[2]
    rows = box[3]
    to = 0
    while rows:
        end = at + columns
        i = at
        while i < end:
            ink = src[i] << 1
            out[to] = table[ink]
            out[to + 1] = table[ink + 1]
            to += 2
            i += 1
        at += stride
        rows -= 1


@micropython.viper
def _colours_of_16(src: ptr8, out: ptr8, table: ptr8, box: ptr32):
    """The same for half a byte for each pixel."""
    at = box[0]
    stride = box[1]
    columns = box[2]
    rows = box[3]
    to = 0
    while rows:
        end = at + columns
        i = at
        while i < end:
            two = src[i >> 1]
            ink = ((two & 15) if i & 1 else (two >> 4)) << 1
            out[to] = table[ink]
            out[to + 1] = table[ink + 1]
            to += 2
            i += 1
        at += stride
        rows -= 1


class Screen(LivePicture):
    """One screen, black at first."""

    def __init__(self, size, spi, cs, dc, rst=None, bl=None, colours="", lit=""):
        """size: as in PANELS, such as '2.25"'. cs None: a screen without CS. rst None: RST is on 3.3 V. bl: its backlight.
        colours: "RGB", "BGR", "RGB INV" or "BGR INV", lit: "HIGH" or "LOW"; "" for what is usual for the size."""
        panel = PANELS.get(str(size).replace('"', "").strip())
        if panel is None:
            raise ValueError("no colour screen of %s" % size)
        self._glass = panel[:4]
        colours, lit = colours or panel[4], lit or panel[5]
        self._inverted = "INV" in colours
        self._order = 8 if "BGR" in colours else 0
        self._lit = 1 if lit == "HIGH" else 0
        self._spi = spi
        self._slow = _speed_of(spi)
        self._cs = _out(cs, 1)
        self._dc = _out(dc, 1)
        self._rst = _out(rst, 1)
        self._bl = _out(bl, 1 - self._lit)
        self._pwm = None
        self._buf = None
        self._box = array.array("i", (0, 0, 0, 0))
        self._out = bytearray(4096)
        self._start()
        self.turn(0)
        self.show()
        self._send(0x29)
        self.brightness(100)
        self._begin()

    # ----- The picture -----

    def turn(self, way):
        """0: wide, 90: tall, 180 and 270: the same upside down. The picture starts again, black."""
        self._new = None  # what was to be sent lies elsewhere now
        turns = int(way) // 90 % 4
        w, h, left, top = self._glass
        # what lies beyond the glass on the other side, for a memory that is read from there
        right, bottom = COLUMNS - w - left, ROWS - h - top
        self.width, self.height = (w, h) if turns % 2 else (h, w)
        self._first = ((top, right), (left, top), (bottom, left), (right, bottom))[turns]
        self._way = WAYS[turns]
        self._make_picture()
        self._open()
        try:
            self._send(0x36, bytes((self._way | self._order,)))
        finally:
            self._close()

    def _make_picture(self):
        w, h = self.width, self.height
        if self._buf is None:
            gc.collect()
            try:
                self._buf, self._colour_count = bytearray(w * h), 256
            except MemoryError:
                try:
                    self._buf, self._colour_count = bytearray((w + 1) // 2 * h), 16
                except MemoryError:
                    raise MemoryError("this board has not enough memory for a screen of %d x %d" % (w, h))
        # A turned picture has the same pixels; of 16 colours, rows of a whole number of bytes: all sizes are even but one.
        elif self._colour_count == 16 and len(self._buf) < (w + 1) // 2 * h:
            self._buf = self.fb = None
            return self._make_picture()
        if self._colour_count == 256:
            self._stride, form = w, framebuf.GS8
        else:
            self._stride, form = (w + 1) // 2 * 2, framebuf.GS4_HMSB
        self.fb = framebuf.FrameBuffer(self._buf, w, h, form, self._stride)
        self._table = bytearray(2 * self._colour_count)
        self.clear()

    def clear(self, color=None):
        self._known = {}
        super().clear(color)

    def _inks(self, color):
        return ((self.fb, self._ink(0xFFFFFF if color is None else int(color))),)

    def _ink(self, color):
        """The place of a colour 0xRRGGBB in the table."""
        value = (color >> 8 & 0xF800) | (color >> 5 & 0x07E0) | (color >> 3 & 0x1F)
        ink = self._known.get(value)
        if ink is None:
            ink = len(self._known)
            if ink == self._colour_count:
                return self._known[min(self._known, key=lambda other: _away(value, other))]
            self._known[value] = ink
            self._table[2 * ink], self._table[2 * ink + 1] = value >> 8, value & 255
        return ink

    def brightness(self, percent):
        """How bright the backlight is, in percent; only with a pin for it."""
        if self._bl is None:
            return
        percent = max(0, min(100, int(percent)))
        if percent in (0, 100):
            if self._pwm:
                self._pwm.deinit()
                self._pwm = None
            self._bl.init(machine.Pin.OUT)
            self._bl(self._lit if percent else 1 - self._lit)
            return
        if self._pwm is None:
            self._pwm = machine.PWM(self._bl, freq=1000)
        self._pwm.duty_u16(65535 * (percent if self._lit else 100 - percent) // 100)

    # ----- The screen -----

    def _put(self, x1, y1, x2, y2):
        """Sends these columns and rows of the picture."""
        fill = _colours if self._colour_count == 256 else _colours_of_16
        box, out = self._box, self._out
        columns = x2 - x1 + 1
        most = min(len(out) // 2 // columns, y2 - y1 + 1)
        box[1], box[2], box[3] = self._stride, columns, most
        data = memoryview(out)[: 2 * columns * most]
        left, top = self._first
        self._open()
        try:
            self._send(0x2A, _pair(left + x1, left + x2))
            self._send(0x2B, _pair(top + y1, top + y2))
            self._command(0x2C)
            y = y1
            while y <= y2:
                if y + most > y2 + 1:
                    box[3] = y2 + 1 - y
                    data = data[: 2 * columns * box[3]]
                box[0] = y * self._stride + x1
                fill(self._buf, out, self._table, box)
                self._spi.write(data)
                y += most
            if self._cs:
                self._cs(1)
        finally:
            self._close()

    def _open(self):
        """The bus as the screen likes it: fast, and for one without CS at rest high, as it then counts every edge."""
        rest = 0 if self._cs else 1
        self._spi.init(baudrate=SPEED, polarity=rest, phase=rest)

    def _close(self):
        """The bus as the program set it up, for what else is on it."""
        if self._cs:
            self._spi.init(baudrate=self._slow, polarity=0, phase=0)

    def _command(self, code):
        if self._cs:
            self._cs(0)
        self._dc(0)
        self._spi.write(bytes((code,)))
        self._dc(1)

    def _send(self, code, data=None):
        self._command(code)
        if data:
            self._spi.write(data)
        if self._cs:
            self._cs(1)

    def _start(self):
        self._open()
        if self._rst:
            time.sleep_ms(5)
            self._rst(0)
            time.sleep_ms(20)
            self._rst(1)
            time.sleep_ms(150)
        self._send(0x01)
        time.sleep_ms(150)
        self._send(0x11)
        time.sleep_ms(120)
        self._send(0x3A, b"\x55")
        self._send(0x21 if self._inverted else 0x20)
        self._send(0x13)
        self._close()


def _pair(a, b):
    return bytes((a >> 8, a & 255, b >> 8, b & 255))


def _away(a, b):
    """How different two colours of 5, 6 and 5 bits are."""
    r, g, b = (a >> 11) - (b >> 11), (a >> 5 & 63) - (b >> 5 & 63), (a & 31) - (b & 31)
    return 4 * r * r + g * g + 4 * b * b


def _speed_of(spi):
    """The speed that the program gave the bus: machine.SPI tells it only as text."""
    text = str(spi)
    at = text.find("baudrate=")
    if at < 0:
        return 1000000
    digits = ""
    for c in text[at + 9 :]:
        if not c.isdigit():
            break
        digits += c
    return int(digits)
