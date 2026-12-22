# makerblocks_dsi stand-in: the DSI connector's display (cmodules/makerblocks_dsi).
PANEL_7 = 0
PANEL_10_1 = 1


class Display:
    SIZES = {PANEL_7: (720, 1280), PANEL_10_1: (800, 1280)}
    instances = []

    def __init__(self, panel):
        self.panel = panel
        self.running = False
        self.flushes = []
        Display.instances.append(self)

    def init(self):
        self.running = True

    def size(self):
        return self.SIZES[self.panel]

    def alloc_buffer(self, size):
        return bytearray(size)

    def flush(self, x1, y1, x2, y2, buf):
        self.flushes.append((x1, y1, x2, y2))
