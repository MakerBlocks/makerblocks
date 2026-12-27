# makerblocks_st7789.py - LVGL 9 display on an ST7789 colour screen through the gc9a01 C module, its backlight and its touch
# panel, for the boards that have one; the board's own module gives the pins and sizes.
#
# The same glue as the LCD BOX's lcd128.py: create the display, hand it two partial draw buffers in internal DMA RAM, flush
# through the panel driver with the byte swap done in C.
import lvgl as lv
import machine
import gc9a01


class ST7789:
    def __init__(self, width, height, pins, backlight_pin, y_gap=0, madctl=0x00, init=b"\xb0\x02\x00\xf0", buf_rows=24,
                 freq=40_000_000, brightness=100, event_loop=True, panel=None, backlight=None):
        """pins: (sclk, mosi, cs, dc, rst), rst -1 when the board has no such wire. y_gap: the row of the controller's memory
        (240 x 320) the glass starts at. init: the panel's own commands, each with its number of data bytes and the data;
        without any it runs on the controller's own values."""
        if backlight is None:
            backlight = machine.PWM(machine.Pin(backlight_pin), freq=1000, duty_u16=0)  # dark for now
        self._bl = backlight
        self.brightness = 0
        if panel is None:
            sclk, mosi, cs, dc, rst = pins
            panel = gc9a01.Display(sclk=sclk, mosi=mosi, cs=cs, dc=dc, rst=rst, freq=freq, width=width, height=height,
                                   y_gap=y_gap, madctl=madctl, invert=True, init=init)
        self.panel = panel
        self.panel.init()
        self.width = width
        self.height = height

        if not lv.is_initialized():
            lv.init()
        self.event_loop = None
        if event_loop:
            import lv_utils

            if not lv_utils.event_loop.is_running():
                self.event_loop = lv_utils.event_loop()

        self.buf_size = width * buf_rows * 2
        self.buf1 = self.panel.alloc_buffer(self.buf_size)
        self.buf2 = self.panel.alloc_buffer(self.buf_size)
        # the panel's memory holds noise after power-on: black before the backlight shows it
        for y in range(0, height, buf_rows):
            self.panel.flush(0, y, width - 1, min(y + buf_rows, height) - 1, self.buf1)
        self.set_brightness(brightness)

        self.disp = lv.display_create(width, height)
        self.disp.set_color_format(lv.COLOR_FORMAT.RGB565)
        self.disp.set_buffers(self.buf1, self.buf2, self.buf_size, lv.DISPLAY_RENDER_MODE.PARTIAL)
        self.disp.set_flush_cb(self._flush_cb)
        self.indev = None
        self.touch = None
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
        """Backlight 0..100 through the PWM duty."""
        percent = max(0, min(100, int(percent)))
        self._bl.duty_u16(percent * 65535 // 100)
        self.brightness = percent
        return percent

    def sleep(self):
        """The screen off and its controller asleep; wake() brings the picture back."""
        self._bl.duty_u16(0)
        self.panel.sleep()

    def wake(self):
        self.panel.wake()
        self.set_brightness(self.brightness)

    def attach_touch(self, touch):
        """Register a touch panel (anything with read() -> (pressed, x, y, gesture)) as LVGL's pointer."""
        self.touch = touch
        self.indev = lv.indev_create()
        self.indev.set_type(lv.INDEV_TYPE.POINTER)
        self.indev.set_read_cb(self._touch_read_cb)
        self.indev.set_display(self.disp)
        return self.indev

    def _touch_read_cb(self, indev, data):
        try:
            pressed, x, y, _ = self.touch.read()
        except OSError:
            pressed, x, y = False, 0, 0
        if pressed:
            data.point.x = min(x, self.width - 1)
            data.point.y = min(y, self.height - 1)
            data.state = lv.INDEV_STATE.PRESSED
        else:
            data.state = lv.INDEV_STATE.RELEASED
