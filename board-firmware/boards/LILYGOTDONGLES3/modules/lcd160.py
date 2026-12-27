# lcd160.py - LVGL 9 display on the T-Dongle S3's 160x80 ST7735 through the gc9a01 C module, plus the backlight.
#
# The same glue as the LCD BOX's lcd128.py: create the display, hand it two partial draw buffers in internal DMA RAM,
# flush through the panel driver with the byte swap done in C. The panel's own commands, its place in the controller's
# memory (the glass shows 80 of its 132 columns, from 26) and its orientation are those of LilyGO's example (esp_lcd_st7735.c,
# lcd.ino). The backlight on GPIO38 is active LOW: 0 % duty means full brightness, so the duty is inverted here.
#
# A T-Dongle without a screen runs this too: nothing comes back from the panel, so nobody can tell, and nothing fails.
import lvgl as lv
import machine
import gc9a01

WIDTH = 160
HEIGHT = 80
BACKLIGHT_PIN = 38
BACKLIGHT_FREQ = 1000

MADCTL = 0xA8  # landscape, the USB plug on the left: rows and columns exchanged (0x20), mirrored (0x80), BGR (0x08)
# command, number of data bytes, data
INIT = (
    b"\xb1\x03\x05\x3a\x3a"  # frame rate: normal, idle, partial mode
    b"\xb2\x03\x05\x3a\x3a"
    b"\xb3\x06\x05\x3a\x3a\x05\x3a\x3a"
    b"\xb4\x01\x03"  # inversion control
    b"\xc0\x03\x62\x02\x04"  # power control 1 to 5
    b"\xc1\x01\xc0"
    b"\xc2\x02\x0d\x00"
    b"\xc3\x02\x8d\x6a"
    b"\xc4\x02\x8d\xee"
    b"\xc5\x01\x0e"  # VCOM
    b"\x3a\x01\x05"  # 16 bits per pixel
    b"\xe0\x10\x10\x0e\x02\x03\x0e\x07\x02\x07\x0a\x12\x27\x37\x00\x0d\x0e\x10"  # gamma
    b"\xe1\x10\x10\x0e\x03\x03\x0f\x06\x02\x08\x0a\x13\x26\x36\x00\x0d\x0e\x10"
    b"\x13\x00"  # normal display mode
)

_instance = None


class LCD160:
    def __init__(self, panel=None, buf_rows=20, double=True, freq=40_000_000, brightness=100, event_loop=True,
                 backlight=None):
        if backlight is None:
            backlight = machine.PWM(machine.Pin(BACKLIGHT_PIN), freq=BACKLIGHT_FREQ, duty_u16=65535)  # dark for now
        self._bl = backlight
        self.brightness = 0
        if panel is None:
            panel = gc9a01.Display(sclk=5, mosi=3, cs=4, dc=2, rst=1, freq=freq, width=WIDTH, height=HEIGHT,
                                   x_gap=1, y_gap=26, madctl=MADCTL, invert=True, init=INIT)
        self.panel = panel
        self.panel.init()
        self.width = WIDTH
        self.height = HEIGHT

        if not lv.is_initialized():
            lv.init()
        self.event_loop = None
        if event_loop:
            import lv_utils

            if not lv_utils.event_loop.is_running():
                self.event_loop = lv_utils.event_loop()

        self.buf_size = WIDTH * buf_rows * 2
        self.buf1 = self.panel.alloc_buffer(self.buf_size)
        self.buf2 = self.panel.alloc_buffer(self.buf_size) if double else None
        # the panel's memory holds noise after power-on: black before the backlight shows it
        for y in range(0, HEIGHT, buf_rows):
            self.panel.flush(0, y, WIDTH - 1, min(y + buf_rows, HEIGHT) - 1, self.buf1)
        self.set_brightness(brightness)

        self.disp = lv.display_create(WIDTH, HEIGHT)
        self.disp.set_color_format(lv.COLOR_FORMAT.RGB565)
        self.disp.set_buffers(self.buf1, self.buf2, self.buf_size, lv.DISPLAY_RENDER_MODE.PARTIAL)
        self.disp.set_flush_cb(self._flush_cb)
        self.flushes = 0

    def _flush_cb(self, disp, area, color_p):
        # flush_ready() must run whatever happens in here (see st77xx.py on the C3).
        try:
            w = area.x2 - area.x1 + 1
            h = area.y2 - area.y1 + 1
            data = color_p.__dereference__(w * h * 2)
            self.panel.flush(area.x1, area.y1, area.x2, area.y2, data, swap=True)
            self.flushes += 1
        finally:
            disp.flush_ready()

    def set_brightness(self, percent):
        """Backlight 0..100 through the PWM duty (inverted: the transistor pulls the LED low)."""
        percent = max(0, min(100, int(percent)))
        self._bl.duty_u16(65535 - percent * 65535 // 100)
        self.brightness = percent
        return percent


def get(**kw):
    """The board's single display instance (created on first use)."""
    global _instance
    if _instance is None:
        _instance = LCD160(**kw)
    return _instance
