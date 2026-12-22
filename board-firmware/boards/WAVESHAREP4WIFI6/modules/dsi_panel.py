# dsi_panel.py - LVGL 9 display and touch on the ESP32-P4's DSI connector: Waveshare's 7-DSI-TOUCH-A (720x1280) and
# 10.1-DSI-TOUCH-A (800x1280), over the makerblocks_dsi C module.
#
# The panel has a small controller at I2C 0x45 for its power (register 0x95) and backlight (0x96), and its touch chip
# on the same bus, the board's I2C (SCL 8, SDA 7). The touch chip knows the panel's size, which tells the two apart.
import time

import lvgl as lv
import makerblocks_dsi

import gt9271

POWER_ADDR = 0x45
REG_POWER = 0x95
REG_BACKLIGHT = 0x96

# touch controller's width -> panel
PANELS = {720: makerblocks_dsi.PANEL_7, 800: makerblocks_dsi.PANEL_10_1}
NAMES = {makerblocks_dsi.PANEL_7: "7-DSI-TOUCH-A", makerblocks_dsi.PANEL_10_1: "10.1-DSI-TOUCH-A"}


def power_on(i2c):
    """Switches the panel on with its backlight dark (Waveshare's sequence)."""
    for reg, value in ((REG_POWER, 0x11), (REG_POWER, 0x17), (REG_BACKLIGHT, 0x00)):
        i2c.writeto_mem(POWER_ADDR, reg, bytes((value,)))
    time.sleep_ms(100)


def find_touch(i2c, timeout_ms=1500):
    """The panel's touch controller, once it has started after power_on()."""
    end = time.ticks_add(time.ticks_ms(), timeout_ms)
    while True:
        try:
            touch = gt9271.GT9271(i2c)
            if touch.info()[0] in PANELS:
                return touch
        except OSError:
            pass
        if time.ticks_diff(end, time.ticks_ms()) <= 0:
            raise RuntimeError("no 7-DSI-TOUCH-A or 10.1-DSI-TOUCH-A panel on the DISPLAY connector")
        time.sleep_ms(50)


class DSIPanel:
    def __init__(self, i2c, buf_rows=64, brightness=80, event_loop=True):
        self.i2c = i2c
        try:
            power_on(i2c)
        except OSError:
            raise RuntimeError("no display on the DISPLAY connector")
        self.touch = find_touch(i2c)
        panel = PANELS[self.touch.info()[0]]
        self.name = NAMES[panel]
        self.panel = makerblocks_dsi.Display(panel)
        self.panel.init()
        self.width, self.height = self.panel.size()
        self.max_touches = self.touch.info()[2]

        if not lv.is_initialized():
            lv.init()
        self.event_loop = None
        if event_loop:
            import lv_utils

            if not lv_utils.event_loop.is_running():
                self.event_loop = lv_utils.event_loop()
        size = self.width * buf_rows * 2
        self.buf1 = self.panel.alloc_buffer(size)
        self.buf2 = self.panel.alloc_buffer(size)
        self.disp = lv.display_create(self.width, self.height)
        self.disp.set_color_format(lv.COLOR_FORMAT.RGB565)
        self.disp.set_buffers(self.buf1, self.buf2, size, lv.DISPLAY_RENDER_MODE.PARTIAL)
        self.disp.set_flush_cb(self._flush_cb)
        self.indev = lv.indev_create()
        self.indev.set_type(lv.INDEV_TYPE.POINTER)
        self.indev.set_read_cb(self._touch_read_cb)
        self.indev.set_display(self.disp)
        self.set_brightness(brightness)

    def _flush_cb(self, disp, area, color_p):
        # flush_ready() must run whatever happens in here, or LVGL waits for this flush for ever
        try:
            size = (area.x2 - area.x1 + 1) * (area.y2 - area.y1 + 1) * 2
            self.panel.flush(area.x1, area.y1, area.x2, area.y2, color_p.__dereference__(size))
        finally:
            disp.flush_ready()

    def touches(self):
        """Every finger on the screen, [[id, x, y, size], ...]."""
        try:
            return self.touch.read()
        except OSError:
            return []

    def _touch_read_cb(self, indev, data):
        points = self.touches()
        if points:
            data.point.x = min(points[0][1], self.width - 1)
            data.point.y = min(points[0][2], self.height - 1)
            data.state = lv.INDEV_STATE.PRESSED
        else:
            data.state = lv.INDEV_STATE.RELEASED

    def set_brightness(self, percent):
        percent = max(0, min(100, int(percent)))
        self.i2c.writeto_mem(POWER_ADDR, REG_BACKLIGHT, bytes((percent * 255 // 100,)))
        return percent
