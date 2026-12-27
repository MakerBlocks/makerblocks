# oled.py - the 0.42 inch one-colour OLED of the ESP32-C3 board: an SSD1306-type controller that shows 72x40 of its 128x64
# picture, on machine.I2C, and the LVGL 9 display on top of it. Written from the display's data
# sheet (N042-7240TSWEG01-H16) and the board's schematic.
#
# As on the AI Dog (boards/SPOTPEARS3AIDOG/modules/oled.py): LVGL renders RGB565 like on the other boards into a full-frame
# draw buffer; the flush callback turns the flushed area into 1 bit per pixel (_threshold, viper: native code; a pixel is lit
# when any of its red, green or blue is at least half on), keeps it in the controller's page layout (8 rows per byte, LSB on
# top) and sends only the pages and columns that changed.
#
# The board setting "oled-flip" (the editor's Board settings) turns the picture upside down.
import micropython
import lvgl as lv

FLIP_SETTING = "oled-flip"  # "on" turns the picture by 180 degrees
ADDR = 0x3C
WIDTH = 72
HEIGHT = 40
PAGES = HEIGHT // 8
COLUMN = 28  # the glass shows the controller's columns 28 to 99, also when the picture is turned

# The data sheet's start-up, in page addressing mode: display off, clock, 40 rows, offset, start line, charge pump on, page
# addressing, COM pins, internal current reference, pre-charge, VCOMH, show the memory, not inverted.
INIT = (b"\xae", b"\xd5\xf0", bytes((0xA8, HEIGHT - 1)), b"\xd3\x00", b"\x40", b"\x8d\x14", b"\x20\x02", b"\xda\x12",
        b"\xad\x30", b"\xd9\x22", b"\xdb\x20", b"\xa4", b"\xa6")


@micropython.viper
def _threshold(src, w: int, h: int, x0: int, y0: int, frame, fw: int, fh: int):
    """w x h native RGB565 pixels (src) at (x0, y0) -> the MONO_VLSB frame (fw x fh), clipped to it."""
    s = ptr16(src)
    f = ptr8(frame)
    for y in range(h):
        yy = y0 + y
        if yy < 0 or yy >= fh:
            continue
        bit = 1 << (yy & 7)
        row = (yy >> 3) * fw
        for x in range(w):
            xx = x0 + x
            if xx < 0 or xx >= fw:
                continue
            if s[y * w + x] & 0x8410:
                f[row + xx] = f[row + xx] | bit
            else:
                f[row + xx] = f[row + xx] & (0xFF ^ bit)


class Panel:
    """The controller over I2C: set-up, contrast, power and page writes."""

    def __init__(self, i2c, addr=ADDR, flip=None):
        if flip is None:
            import makerblocks_settings

            flip = makerblocks_settings.get(FLIP_SETTING) == "on"
        self.i2c = i2c
        self.addr = addr
        self.turned = bool(flip)
        self._data = bytearray(WIDTH + 1)
        self._data[0] = 0x40  # control byte: data

    def command(self, data):
        """Send one command with its parameters (bytes)."""
        self.i2c.writeto(self.addr, b"\x00" + bytes(data))

    def init(self):
        for cmd in INIT:
            self.command(cmd)
        # Segment remap and COM scan: A1 + C8 or, turned by 180 degrees, A0 + C0
        self.command(b"\xa0" if self.turned else b"\xa1")
        self.command(b"\xc0" if self.turned else b"\xc8")
        self.clear()
        self.command(b"\xaf")  # display on

    def contrast(self, value):
        self.command(bytes((0x81, max(0, min(255, int(value))))))

    def power(self, on):
        self.command(b"\xaf" if on else b"\xae")

    def write_page(self, page, x0, data):
        """Write bytes of one page (8 rows) from column x0."""
        col = x0 + COLUMN
        self.command(bytes((0xB0 | page, col & 0x0F, 0x10 | (col >> 4))))
        n = len(data)
        self._data[1:1 + n] = data
        self.i2c.writeto(self.addr, memoryview(self._data)[:1 + n])

    def clear(self):
        blank = bytes(WIDTH)
        for page in range(PAGES):
            self.write_page(page, 0, blank)


class OLED:
    """LVGL 9 display on the panel, with the same functions as the other boards' displays: `disp`, `set_brightness()`,
    `sleep()`, `wake()`, `flushes`."""

    def __init__(self, i2c=None, panel=None, brightness=100, event_loop=True):
        self.panel = panel = panel or Panel(i2c)
        self.panel.init()
        self.width = WIDTH
        self.height = HEIGHT
        self.frame = bytearray(WIDTH * PAGES)  # the 1-bit picture, in the controllers' page layout
        self.brightness = 0
        self.set_brightness(brightness)

        if not lv.is_initialized():
            lv.init()
        self.event_loop = None
        if event_loop:
            import lv_utils

            if not lv_utils.event_loop.is_running():
                self.event_loop = lv_utils.event_loop()

        # One full-frame RGB565 draw buffer (5.6 KB): LVGL renders only what changed, usually in one flush.
        self.buf_size = WIDTH * HEIGHT * 2
        self.buf1 = lv.draw_buf_create(WIDTH, HEIGHT, lv.COLOR_FORMAT.RGB565, 0)
        self.disp = lv.display_create(WIDTH, HEIGHT)
        self.disp.set_color_format(lv.COLOR_FORMAT.RGB565)
        self.disp.set_draw_buffers(self.buf1, None)
        self.disp.set_render_mode(lv.DISPLAY_RENDER_MODE.PARTIAL)
        self.disp.set_flush_cb(self._flush_cb)
        self.flushes = 0

    def _flush_cb(self, disp, area, color_p):
        # flush_ready() must run whatever happens in here (see st77xx.py on the C3 and lcd128.py on the BOX).
        try:
            x1 = max(0, area.x1)
            y1 = max(0, area.y1)
            x2 = min(WIDTH - 1, area.x2)
            y2 = min(HEIGHT - 1, area.y2)
            w = area.x2 - area.x1 + 1
            h = area.y2 - area.y1 + 1
            data = color_p.__dereference__(w * h * 2)
            _threshold(data, w, h, area.x1, area.y1, self.frame, WIDTH, HEIGHT)
            self.write_area(x1, y1, x2, y2)
            self.flushes += 1
        finally:
            disp.flush_ready()

    def write_area(self, x1, y1, x2, y2):
        """Send the pages rows y1..y2 touch, columns x1..x2, from the 1-bit frame to the panel."""
        if x2 < x1 or y2 < y1:
            return
        mv = memoryview(self.frame)
        for page in range(y1 >> 3, (y2 >> 3) + 1):
            row = page * WIDTH
            self.panel.write_page(page, x1, mv[row + x1:row + x2 + 1])

    def refresh(self):
        """Send the whole 1-bit frame again (after a panel reset)."""
        self.write_area(0, 0, WIDTH - 1, HEIGHT - 1)

    # ---- controls ------------------------------------------------------------------------------
    def set_brightness(self, percent):
        """Brightness 0..100 as the controller's contrast (0 % is dim, not off: an OLED has no backlight)."""
        percent = max(0, min(100, int(percent)))
        self.panel.contrast(percent * 255 // 100)
        self.brightness = percent
        return percent

    def sleep(self):
        self.panel.power(False)

    def wake(self):
        self.panel.power(True)


_instance = None


def get(**kw):
    """The board's single display instance (created on first use)."""
    global _instance
    if _instance is None:
        _instance = OLED(**kw)
    return _instance
