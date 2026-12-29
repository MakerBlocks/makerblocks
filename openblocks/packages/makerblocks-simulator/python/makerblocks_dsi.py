# The simulator's `makerblocks_dsi`, the firmware's C driver for a screen on the DISPLAY connector: what it is given goes to the
# pretend screen (src/dsi-screen.ts).
import _sim
import lvgl as lv
import uctypes

PANEL_7 = 0
PANEL_10_1 = 1

_SIZES = {PANEL_7: (720, 1280), PANEL_10_1: (800, 1280)}


class Display:
    def __init__(self, panel):
        self._size = _SIZES[panel]

    def init(self):
        _sim.ask("dsi.start")

    def size(self):
        return self._size

    def alloc_buffer(self, size):
        return bytearray(size)

    def flush(self, x1, y1, x2, y2, buf):
        # LVGL sends a picture in strips: the screen shows it with the last one
        display = lv.display_get_default()
        is_last = display is None or display.flush_is_last()
        _sim.ask("dsi.draw", x1, y1, x2, y2, uctypes.addressof(buf), bool(is_last))
