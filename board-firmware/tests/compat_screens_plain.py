# board: ESP32S3DEVKIT
# makerblocks_screens for boards without LVGL (openblocks/packages/makerblocks-boards/compat/plain): an attached
# SSD1306-style panel drawn with its framebuf. What a few blocks change goes out together, only the pages they touch.
import sys

import framebuf
import machine

sys.path.insert(0, __file__.rsplit("/", 1)[0] + "/../../openblocks/packages/makerblocks-boards/compat/plain")
import makerblocks_screens


class Panel(framebuf.FrameBuffer):
    """micropython-lib ssd1306's interface, recording what goes to the bus."""

    def __init__(self, width=128, height=64):
        self.width = width
        self.height = height
        self.buffer = bytearray(width * height // 8)
        super().__init__(self.buffer, width, height, framebuf.MONO_VLSB)
        self.cmds = []
        self.data = []

    def write_cmd(self, cmd):
        self.cmds.append(cmd)

    def write_data(self, buf):
        self.data.append(bytes(buf))

    def contrast(self, value):
        print("contrast", value)

    def invert(self, on):
        print("inverted", on)

    def lit(self):
        return sum(self.pixel(x, y) for y in range(self.height) for x in range(self.width))


def tick():
    """The timer that is set runs out."""
    timer = machine.Timer.instances[-1]
    armed = timer.callback is not None
    timer.fire()
    sent, panel.data, panel.cmds = (panel.cmds[4::6], [len(d) for d in panel.data]), [], []
    print("sent" if armed else "nothing to send", *sent)


panel = Panel()
s = makerblocks_screens.Screen(panel)
print("made", s.width, s.height, "sent", panel.data, "timers", len(machine.Timer.instances))

s.rect(10, 4, 20, 8)
s.text("Hi", 0.0, 16)
print("lit at once", panel.lit(), "not sent yet", panel.data, "timers", len(machine.Timer.instances))
tick()
tick()

s.clear()
s.line(0, 0, 127, 63, 0x808080)
tick()
print("diagonal", panel.lit(), panel.pixel(0, 0), panel.pixel(127, 63))

s.rect(0, 60, 200, 40)
print("clipped", panel.pixel(127, 63))
tick()
s.rect(0, 0, 0, 5)
s.text("off", 0, 70)
s.rect(0, 0, 8, 8, 0x000040)
print("a dark blue is dark", panel.pixel(0, 0))
s.refresh()
print("at once", panel.cmds, [len(d) for d in panel.data])
panel.cmds, panel.data = [], []
tick()

s.brightness(50), s.brightness(300), s.invert(True), s.invert(False)

panel = Panel(72, 40)
s = makerblocks_screens.Screen(panel)
s.clear(0xFFFFFF)
s.refresh()
print("narrow", panel.cmds[:6], len(panel.data), panel.lit())
