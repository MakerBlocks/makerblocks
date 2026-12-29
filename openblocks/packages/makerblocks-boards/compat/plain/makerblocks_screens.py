# SPDX-License-Identifier: MIT
# Attached displays on a board without LVGL (MakerBlocks compatibility layer, docs/design-driver-import.md): the
# same Screen as ../makerblocks_screens.py, drawn with the driver's own framebuf methods.
#
# The panel is a driver object in the SSD1306 family that is a framebuf.FrameBuffer over `buffer` (MONO_VLSB):
# micropython-lib's ssd1306 as it is. A colour lights a pixel when any of its red, green and blue is at least half
# on. Text has framebuf's one 8 x 8 font, so size and font do nothing here.
#
# Drawing changes the frame at once and the panel a moment later: the pages (rows of 8 pixels) that a few blocks in a
# row changed go out over the bus together, so clearing and drawing again does not flicker. There are no drawing
# blocks for a board's own screen to redirect, so there is no use().
import machine

SEND_AFTER_MS = 20


def _lit(color):
    return 1 if color & 0x808080 else 0


class Screen:
    def __init__(self, panel, width=None, height=None):
        self.panel = panel
        self.width = width or panel.width
        self.height = height or panel.height
        self._dirty = 0  # a bit for each page that the panel does not show yet
        self._timer = None

    def _changed(self, y1, y2):
        """Rows y1..y2 of the frame are new: send their pages soon."""
        first, last = max(0, y1) >> 3, min(self.height - 1, y2) >> 3
        for page in range(first, last + 1):
            self._dirty |= 1 << page
        if self._dirty and self._timer is None:
            self._timer = machine.Timer(-1)
            self._timer.init(mode=machine.Timer.ONE_SHOT, period=SEND_AFTER_MS, callback=self._due)

    def _due(self, timer):
        self._timer = None
        timer.deinit()
        self.refresh()

    def refresh(self):
        """Send what changed now."""
        dirty, self._dirty = self._dirty, 0
        frame = memoryview(self.panel.buffer)
        offset = (128 - self.width) // 2 if self.width < 128 else 0  # narrow panels use centred columns
        for page in range((self.height + 7) >> 3):
            if dirty >> page & 1:
                for cmd in (0x21, offset, offset + self.width - 1, 0x22, page, page):  # column range, page range
                    self.panel.write_cmd(cmd)
                self.panel.write_data(frame[page * self.width : (page + 1) * self.width])

    def clear(self, color=0):
        self.panel.fill(_lit(color))
        self._changed(0, self.height - 1)

    def text(self, text, x, y, color=0xFFFFFF, size=8, font=None):
        x, y = int(x), int(y)
        self.panel.text(str(text), x, y, _lit(color))
        self._changed(y, y + 7)

    def line(self, x1, y1, x2, y2, color=0xFFFFFF, width=1):
        x1, y1, x2, y2 = int(x1), int(y1), int(x2), int(y2)
        self.panel.line(x1, y1, x2, y2, _lit(color))
        self._changed(min(y1, y2), max(y1, y2))

    def rect(self, x, y, width, height, color=0xFFFFFF):
        x, y, width, height = int(x), int(y), int(width), int(height)
        if width > 0 and height > 0:
            self.panel.fill_rect(x, y, width, height, _lit(color))
            self._changed(y, y + height - 1)

    def brightness(self, percent):
        percent = max(0, min(100, int(percent)))
        self.panel.contrast(percent * 255 // 100)

    def invert(self, on):
        self.panel.invert(1 if on else 0)
