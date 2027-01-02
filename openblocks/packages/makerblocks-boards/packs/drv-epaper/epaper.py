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
# What can be drawn is in makerblocks_picture (Picture). The panels are lines of data at the end of this file (`#panel`):
# comments take no memory on the board, and only the panel in use is read, so this file goes to the board as it is, not
# compiled. The command sequences and the wave tables (`32...`, `20...` to `24...`) in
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
import binascii
import framebuf
import gc
import time

import machine
from makerblocks_picture import Picture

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


class EPaper(Picture):
    """One panel. Its picture starts white; nothing is shown before show()."""

    PAPER = WHITE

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
        color = BLACK if color is None else int(color)
        if self.colours == 7:
            return ((self.fb, color if 0 <= color <= 6 else BLACK),)
        if self.colours == 3:
            extra = color in (RED, YELLOW, ORANGE)
            return ((self.fb, 1 if extra or color == WHITE else 0), (self._fbs[1], 1 if extra else 0))
        return ((self.fb, 1 if color == WHITE else 0),)

    def image(self, bitmap, w, h, x=0, y=0, color=BLACK):
        """Draws a picture of one bit per pixel (rows from the left, padded to whole bytes): its 1s in the colour."""
        w, h, stride = int(w), int(h), (int(w) + 7) // 8 * 8
        for row in range(h):
            for col in range(w):
                at = row * stride + col
                if bitmap[at >> 3] & (0x80 >> (at & 7)):
                    self.pixel(int(x) + col, int(y) + row, color)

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
