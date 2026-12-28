# E-paper panels on an SPI bus: Waveshare's bare panels on its e-Paper Driver HAT, and the modules with the same panels.
#
#     from makerblocks import enable_spi, spi
#     import epaper
#     enable_spi(1, 12, 11)
#     epd = epaper.EPaper('2.9" V2', spi(1), cs=10, dc=9, rst=8, busy=7, pwr=None)
#     epd.text("Hello", 10, 10, 24)
#     epd.show()
#
# Drawing changes a picture in memory; show() is the one call that touches the panel. It powers the panel up, resets
# it, sends the picture, waits for the refresh and puts the panel to sleep again, every time: a panel left awake keeps
# its high voltage on, which damages it. The picture shown last is kept in memory, so that a partial refresh works after
# that sleep too.
#
# The panels are lines of data at the end of this file (`#panel`), and so are the letters: comments take no memory on
# the board, and only what is used is read. The command sequences and the wave tables (`32...`, `20...` to `24...`) in
# the panel lines are taken from Waveshare's Python drivers (github.com/waveshareteam/e-Paper, commit d28b3c4c):
#
#   Permission is hereby granted, free of charge, to any person obtaining a copy of this software and associated
#   documentation files (the "Software"), to deal in the Software without restriction, including without limitation the
#   rights to use, copy, modify, merge, publish, distribute, sublicense, and/or sell copies of the Software, and to
#   permit persons to whom the Software is furnished to do so, subject to the following conditions: The above copyright
#   notice and this permission notice shall be included in all copies or substantial portions of the Software. THE
#   SOFTWARE IS PROVIDED "AS IS", WITHOUT WARRANTY OF ANY KIND, EXPRESS OR IMPLIED, INCLUDING BUT NOT LIMITED TO THE
#   WARRANTIES OF MERCHANTABILITY, FITNESS FOR A PARTICULAR PURPOSE AND NONINFRINGEMENT. IN NO EVENT SHALL THE AUTHORS
#   OR COPYRIGHT HOLDERS BE LIABLE FOR ANY CLAIM, DAMAGES OR OTHER LIABILITY WHETHER IN AN ACTION OF CONTRACT, TORT OR
#   OTHERWISE, ARISING FROM, OUT OF OR IN CONNECTION WITH THE SOFTWARE OR THE USE OR OTHER DEALINGS IN THE SOFTWARE.
#
# The letters are Montserrat Medium, Copyright 2011 The Montserrat Project Authors (github.com/JulietaUla/Montserrat),
# SIL Open Font License 1.1 (openfontlicense.org), drawn in one bit per pixel.
import binascii
import framebuf
import gc
import time

import machine

BLACK = 0
WHITE = 1
GREEN = 2
BLUE = 3
RED = 4
YELLOW = 5
ORANGE = 6

_SILENT = "does not answer: check PWR, the other wires"
_REFRESH_MS = 60000  # the slowest panels take about 35 s, longer in the cold


def _gpio(pin):
    """The GPIO of a board pin (the firmware's pin ids and silk names)."""
    try:
        from makerblocks import pin_gpio
    except ImportError:
        return int(pin)
    return pin_gpio(pin)


@micropython.viper
def _bits(src: ptr8, dst: ptr8, start: int, step: int, count: int):
    """Clears bit i of dst for each i below count whose bit start + i * step of src is 0; the rest stays."""
    i = 0
    at = start
    while i < count:
        if not (src[at >> 3] & (0x80 >> (at & 7))):
            dst[i >> 3] = dst[i >> 3] & (0xFF ^ (0x80 >> (i & 7)))
        i += 1
        at += step


@micropython.viper
def _nibbles(src: ptr8, dst: ptr8, start: int, step: int, count: int):
    """The same for 4 bits per pixel: copies them."""
    i = 0
    at = start
    while i < count:
        value = src[at >> 1]
        value = (value & 15) if at & 1 else (value >> 4)
        if i & 1:
            dst[i >> 1] = (dst[i >> 1] & 0xF0) | value
        else:
            dst[i >> 1] = (dst[i >> 1] & 0x0F) | (value << 4)
        i += 1
        at += step


@micropython.viper
def _invert(data: ptr8, count: int):
    i = 0
    while i < count:
        data[i] = data[i] ^ 0xFF
        i += 1


def _key(name):
    """'2.9" (B) V4' -> '2.9BV4': a panel's name as its line of data has it."""
    return "".join(c for c in str(name).upper() if c.isdigit() or c == "." or "A" <= c <= "Z")


def _panel(key):
    """The fields of a panel's line: key, controller, width, height, colours, flags, start, full, fast, partial."""
    want = b"#panel " + key.encode() + b" "
    with open(__file__, "rb") as f:
        while True:
            line = f.readline()
            if not line:
                return None
            if line.startswith(want):
                fields = [x.strip() for x in line.decode().split("|")]
                head = fields[0].split()
                return head[1:] + fields[1:]


class _Font:
    """The letters of one size, read from this file when they are first used."""

    WIDTH = 100
    EXTRA = "\u20ac\u2013\u2014\u2018\u2019\u201c\u201d\u201e\u2026"
    COUNT = 95 + 96 + len(EXTRA)

    def __init__(self, size):
        self.known = {}
        want = b"#font %d " % size
        with open(__file__, "rb") as f:
            while True:
                line = f.readline()
                if not line:
                    raise ValueError("epaper.py is not complete: upload the program again")
                if line.startswith(want):
                    self.height = int(line.split()[2])
                    self.at = f.tell()
                    return

    def _read(self, f, start, count):
        """count bytes from byte start of the font's data; both are multiples of 3 (4 characters)."""
        start = start // 3 * 4
        end = start + count // 3 * 4
        first = start // self.WIDTH
        # Each line is a "#", WIDTH characters and a newline.
        f.seek(self.at + first * (self.WIDTH + 2))
        text = f.read((end - 1) // self.WIDTH * (self.WIDTH + 2) + self.WIDTH + 1 - first * (self.WIDTH + 2))
        text = text.replace(b"\n", b"").replace(b"#", b"")
        return binascii.a2b_base64(text[start - first * self.WIDTH : end - first * self.WIDTH])

    def _index(self, char):
        code = ord(char)
        if 0x20 <= code < 0x7F:
            return code - 0x20
        if 0xA0 <= code < 0x100:
            return code - 0xA0 + 95
        at = self.EXTRA.find(char)
        return at + 191 if at >= 0 else -1

    def glyph(self, char):
        """advance, left + 8, top, width, height and the bits; a box for a letter the font does not have."""
        found = self.known.get(char)
        if found is None:
            i = self._index(char)
            if i < 0:
                size = self.height * 3 // 5
                return bytes((size, 9, self.height // 5, size - 2, size)) + b"\xff" * (size * size // 8)
            with open(__file__, "rb") as f:
                at = self._read(f, i * 3, 3)
                found = self._read(f, (self.COUNT + (at[0] << 8 | at[1])) * 3, at[2] * 3)
            if len(self.known) > 60:
                self.known.clear()
            self.known[char] = found
        return found


class EPaper:
    """One panel. Its picture starts white; nothing is shown before show()."""

    def __init__(self, panel, spi, cs, dc, rst, busy, pwr=None, rotation=0):
        fields = _panel(_key(panel))
        if fields is None:
            if _key(panel):
                raise ValueError("no e-paper panel %s" % panel)
            raise ValueError("choose the panel in the 'set up e-paper' block")
        self.panel = panel
        self._controller = fields[1]
        self._native = (int(fields[2]), int(fields[3]))
        self.colours = {"bw": 2, "red": 3, "seven": 7}[fields[4]]
        self._flags = fields[5]
        self._start, self._full, self._fast, self._partial = fields[6:10]
        self._spi = spi
        out = machine.Pin.OUT
        self._pwr = None if pwr in (None, "", "None") else machine.Pin(_gpio(pwr), out, value=0)
        # A HAT that is switched off gets no level on its other lines.
        on = 0 if self._pwr else 1
        self._cs = machine.Pin(_gpio(cs), out, value=on)
        self._dc = machine.Pin(_gpio(dc), out, value=0)
        self._rst = machine.Pin(_gpio(rst), out, value=on)
        self._busy = machine.Pin(_gpio(busy), machine.Pin.IN)
        self._fonts = {}
        self.full_every = 5  # partial refreshes in a row before show() makes a full one
        self.last = None  # how show() refreshed last: "full", "fast", "partial" or None when nothing had changed
        self._planes = None
        self.turn(rotation)

    # ----- The picture -----

    def turn(self, rotation):
        """0: wide, 90: tall, 180 and 270: the same upside down. The picture starts again, white."""
        turns = int(rotation) // 90 % 4
        w, h = self._native
        self.width, self.height = (max(w, h), min(w, h)) if turns % 2 == 0 else (min(w, h), max(w, h))
        # How the rows of the panel are read from the picture (`_send`): a panel whose own rows are the short side
        self._turns = turns if w >= h else (turns + 3) % 4
        planes, self._planes = self._planes, None
        self._shown = self._fbs = self.fb = None
        self._crc = None
        self._partials = 0
        if self.colours == 7:
            self._stride = (self.width + 1) // 2 * 2
            size, count, form = self._stride * self.height // 2, 1, framebuf.GS4_HMSB
        else:
            self._stride = (self.width + 7) // 8 * 8
            size, count, form = self._stride * self.height // 8, self.colours - 1, framebuf.MONO_HLSB
        # A turned picture is as large on most panels: it takes the memory of the one before, a second has no room.
        if not planes or len(planes[0]) != size:
            planes = None
        gc.collect()
        try:
            self._planes = planes or [bytearray(size) for _ in range(count)]
        except MemoryError:
            raise MemoryError("this board has not enough memory for the picture of a %s panel" % self.panel)
        self._fbs = [framebuf.FrameBuffer(p, self.width, self.height, form) for p in self._planes]
        self.fb = self._fbs[0]
        self.clear()

    def _inks(self, color):
        """(frame buffer, value) for each plane: black and white, then the panel's colour."""
        color = int(color)
        if self.colours == 7:
            return ((self.fb, color if 0 <= color <= 6 else BLACK),)
        if self.colours == 3:
            extra = color in (RED, YELLOW, ORANGE)
            return ((self.fb, 1 if extra or color == WHITE else 0), (self._fbs[1], 1 if extra else 0))
        return ((self.fb, 1 if color == WHITE else 0),)

    def clear(self, color=WHITE):
        for fb, ink in self._inks(color):
            fb.fill(ink)

    def pixel(self, x, y, color=BLACK):
        for fb, ink in self._inks(color):
            fb.pixel(int(x), int(y), ink)

    def line(self, x1, y1, x2, y2, color=BLACK, thick=1):
        x1, y1, x2, y2, thick = int(x1), int(y1), int(x2), int(y2), max(1, int(thick))
        across = abs(x2 - x1) >= abs(y2 - y1)
        for fb, ink in self._inks(color):
            for i in range(-(thick // 2), thick - thick // 2):
                if across:
                    fb.line(x1, y1 + i, x2, y2 + i, ink)
                else:
                    fb.line(x1 + i, y1, x2 + i, y2, ink)

    def rect(self, x, y, w, h, color=BLACK, filled=True):
        for fb, ink in self._inks(color):
            fb.rect(int(x), int(y), int(w), int(h), ink, bool(filled))

    def circle(self, x, y, r, color=BLACK, filled=True):
        for fb, ink in self._inks(color):
            fb.ellipse(int(x), int(y), int(r), int(r), ink, bool(filled))

    def image(self, bitmap, w, h, x=0, y=0, color=BLACK):
        """Draws a picture of one bit per pixel (rows from the left, padded to whole bytes): its 1s in the colour."""
        w, h, stride = int(w), int(h), (int(w) + 7) // 8 * 8
        for row in range(h):
            for col in range(w):
                at = row * stride + col
                if bitmap[at >> 3] & (0x80 >> (at & 7)):
                    self.pixel(int(x) + col, int(y) + row, color)

    def _font(self, size):
        """The letters for a size and how many times larger to draw them: 16, 24, 32, 48, 64, 72 and so on."""
        size = max(16, int(size))
        base = 24 if size % 24 == 0 or 24 <= size < 32 else 16
        if base not in self._fonts:
            self._fonts[base] = _Font(base)
        return self._fonts[base], size // base

    def text_width(self, text, size=16):
        font, times = self._font(size)
        return max(sum(font.glyph(c)[0] for c in line) for line in str(text).split("\n")) * times

    def text(self, text, x, y, size=16, color=BLACK):
        """Writes a text, its top left corner at x, y; a new line in it starts a new line."""
        font, times = self._font(size)
        inks = self._inks(color)
        y = int(y)
        for line in str(text).split("\n"):
            at = int(x)
            for char in line:
                advance, left, top, w, h, *_ = glyph = font.glyph(char)
                bit = 40
                for row in range(h):
                    run = 0
                    for col in range(w + 1):
                        if col < w and glyph[bit >> 3] & (0x80 >> (bit & 7)):
                            run += 1
                        elif run:
                            for fb, ink in inks:
                                fb.fill_rect(
                                    at + (left - 8 + col - run) * times, y + (top + row) * times, run * times, times, ink
                                )
                            run = 0
                        if col < w:
                            bit += 1
                at += advance * times
            y += font.height * times

    # ----- The panel -----

    def show(self, mode="auto"):
        """Puts the picture on the panel and waits until it is there.

        auto: nothing when the picture is the one shown; else a partial refresh where the panel has one (under a second,
        without flashing), and a full one the first time and after every `full_every` partial ones, which clears the
        shadows they leave. full, fast, partial: that refresh, or a full one where the panel has no such.
        """
        crc = 0
        for plane in self._planes:
            crc = binascii.crc32(plane, crc)
        self.last = None
        if mode == "auto":
            if crc == self._crc:
                return
            mode = "partial" if self._partials < self.full_every else "full"
        if mode == "partial" and not (self._partial and self._shown):
            mode = "full"
        if mode == "fast" and not self._fast:
            mode = "full"
        # A refresh that fails leaves the panel with neither picture.
        shown, self._shown, self._crc = self._shown, None, None
        try:
            self._refresh(mode, shown)
        finally:
            self._off()
        self._partials = self._partials + 1 if mode == "partial" else 0
        self._crc = crc
        self.last = mode
        if self._partial:
            try:
                if shown is None:
                    gc.collect()
                    shown = bytearray(self._planes[0])
                else:
                    shown[:] = self._planes[0]
                self._shown = shown
            except MemoryError:
                pass  # without it every refresh is a full one

    def wipe(self):
        """A white picture, shown with a full refresh: how a panel should be put away."""
        self.clear()
        self.show("full")

    def _off(self):
        if self._pwr:
            for pin in (self._cs, self._dc, self._rst, self._pwr):
                pin(0)

    def _command(self, code, data=None):
        self._cs(0)
        self._dc(0)
        self._spi.write(bytes((code,)))
        self._dc(1)
        if data:
            self._spi.write(data)
        self._cs(1)

    def _run(self, steps):
        """The commands of a panel line: hex bytes, `zNN` for NN (hex) zero bytes, `!` to wait until it is ready."""
        for step in steps.split():
            wait = step.endswith("!")
            first, *more = (step[:-1] if wait else step).split("z")
            data = binascii.unhexlify(first)
            for part in more:
                data += bytes(int(part[:2], 16)) + binascii.unhexlify(part[2:])
            self._command(data[0], data[1:])
            if wait:
                self._ready()

    def _ready(self, timeout=5000, trouble="stays busy: check the BUSY wire"):
        """Waits until the panel is not busy. BUSY is high while an SSD controller works, low while a UC one does."""
        idle = 0 if self._controller == "ssd" else 1
        # A UC controller takes a while to say that it is busy.
        time.sleep_ms(100 if self._controller != "ssd" else 10)
        until = time.ticks_add(time.ticks_ms(), timeout)
        while self._busy() != idle:
            if time.ticks_diff(until, time.ticks_ms()) < 0:
                raise OSError("the e-paper %s and the chosen panel" % trouble)
            time.sleep_ms(10)

    def _update(self, code):
        """Starts the refresh, makes sure that it started, and waits for its end."""
        idle = 0 if self._controller == "ssd" else 1
        self._command(code)
        until = time.ticks_add(time.ticks_ms(), 1000)
        while self._busy() == idle:
            if time.ticks_diff(until, time.ticks_ms()) < 0:
                raise OSError("the e-paper %s and the chosen panel" % _SILENT)
        self._ready(_REFRESH_MS)

    def _refresh(self, mode, shown):
        self._cs(1)
        if self._pwr:
            self._pwr(1)
        self._rst(1)
        time.sleep_ms(100)
        # Short: a long low on RST switches the older HAT off.
        self._rst(0)
        time.sleep_ms(2)
        self._rst(1)
        time.sleep_ms(100)
        if "u" in self._flags and self._busy():
            # This panel is sold with two controllers; at rest their BUSY lines differ.
            other = _panel(_key(self.panel) + "U")
            self._controller, self._flags = other[1], other[5]
            self._start, self._full, self._fast, self._partial = other[6:10]
        # A HAT without power holds BUSY low, which is busy for a UC controller.
        self._ready(trouble=_SILENT if self._controller != "ssd" else "stays busy: check the BUSY wire")
        steps = {"full": self._full, "fast": self._fast, "partial": self._partial}[mode]
        before, _, after = steps.partition(";")
        if self._controller == "ssd":
            self._refresh_ssd(mode, shown, before, after)
        else:
            self._refresh_uc(mode, shown, before)

    def _refresh_ssd(self, mode, shown, before, after):
        self._command(0x12)
        self._ready()
        self._run(self._start)
        w, h = self._native
        x_end, y_end = (w - 1) >> 3, h - 1
        self._command(0x11, b"\x03")
        if "x" in self._flags:  # the columns counted in pixels
            self._command(0x44, bytes((0, 0, (w - 1) & 255, (w - 1) >> 8)))
        else:
            self._command(0x44, bytes((0, x_end)))
        self._command(0x45, bytes((0, 0, y_end & 255, y_end >> 8)))
        self._run(before)
        home = bytes(2 if "x" in self._flags else 1)
        # The second memory: the colour, or the picture before (a partial refresh changes what differs from it).
        if "1" not in self._flags:
            self._command(0x4E, home)
            self._command(0x4F, b"\0\0")
            if self.colours == 3:
                self._send(0x26, self._planes[1])
            else:
                self._send(0x26, shown if mode == "partial" else self._planes[0])
        self._command(0x4E, home)
        self._command(0x4F, b"\0\0")
        self._send(0x24, self._planes[0])
        self._run(after)
        self._update(0x20)
        self._command(0x10, b"\x01")

    def _refresh_uc(self, mode, shown, before):
        self._run(self._start)
        self._run(before)
        if self.colours == 7:
            self._send(0x10, self._planes[0])
            self._command(0x04)
            self._ready()
        elif self.colours == 3:
            self._send(0x10, self._planes[0])
            self._send(0x13, self._planes[1], "v" in self._flags)
        else:
            if mode == "partial":
                self._send(0x10, shown)
            elif "w" in self._flags or "k" in self._flags:
                self._send(0x10, None, "k" in self._flags)
            else:
                self._send(0x10, self._planes[0], "i" in self._flags)
            self._send(0x13, self._planes[0])
        self._update(0x12)
        if self.colours == 7:
            self._command(0x02)
            # BUSY is low for 60 ms on a 5.65" (F); Waveshare's code expects it to end low. The picture is there.
            time.sleep_ms(500)
        else:
            self._run("50F7 02!")
        self._command(0x07, b"\xa5")

    def _send(self, code, plane, invert=False):
        """A plane as the panel's memory takes it, row by row; None for a white one."""
        w, h = self._native
        picture_w, picture_h, stride, turns = self.width, self.height, self._stride, self._turns
        four = self.colours == 7
        row = bytearray((w + 1) // 2 if four else (w + 7) // 8)
        white = b"\xff" * len(row)
        self._command(code)
        self._cs(0)
        self._dc(1)
        for y in range(h):
            if plane is None or not four:
                row[:] = white
            if plane is not None:
                if turns == 0:
                    start, step = y * stride, 1
                elif turns == 1:
                    start, step = (picture_h - 1) * stride + y, -stride
                elif turns == 2:
                    start, step = (picture_h - 1 - y) * stride + picture_w - 1, -1
                else:
                    start, step = picture_w - 1 - y, stride
                (_nibbles if four else _bits)(plane, row, start, step, w)
            if invert:
                _invert(row, len(row))
            self._spi.write(row)
        self._cs(1)


# The panels: `#panel <name> <controller> <width> <height> <colours> <flags> | start | full | fast | partial`, width and
# height as the panel's memory has them. The commands are hex, sent in order (`_run`); for an SSD controller `;` stands
# where the picture is sent, and command 20 follows. An empty fast or partial: the panel has no such refresh.
# Flags: u: also sold with a UC controller (its line has the name with a U); x: 16-bit columns; 1: one memory; i: the
# old picture is sent inverted; w, k: sent white, black; v: the colour's memory has 0 for the colour; -: none.
# On an SSD controller a full refresh uses the panel's own waves, which follow the temperature (22F7).
#
#panel 1.54V2 ssd 200 200 bw - | 01C70000 3C05 1880 | ;22F7 | | 3C80 ;22FF
#panel 1.54BV2 ssd 200 200 red - | 01C70000 3C05 1880 | ;22F7 | |
#panel 2.13V4 ssd 122 250 bw - | 01F90000 3C05 210080 1880 | ;22F7 | 22B1 20! 1A6400 2291 20! ;22C7 | 3C80 ;22FF
#panel 2.13V3 ssd 122 250 bw - | 01F90000 3C05 210080 1880 | ;22F7 | | 320040z0A8080z0A4040z0B80z1614z0601z0601z45222222222222z03 3F22 0317 04410032 2C36 37z0540z04 3C80 ;22CF
#panel 2.13V2 ssd 122 250 bw - | 7454 7E3B 01F90000 3C03 2C55 0315 0441A832 3A30 3B0A | 32806040z04106020z04806040z04106020z0B030300000209090000020303000002z14 ;22C7 | | 2C26 32z0780z0640z140Az22 37z04400000 22C0 20! 3C01 ;220C
#panel 2.13D uc 104 212 bw k | 04! 001F0D 616800D4 5097 | | |
#panel 2.13BV4 ssd 122 250 red - | 01F90000 3C05 1880 210080 | ; | |
#panel 2.13BV3 uc 104 212 red v | 04! 000F89 616800D4 5077 | | |
#panel 2.66 ssd 152 296 bw - | 01270100 3C05 210080 1880 | ;22F7 | | 320040z0A8080z0A4040z0B80z160Az050201z0601z45222222222222z03 3F22 0317 0441B032 2C36 37z0540z04 3C80 ;22CF
#panel 2.66B ssd 152 296 red - | 210080 | ; | |
#panel 2.7V2 ssd 176 264 bw - | 3C05 1880 | ;22F7 | 22B1 20! 1A6400 2291 20! ;22C7 | 3C80 ;22FF
#panel 2.7BV2 ssd 176 264 red - | | ; | |
#panel 2.9V3 ssd 128 296 bw - | 01270100 3C05 210080 1880 | ;22F7 | 1A64 ;22D7 | 3C80 ;22FF
#panel 2.9V2 ssd 128 296 bw - | 01270100 3C05 210080 1880 | ;22F7 | | 320040z0A8080z0A4040z0B80z160Az050101z0601z45222222222222z03 3F22 0317 0441B032 2C36 37z0540z04 3C80 ;22CF
#panel 2.9V1 ssd 128 296 bw 1 | 01270100 0CD7D69D 2CA8 3A1A 3B08 | 3250AA55AA11z0FFFFF1Fz07 ;22C4 | |
#panel 2.9D uc 128 296 bw k | 04! 001F 61800128 5097 | | |
#panel 2.9BV4 ssd 128 296 red - | 01270100 3C05 210080 1880 | ;22F7 | 22B1 20! 1A5A00 2291 20! ;22C7 |
#panel 2.9BV3 uc 128 296 red v | 04! 000F89 61800128 5077 | | |
#panel 3.7 ssd 280 480 bw x | 46F7! 47F7! 01DF0100 0300 0441A832 3C03 0CAEC7C3C0C0 1880 2C44 37z0A | 322A05z08052Az082A15z08050Az1302030A0002060A05z292222222222 ;22C7 | |
#panel 4.01F uc 640 400 seven - | 002F00 0137000505 0300 06C7C71D 4100 5037 6022 6102800190 E3AA | | |
#panel 4.2V2 ssd 400 300 bw - | 3C05 1880 | 214000 ;22F7 | 214000 1A6E 2291 20! ;22C7 | 210000 3C80 ;22FF
#panel 4.2V1 uc 400 300 bw w | 0103002B2B 06171717 04! 00BF 303C 610190012C 8212 5097 | 20000808000002000F0F000001000808000002z1A 21500808000002900F0F000001A00808000002z18 22500808000002900F0F000001A00808000002z18 23200808000002900F0F000001100808000002z18 24A00808000002900F0F000001500808000002z18 | | 20000120010001z26 21000120010001z24 22200120010001z24 23100120010001z24 24000120010001z24
#panel 4.2BV2 ssd 400 300 red u | 3C05 1880 | ;22F7 | |
#panel 4.2BV2U uc 400 300 red - | 04! 000F | | |
#panel 4.2C uc 400 300 red v | 06171717 04! 000F | | |
#panel 5.65F uc 600 448 seven - | 00EF08 0137002323 0300 06C7C71D 303C 4100 5037 6022 61025801C0 E3AA | | |
#panel 5.83V2 uc 648 480 bw - | 001F | 502107 04! | 502907 E002 E55A 04! | 50A907 E002 E56E 04!
#panel 5.83BV2 uc 648 480 red - | 0107073F3F 04! 000F 61028801E0 1500 501107 6022 | | |
#panel 7.5V2 uc 800 480 bw i | 001F 61032001E0 1500 6022 | 0617172817 0107072817 502907 04! | 0627271817 502907 E002 E55A 04! | 50A907 E002 E56E 04!
#panel 7.5BV2 uc 800 480 red - | 000F 61032001E0 1500 501107 6022 | 0107073F3F 0617172817 04! | 0627271817 E002 E55A 04! |
#panel 13.3K ssd 960 680 bw x | 0CAEC7C3C080 01A70200 3C05 1880 | ;22F7 | | 3C80 ;22FF
#panel 13.3B ssd 960 680 red x | 0CAEC7C3C080 01A70200 3C01 1880 | ;22F7 | |
# ---- letters: written by scripts/epaper-fonts.py ----
#font 16 21
#AAACAAIDAAUDAAgIABAHABcIAB8HACYCACgEACwEADAEADQEADgDADsCAD0CAD8GAEUHAEwEAFAHAFcGAF0HAGQHAGsGAHEHAHgH
#AH8HAIYDAIkDAIwEAJAEAJQEAJgGAJ4MAKoIALIHALkHAMAHAMcGAM0GANMHANoHAOEDAOQGAOoHAPEGAPcIAP8HAQYIAQ4HARUJ
#AR4HASUGASsHATIHATkIAUELAUwIAVQHAVsHAWIEAWYHAW0FAXIEAXYCAXgCAXoFAX8HAYYFAYsGAZEFAZYFAZsHAaIHAakDAawF
#AbEHAbgDAbsIAcMGAckFAc4HAdUGAdsEAd8FAeQFAekFAe4GAfQHAfsGAgEHAggFAg0FAhIDAhUFAhoDAh0CAh8DAiIGAigHAi8H
#AjYIAj4DAkEGAkcCAkkIAlEDAlQEAlgDAlsCAl0IAmUCAmcDAmoFAm8EAnMEAncCAnkGAn8HAoYCAogDAosEAo8DApIEApYKAqAK
#AqoKArQGAroKAsQKAs4KAtgKAuIJAusKAvUKAv8JAwgHAw8HAxYHAx0HAyQFAykFAy4FAzMFAzgJA0EIA0kKA1MKA10KA2cKA3EJ
#A3oEA34JA4cIA48IA5cIA58HA6YIA64HA7UHA7wGA8IGA8gGA84GA9QGA9oGA+AHA+cGA+0GA/MGA/kGA/8GBAUEBAkEBA0FBBIE
#BBYHBB0HBCQGBCoGBDAGBDYGBDwGBEIEBEYGBEwGBFIGBFgGBF4GBGQIBGwIBHQIBHwIBIQCBIYDBIkCBIsCBI0DBJADBJMDBJYD
#BAgAAAAABAkEAgz//Q8ABgkEBAWZmZAACwgECwwIgRBiP/EQIgRAiP/CIMQRgAAACgkCCBAICD5vyMjIeB4LCYnvfggIDQkEDAxw
#TQiJiJCKCWB04JMJEREhtg4ACwkECgw8GYYhmCwOB4syh6DOffIAAwkEAQX4BQoEAw9rSSSSTJgABQkEAw+ZJtttpaAABggEBgYT
#V57UQAAACQkHBwcQIEfxAgQABAkNAgX+gAAABgkKBAHwBAkNAgLwBgcCBhAEMIIYQQwghhBDCCAACwkECQw8O7DYOBwOBwPB4Z3H
#gAAABggEBAzxEREREREACQgECQw+c5DAIDAYGBgYGBgP8AAACQgECAx/AwYMCB4HAQGB534ACwkECgwGAwCAYDAYhiMI/8CAIAgA
#CQgECQw/EBgMBgPwHAMBoLnHwAAACgkECAwfckDAwL7jwcHBdz4ACggECQz/4PBYYDAwGAgMBAYDAAAACgkECQw+M7DYLDHzjYKB
#4LnHwAAACggECQw+O5BYNBsc/gMBgZnPgAAABAkHAgjwDwAABAkHAgrwP6AACQkGBwcCOcYHAcCACQkHBwX+AAAP4AAACQkGBwfA
#4HgR3iAACQgECAw+50MDAwYMCAAAGAgAEQkEDw8PwDjhgGI9bM5TDOYIyBGYIzDPM9I8xgADjAPwAAAADAcEDAwGAOAPALAZgRgw
#gwx/xgZAbAMADAoECQz+QaBwODfyDwGAwOD/4AAADAkECgwfDnYLAMAgCAMAwBgjnHwADQoECgz+IegaA4BgGAYBgOBoe/gACwoE
#CAz/gICAgP6AgICAgP8ACgoECAz/gICAgID+gICAgIAADAkECgwfDnYHAMAgCA8DwNgznHwADQoECQyAwGAwGA/+AwGAwGAwEAAA
#BQoEAQz/8AAACAcEBwx+DBgwYMGDBwszwAAADAoECQyBwaGRiYWD4djGQaDQMAAACgoEBwyBAgQIECBAgQIH8AAADwoEDAyAPAfA
#fg+guxuZOLOOOGOEOAMADQoECQyA4Hg2GwzGMw2GweBwEAAADQkEDAwfA5xgbAbAOAOAPAPAZgY5wfAADAoECQz+Q6BQOBwODfyA
#QCAQAAAADQkEDA4fA5xgbAbAOAOAPAPAZgY5wfADEB8ADAoECQz+Q6BQOBwODfyGQSDQMAAACgkECAw+Z8DAwHgeAwGB53wACQgE
#CQz/hAIBAIBAIBAIBAIBAAAADQoECQyBwOBwOBwOBwOB4NnHwAAACwcECwzAKA2BMGMMYQRgyBsB4DgDAAAAEgkEEQyBgeDAsHDI
#eEYkIxMwmZBISDQsHh4GBgMDAAAACwgECwzgzBDGDYGgHAOA0BMGMYNgcAAACgcECgzAUDYYxDMGgOAwDAMAwDAACwkECQz/gMDA
#wMBgYGBgMDAf8AAABQoEAw/ySSSSSTgABgcCBxDAgYECBgQIGBAgYECBgQAABQgEBA/zMzMzMzMz8AAACQkHBwcYcKEkSPCACAgP
#CAH/CgoEBALDCgkHBwl9nBgX+GDnegAACwkECQzAYDAbzzcPA4HA8PzbwAAACQkHCAk8Z8KAgIDCZzwACwkECAwBAQE9Z8OBgYHD
#Zz0ACgkHCAk8ZsOB/4DAZzwABggEBgwc0j8ggggggggACwkHCQw9s/DwOBwPDs89gLnPwAAACwkECQzAYDAbz3YLBYPB4PB4MAAA
#BAkEAgzz//8ABQYEBA8zAREREREb4AAACgkECQzAYDAYbGZjYfDsYzDYMAAABAkEAgz///8AEQkHDwneee+bDhYIPBB4IPBB4IPB
#BgAACwkHCQnee7BYLB4PB4PBgAAACgkHCAk8ZsOBgYHDZjwACwkHCQzeebh4HA4Hh+beYDAYAAAACwkHCAw9Z8OBgYHDZz0BAQEA
#BwkHBQnfsYxjGMAACAgHCAk+ZkBgPAYD5nwABwgFBgsgj8gggggg0cAACwkHCAnBwcHBwcFDZz0ACQcHCQnBoJjMYiGwUDgYAAAA
#DggHDgnDBQw0OJmiJJiTQ8UGHBhgCQgHCQnDMQ2DgIDg2MTBgAAACQcHCQzBoJjMQiGwUDgIDCweAAAACAkHBwn+CDDDDBBg/gAA
#BgkEBA82ZmZsZmZmMAAABQoEAQ///gAABggEBQ/jCEIQxzEIQjOACQkIBwJzPAAABAgAAAAABAkHAgzwf/8ACQkFCA0ICDxvyoiI
#iMpvPAgICggECgwHxzEAwDAMD/DAMAwDA/8ACwgFCwtAX/zmEEYEwJgRBjGP+wGACwcECwzAbAiDGEEYNgOD/gQP+BACAAAABQoE
#AQ/8fgAACAgECA0/dkBgPE5CQj4GAkb8CgoDBQHYDQkDCwwfBjEBRxmzYGgNgZEr6YYPgAAABgkEBAb5H58ACAkJBwYmk2bEhMAA
#CQkJBwT+BAgQAAgAAAAADQkDCwwfBjEBTxkTImRM+ZIqKYYPgAAACgoDBQH4BwkEBQV04x8ACQkGBwoQIEfxAgQAAfwABwgDBgd7
#MEIRh8AABwgDBgd8IQYHN4AACgwEBAJ8CwkHCAvBwcHBwcHj/cDAwAAACggECQ4/vP5/N5vMJhMJhMJhMJhMBAkKAgLwCgsRAwNH
#gAAABwkDBQfhCEIT4AAABwkEBQZ24xj4CAkJBgaRJtlKQAAAEQkEDwzgMEBAgQEEAggEIT7EARgEJBj8IBCAIAAAEQkEDwzgMEBA
#gQEEAggEJ77ZAQIECBggIICD8AAAEQgEEAx8GAgQECAYQARARIT9iAEYAhIGPwQCCAIACQkHCAsYGAAIEDBgwMDDfgAADAcBDA8Y
#AGAAAGAOAPALAZgRgwgwx/xgZAbAMAAADAcBDA8DgGAAAGAOAPALAZgRgwgwx/xgZAbAMAAADAcBDA8GAZgAAGAOAPALAZgRgwgw
#x/xgZAbAMAAADAcADA8MgTAAAGAOAPALAZgRgwgwx/xgZAbAMAAADAcBDA4JAAAGAOAPALAZgRgwgwx/xgZAbAMADAcADA8JAHAA
#AGAOAPALAZgRgwgwx/xgZAbAMAAAEQcEEAwD/wKABoAEgAyACP4YgDCAP4BggGCAwP8ADAkEChAfDnYLAMAgCAMAwBgjnHwAAQAg
#OAAACwoBCA9gGAD/gICAgP6AgICAgP8ACwoBCA8OOAD/gICAgP6AgICAgP8ACwoBCA84bAL/gICAgP6AgICAgP8ACwoBCA5sAP+A
#gICA/oCAgICA/wAABQcBBA/DAiIiIiIiIAAABQkBBA88BEREREREQAAABQcBBQ92wEIQhCEIQhCABQgBBQ7YCEIQhCEIQhAADQgE
#DQw/gQ8IDEBiAX8MgGQCIDEBiHh/AAAADQoACQ86FwAQHA8Gw2GYxmGw2DwOAgAADQkBDA8YAGAAAfA5xgbAbAOAOAPAPAZgY5wf
#AAAADQkBDA8DgGAAAfA5xgbAbAOAOAPAPAZgY5wfAAAADQkBDA8OAZgAAfA5xgbAbAOAOAPAPAZgY5wfAAAADQkADA8NATAAAfA5
#xgbAbAOAOAPAPAZgY5wfAAAADQkBDA4bAAAfA5xgbAbAOAOAPAPAZgY5wfAACQoHBgaLNwxaMAAADQkDDA4AIfQ5xg7BbCOGOEPI
#PYZwY5x/DAAADQoBCQ9wDgAQOBwOBwOBwOBwPBs4+AAADQoBCQ8GDAAQOBwOBwOBwOBwPBs4+AAADQoBCQ8cGxAQOBwOBwOBwOBw
#PBs4+AAADQoBCQ42ACBwOBwOBwOBwOB4NnHwCgcBCg8DAwADAUDYYxDMGgOAwDAMAwDADAoECQyAQD+Q6BQOBwODfyAQAAAACwkE
#CQw+O5BYLDZzD4PA4PT7wAAACgkEBwxgMAPs4MC/wwc70AAACgkEBwwOcAPs4MC/wwc70AAACgkEBww42Avs4MC/wwc70AAACgkD
#Bwx0uAPs4MC/wwc70AAACgkDBwxsAAPs4MC/wwc70AAACgkBBw44UKHAD7ODAv8MHO9AEAkHDgl88z5gcMCBf/8ICHAzZ3jwCQkH
#CA08Z8KAgIDCZzwAEAg4CgkECAxgGAA8ZsOB/4DAZzwACgkECAwOGAA8ZsOB/4DAZzwACgkECAwYZgA8ZsOB/4DAZzwACgkDCAwk
#AAA8ZsOB/4DAZzwABAcEBAzjAzMzMzMABAkEBAw8DMzMzMwABAcEBQxmwMYxjGMYwAAABAgEBAzQBmZmZmYACgkECQz5J4fMIBPv
#nwaBQbmHgAAACwkDCQw6FwAbz3YLBYPB4PB4MAAACgkECAxwGAA8ZsOBgYHDZjwACgkECAwGGAA8ZsOBgYHDZjwACgkECAwYZgA8
#ZsOBgYHDZjwACgkDCAwyTAA8ZsOBgYHDZjwACgkDCAwkAAA8ZsOBgYHDZjwACQkFBwgYAAfwAAYICgkGCAsBPmbHiYmR42Z8gAAA
#CwkECAxwHADBwcHBwcFDZz0ACwkECAwGGADBwcHBwcFDZz0ACwkECAwcNgDBwcHBwcFDZz0ACwkDCAw2AADBwcHBwcFDZz0ACQcE
#CQ8GDAAYNBMZiEQ2CgcBAYWDwAAACwkECQ/AYDAbzzcPA4HA8PzbzAYDAAAACQcDCQ82AAAYNBMZiEQ2CgcBAYWDwAAADQgEDAwH
#4OcYEwD/gwAwD/gwAYEOcH4ACAgKCAH/EAgKEAH//wAABAkEAgRvBAkEAgT6BwkEBQRMt7AABwkEBQTe5SAABwkNBQXe9ykACwkN
#CQLd5MAA
#font 24 31
#AAACAAIEAAYEAAoNABcPACYPADUNAEIDAEUHAEwHAFMGAFkHAGADAGMDAGYDAGkMAHUMAIEGAIcLAJILAJ0NAKoLALULAMALAMsL
#ANYLAOEEAOUEAOkHAPAFAPUHAPwLAQcXAR4PAS0MATkNAUYNAVMLAV4KAWgNAXUMAYEEAYUJAY4MAZoKAaQOAbIMAb4PAc0LAdgS
#AeoLAfULAgAMAgwNAhkOAicUAjsNAkgNAlUMAmEHAmgMAnQHAnsGAoEDAoQDAocIAo8MApsJAqQMArAJArkJAsIMAs4LAtkEAt0J
#AuYMAvIEAvYOAwQJAw0JAxYMAyIMAy4GAzQIAzwIA0QJA00JA1YOA2QJA20NA3oIA4IJA4sEA48JA5gEA5wCA54EA6IMA64MA7oM
#A8YOA9QEA9gKA+IDA+UOA/MEA/cGA/0FBAICBAQOBBIDBBUFBBoIBCIFBCcFBCwDBC8LBDoOBEgDBEsDBE4FBFMEBFcGBF0SBG8S
#BIESBJMLBJ4SBLASBMISBNQTBOcSBPkTBQwTBR8QBS8NBTwNBUkNBVYNBWMIBWsHBXIKBXwIBYQQBZQPBaMSBbUSBccSBdkTBewS
#Bf4FBgMSBhUPBiQPBjMPBkIPBlEQBmELBmwMBngKBoIKBowKBpYKBqAKBqoLBrUOBsMLBs4MBtoMBuYMBvILBv0HBwQHBwsHBxIH
#BxkMByULBzAMBzwMB0gMB1QMB2ALB2sIB3MLB34LB4kLB5QLB58LB6oQB7oPB8kPB9gOB+YDB+kEB+0DB/ADB/MEB/cEB/sEB/8E
#BggAAAAABgoHAxH/bbbbYDfACQoHBgfPOOOOOMAAEQkHDxEMEBggMMBhj////8IMBBgYIDBAYYf/7//DDAQYCDAwQAAADwkEDRcC
#ABAAgD+D/zkZiBxA4gOQH4A/gD8BPAjgQ0I/E5/8P4AgAQAIAAAAFAkHEhE8AxmBjCDDDCCDGDDMDCIBmYB8z4BncBmMDEEGEEGE
#EMEMYGI4DwAAEAkHDxEPgD+A44GDAwYHGAdgB4AfAGcZhzcHbAecBxwfP/cfhAAABQoHAgf6qAAACAoGBRcZzGYxjOc5znOMYxjj
#HGAACAkGBRfHGOMYxznGMYznMYzmMwAACggGCQkMBjtv4cH7thgMAAAADgoKCgsMAwDAMAw///wwDAMAwAAABQkVAwd/trAACQkP
#BwL//AAABQkVAwN9gAAACAcDChcAwDAYBgGAwDAMBgGAYDAMAwGAYBgMAwDAYBgOAAAAEAkHDhEPwH+DhxwOYBuAfgH4B+AfgH4B
#+AdgGcDjhwf4D8AACQgHBhH/8MMMMMMMMMMMMMMMDggHDREfg/88PIDgAwAYAcAOAOAOAOAOAOAOAOAP/3/4DggHDRF/8/+AGAGA
#HAHAHAD4B+ADgAwAcAOgG8HP/B+AEAkHDxEA4AOABgAYAHABwAMADDg4cODjgcf////gDgAcADgAcAAADggHDRE/8f+OAGADABgA
#wAf4P+ADgA4AcAOgHcHf/B/ADwkHDREH4P+PBOAGADADgBz4//fD/A/ANgG4HOHD/g/ADgkHDBH////AfAfAYA4AwBwBgDgDAHAH
#AGAOAMAcAAAADwkHDREPwf+cHMB2A7Adwcf8P/OD+A+APgHwDcHn/h/ADwkHDREfg/48OYDsA2AbAf4ff/j5wAwAYAcAMQeP+H8A
#BQkLAw19gAAB9gAABQkLAxF9gAAB/trADgoKCgsAQHB8+PgwDwD4D4BwBAAADgoLCgj///AAAAAAD///DgoKCguAOA+AfAfAMDx8
#fDgIAAAADggHDBEfh/7w9AcAMAMAcA4BwDgDAHAAAAADAHADAAAAGQkHFxYA/gAP/4A8B4DgA4OAA44fMxh/4zHDxsMBhYwDDxgG
#HjAMPGAYWGAwmODzMP98cPxwcAAAcAAAeAgAf/gAH8AAEgcHEhEBwAB4AD4ADcADMAHMAGOAOGAMHAcDAYDg//g//wwBxwAxgA7g
#AcAAEgsHDhH/w//MB7AOwBsA7Ac/+P/zAOwB8AfAHwB8A7/+/+AAEQkHDxED8B/4eDnAJwAMADgAcADgAcADgAMABwAHAIeDh/4D
#8AAAFAsHEBH/wP/wwHjAHMAOwAbABsAHwAfAB8AGwAbADsAcwHj/8P/AEAsHDBH/7/7ADADADADAD/z/zADADADADADAD///8AAA
#DwsHCxH///8AYAwBgDAGAP/f+wBgDAGAMAYAwAAAEwkHEBED8A/8Hg84AnAAYADgAOAA4AbgBuAGYAZwBjgGHg4P/gP4EwsHDhHA
#DwA8APADwA8APAD/////ADwA8APADwA8APADwAwABwsHAhH/////wAAADAcHChF/3/AMAwDAMAwDAMAwDAMB0H45/j4AEQsHDhHA
#HwDMBjA4wcMODHAzgN4D/A84OHDA4wOMBzAOwBwADgsHCxHAGAMAYAwBgDAGAMAYAwBgDAGAMAf//+AAFwsHERHAAeAA+AD+AP8A
#f8B/YDe4M8w54xjx3HhsPDweDg8CB4ADwAGAEwsHDhHAD4A+APwD+A9wPODzg8cPDjwc8DvA7wH8A/AHwAwAFAkHEhED8AP/AeDw
#4BxwA5gAfgAfgAPgAPgAPgAdgAZwA44BweDwP/AD8AAAEQsHDRH/h/8wPYB8A+APAHgHwD4Dv/n/DABgAwAYAMAAFAkHExQD8AH/
#gHg8HAOHADjAAzgAdwAG4ADcABuABzAA5wA4cA4Pg8B/8AfwAA8IAP+AB8AAEQsHDRH/h/8wPYB8A+APAHgHwD4Dv/n/DAxgcwHY
#BsA4DwkHDREPwf+cHMAOAHABwA/AH8AfgB4AcAGgH8HP/B/ADggHDhH////wMADAAwAMADAAwAMADAAwAMADAAwAMADAAwAAEwoH
#DxHgD8AfgD8AfgD8AfgD8AfgD8AfgDsAZgDOA44OD/gP4AAAEQcHERHgA7ABnADOAOOAYcBwYDA4OAwYBwwBjgDmAHcAGwAPgAOA
#AcAAGwkHGRHAHAHwDgHYB4DMB8BnA2BxgbgwwcwYcMYcGGOMDGDGBzBnAZg7ANgNgHwHwB4DwA4A4AcAcAAAEAgHEBFwDjgMOBwc
#OA4wBmAH4APAA8ADwAfgDnAMOBwYOBxwDuAHEAcHEBHgB2AOcAw4HBgYHDAMcA5gB+ADwAOAAYABgAGAAYABgAGAEAkHDhH////w
#A4AcAGADgBwA4AcAHADgBwA4AMAHAD////wACAsGBRf/8YxjGMYxjGMYxjGMf+AACAcDChfAGAYBgDAMAwBgGAYAwDAMAYBgHAMA
#wDgGAYBwDAAACAgGBRf/xjGMYxjGMYxjGMYx/+AADgoLCgoMB4HgSDMMxhmGwPAwDAgWDAL///8ADgsGBgPgwcAADgkLCw0fj/mD
#gDAGf9//A+B8D4e/8+YAEAoGDRLABgAwAYAMAGfjf58O4D8A+AeAPgHwD8D/Dt/mfgAADgkLDA0Pg/54dgLgDADADADgBgJ4c/4P
#gAAAEAkGDRIAGADABgAwAYfM/28PYD8B8AeAPAHwHYDvDz/YfMAADwkLDQ0Pgf8cHMBsA3////gA4AMBHhx/wPwACAgGCRIPj8Yj
#AYf7/DAYDAYDAYDAYDAYDAAAEQkLDRIPmf/eHsB+AeAPAHgD4BsB3h5/8PmADQDuDn/w/gAAEAoGDBLADADADADADPzf7w/gfgPg
#PAPAPAPAPAPAPAMABwoGAxL/AbbbbbbYBwUGBxcOHDgAAcOHDhw4cOHDhw4cOHjfvgAADwoGDRLABgAwAYAMAGA7A5g4w4Y4M4G+
#D/B5wwcYHMB2A8AABwoGAhL/////8AAAGQoLFQ3Ph+b/f7w/D8DwfgcB8BgPAMB4BgPAMB4BgPAMB4BgPAMBgAAAEAoLDA3Pzf7w
#/gfgPgPAPAPAPAPAPAPAMAAADwkLDQ0Pgf8eHMB+A+APAHgD4DsB3hx/wPgAEAoLDRLPxv8+HcB+AfAPAHwD4B+B/h2/zPxgAwAY
#AMAGAAAAEAkLDRIPmf7eHsB+A+APAHgD4DsB3h5/sPmADABgAwAYAMAACgoLBw3Pv+cOHDBgwYMGDAAADAkLCg0/H/4LAOA+B/gf
#AMA8H/4/AAAACggICRAYDAYf7/DAYDAYDAYDAYDEfh8AEAoLDA3APAPAPAPAPAPAPAPgfgdw9/sfMAAADQcLDQ3gGwDYDOBjBxww
#Y4MYDMBsA+APAHAAFggLFQ3gMBsDgNgeDuDwYw2DGGYwZzGDMcwZhsB4NgPA8B4HAGA4AAAADQgLDQ1wOYOOODmA2APAHADwDYDm
#Djjg7gOADQcLDhJwDMAzAY4GGDhwwMcDmAZgGwB8APADgA4AMBHA/gHwAAAADAkLCw3/3/gHAcBwDAOA4DgOAYB///4ACAkGBxcO
#POHDhw4cOHDnjwcOHDhw4cODw4AABwsGAhf///////wACAgGBxfx8ODBgwYMGDBg8eMGDBgwYMOfPAAADgkMDAQ8N+ZH7DwABggA
#AAAABgoLAxDfAbbbbb8ADgkIDBMCACACAPw/5ydiLiDCDCDCDiBiJyc/4PwCACACAAAAEAkHDhED+D/x4McAGADgA4AOAP/j/4OA
#DgA4AOADgD////wAEQkIDw/ABc+d//HDwwGMAZgDMAZgDMAYwGHDx//c+fABgAAAEQcHERHgA7ABjAGHAcGAwGDAOOAMYANgAfAP
#/4A4ABwB//AHAAOAAcAABwsGAhf//8AD//wADAkHChQfn/YPgOAYB+H+w/A8D4N/h+AYBwDwb/j4DgwGBwLPmAAAEwkHERED8AYO
#BAGEPGR/EjHPMAMYAYwAxgBzACnDNH8RHxBAGBgwA+AACgkGBwh9jBv8cPG9DAkNCgkczmMxnMYZwzDmHMAADgoNCgb///AMAwDA
#MAAAAAgAAAAAEwkHERED8AYOBAGEAGR+EjGPGGMMMYYYw/hxiCjGNGGRABBAGBgwA+AADgsFCAL//wAACgkGCAg8ZsOBgcNmPAAA
#DgoJCg8MAwDAMP//8MAwDAMAAAAAP//8CgkGCAp8/scDAgQYMGD/CgkGCAr/BgwYHgMDg/98Dg0GBwMec4AAEAoLDBHAPAPAPAPA
#PAPAPAPgPgfw///PPADADADAAAAAEAgGDRUf+f/fhvw/4b8N+GfDHhgwwYYMMGGDDBhgwwYYMMGGDDBhgAAABgoQAwPfAAAADgwX
#BgUw4IP4CgoGBwrwIECBAgQIEfwACgkGCAc858OBw8N+DAkNCgnOGMMw5hjOYzmMzgAAGQoHFhHwAYPADAEAIAQBgBAMAEBgAQGA
#BAwcEGBj+YMADBgAYMQBghAMH/BgAQGABAwAEAAAGQoHFhHwAYPADAEAIAQBgBAMAEBgAQGABAx8EGP7+ZhgDAGAYAYBgDAMAYBg
#DAGA4AwD/AAAGQkHFxH/AMH+AwAYBABgGAGAYAPBgADDAAGMHIMwMf5gwfGDAAYMQAwQgDB/wMACAYAEBgAIDgoLDBEMAOAMAAAA
#AMAMAcA4BwDgDADADATg9/w/gAAAEgcDEhUPAADgAA4AAAABwAB4AD4ADcADMAHMAGOAOGAMHAcDAYDg//g//wwBxwAxgA7gAcAA
#EgcDEhUAOAAYABwAAAABwAB4AD4ADcADMAHMAGOAOGAMHAcDAYDg//g//wwBxwAxgA7gAcAAEgcDEhUBwADcAGOAIAABwAB4AD4A
#DcADMAHMAGOAOGAMHAcDAYDg//g//wwBxwAxgA7gAcAAEgcBEhYDGAHmAE8AAAAAAABwAB4AD4ADcADMAHMAGOAOGAMHAcDAYDg/
#/g//wwBxwAxgA7gAcAAAEgcCEhUHMAHMAAAAAAABwAB4AD4ADcADMAHMAGOAOGAMHAcDAYDg//g//wwBxwAxgA7gAcAAEgcBEhcB
#wADIACIADIABwAAAABwAB4AD4ADcADMAHMAGOAOGAMHAcDAYDg//g//wwBxwAxgA7gAcGQcHGBEAP/4Af/4A7AAAzAABzAABjAAD
#jAADD/wGD/wODAAMDAAf/AAf/AA4DABwDABgD//gD/8AEQkHDxYD8B/4eDnAJwAMADgAcADgAcADgAMABwAHAIeDh/4D8AEABwAD
#AAYAeAAAEAsDDBV4AcAOAAD/7/7ADADADADAD/z/zADADADADADAD///8AAAEAsDDBUDwHAOAAD/7/7ADADADADAD/z/zADADADA
#DADAD///8AAAEAsDDBUOAbBxwAD/7/7ADADADADAD/z/zADADADADADAD///8AAAEAsCDBUzgxgAAAD/7/7ADADADADAD/z/zADA
#DADADADAD///8AAABwcDBxXwcDgAwYMGDBgwYMGDBgwYMGDABwoDBhUczgBhhhhhhhhhhhhhhhhgBwcDCRUcGzjgAMBgMBgMBgMB
#gMBgMBgMBgMBgMAABwgCBxXnzAABgwYMGDBgwYMGDBgwYMGAFAgHExEf+AP/wGA8DAHBgBwwAYYAP/4H/8DjABxgA4wAYYAcMAcG
#A8D/8B/4AAAAEwsBDhYMYHkBPAAAAAMAPgD4A/AP4D3A84PODxw8OPBzwO8DvAfwD8AfADAAFAkDEhUHAABgAA4AAAAD8AP/AeDw
#4BxwA5gAfgAfgAPgAPgAPgAdgAZwA44BweDwP/AD8AAAFAkDEhUAOAAYABwAAAAD8AP/AeDw4BxwA5gAfgAfgAPgAPgAPgAdgAZw
#A44BweDwP/AD8AAAFAkDEhUB4AD8AHGAAAAD8AP/AeDw4BxwA5gAfgAfgAPgAPgAPgAdgAZwA44BweDwP/AD8AAAFAkBEhYDiAH2
#AGcAAAAAAAD8AP/AeDw4BxwA5gAfgAfgAPgAPgAPgAdgAZwA44BweDwP/AD8AAAAFAkCEhUDMADOAAAAAAAD8AP/AeDw4BxwA5gA
#fgAfgAPgAPgAPgAdgAZwA44BweDwP/AD8AAADgsLCAmBw2Y8GDxmw4EAFAkFEhUAAYAAYD8wP/geDw4DxwG5gMfgMfgYPgwPgwPh
#gdjAZyA4+BweDwf/Ab8AwABgAAAAEwoDDxUeAA4ADgAADgD8AfgD8AfgD8AfgD8AfgD8AfgDsAZgDOA44OD/gP4AEwoDDxUA8AOA
#DgAADgD8AfgD8AfgD8AfgD8AfgD8AfgDsAZgDOA44OD/gP4AEwoDDxUDgA2AccAADgD8AfgD8AfgD8AfgD8AfgD8AfgDsAZgDOA4
#4OD/gP4AEwoCDxUMYBzAAAAADgD8AfgD8AfgD8AfgD8AfgD8AfgDsAZgDOA44OD/gP4AEAcDEBUAcADAA4AAAOAHYA5wDDgcGBgc
#MAxwDmAH4APAA4ABgAGAAYABgAGAAYAAEQsHDRHABgA/4f/MD2AfAPgDwB4B8A+A7/5/wwAYAMAAEAoGDRIPgf4cOMDuA2A7AZgc
#w8YfsB2AfAHgDwB4D8f2PgAADgkGCxI4AYAcAAAAPx/zBwBgDP+//gfA+B8Pf+fMDgkGCxIBwGA4AAAAPx/zBwBgDP+//gfA+B8P
#f+fMDgkGCxIPA/DDAAAAPx/zBwBgDP+//gfA+B8Pf+fMDgkFCxIcR9iOAAAAPx/zBwBgDP+//gfA+B8Pf+fMDgkGCxEZgzAAAAH4
#/5g4AwBn/f/wPgfA+Hv/PmAADgkFCxMPASBCBIDwAAfj/mDgDAGf9//A+B8D4e/8+YAAGAkLFg0fh8H/f8YPh4AcBgBgHP//9///
#+BgA4HADgcBOH8Of5/w/B+AADgkLDBIPg/54dgLgDADADADgBgJ4c/4PgGAHABABgfAADwkGDRI4AHABwAAAAAfA/44OYDYBv///
#/ABwAYCPDj/gfgAADwkGDRIB4BwBgAAAAAfA/44OYDYBv////ABwAYCPDj/gfgAADwkGDRIHAGwOOAAAAAfA/44OYDYBv////ABw
#AYCPDj/gfgAADwkGDREZwMYAAAAA+B/xwcwGwDf///+ADgAwEeHH/A/ABwYGBhLg4cAAYYYYYYYYYYYYYAAABwoGBhI9zAADDDDD
#DDDDDDDDAAAABwcGBxI42xgABgwYMGDBgwYMGDBgBwgGBhLtsAAAwwwwwwwwwwwwwAAADwkGDRJ/E//QeA/j4xgcAGPzP9uH+A+A
#fAPgH4DOHj/g/AAAEAoFDBIcQeQzgAAADPzf7w/gfgPgPAPAPAPAPAPAPAMADwkGDRI8AHAAwAAAAAfA/48OYD8B8AeAPAHwHYDv
#Dj/gfAAADwkGDRIA4BwBwAAAAAfA/48OYD8B8AeAPAHwHYDvDj/gfAAADwkGDRIHAGwOOAAAAAfA/48OYD8B8AeAPAHwHYDvDj/g
#fAAADwkFDRIMYPIE8AAAAAfA/48OYD8B8AeAPAHwHYDvDj/gfAAADwkGDREYwOYAAAAA+B/x4cwH4D4A8AeAPgOwHeHH/A+ADgoJ
#Cg0MAwDAAAAAD///AAAAwDAMAAAADwkKDRAAGH2P+PDmD/DfBHhjwh8h2w7w4/4fwIAIAAAAEAoGDBI4AMAHAAAADAPAPAPAPAPA
#PAPAPgfgdw9/sfMAEAoGDBIBwDAOAAAADAPAPAPAPAPAPAPAPgfgdw9/sfMAEAoGDBIPAfgwwAAADAPAPAPAPAPAPAPAPgfgdw9/
#sfMAEAoGDBEZgZwAAADAPAPAPAPAPAPAPAPgfgdw9/sfMAAADQcGDhcA8AcAMAAAAAHAMwDMBjgYYOHDAxwOYBmAbAHwA8AOADgA
#wEcD+AfAAAAAEAoGDRfABgAwAYAMAGfjf58O4D8A+AeAPgHwD8D/Dt/mfjABgAwAYAMAAAAADQcGDhYM4DGAAAAAcAzAMwGOBhg4
#cMDHA5gGYBsAfADwA4AOADARwP4B8AAAEwkHEREA/AH/geDhwCHAAMAD/+BwADgAf/wGAAOAAcAAcAweDgf+APwADAgPDAL///8A
#GAgPGAL///////8ABQkGAwdtr9gABQkGAwd/trAACgkGCAdjYmZG5+dmCgkGCAdm5+diZkbECgkVCAdm5+diZkbEEQkVDgNjD452
#MMAA
