# board: SPOTPEARC3
# makerblocks_screens and the board setting "primary-display" (docs/design-driver-import.md): with "attached" the first
# attached screen a program sets up becomes the primary screen, with "board" (the default) the board's own stays it,
# and the switch blocks (use) override either while the program runs. A generated program makes its attached screens
# (setups) before init_display() (code): the board's display must still be the board's, whatever the order.
import sys
import lvgl as lv
import makerblocks_settings


class Panel:
    """micropython-lib ssd1306's interface, recording what goes to the bus."""

    def __init__(self, width=128, height=64):
        self.width = width
        self.height = height
        self.buffer = bytearray(width * height // 8)
        self.cmds = []
        self.data = []

    def write_cmd(self, cmd):
        self.cmds.append(cmd)

    def write_data(self, buf):
        self.data.append(bytes(buf))


def fresh():
    """A new program: the board modules imported again, no LVGL display yet (as after a hard reset)."""
    for name in ("makerblocks", "makerblocks_screens"):
        if name in sys.modules:
            del sys.modules[name]
    lv._default_display = None
    import makerblocks
    import makerblocks_screens

    return makerblocks, makerblocks_screens


def on(canvas):
    """The display a canvas's screen belongs to."""
    return canvas.obj.parent.disp


def board_display():
    return [d for d in lv.displays if (d.w, d.h) == (128, 128)][-1]


print("-- attached, the screen made before init_display()")
makerblocks_settings.set("primary-display", "attached")
makerblocks, screens = fresh()
s = screens.Screen(Panel())
print("waits for the board", s.disp is None, lv.display_get_default() is None)
makerblocks.init_display()
board = board_display()
print("board canvas on the board's display", on(screens._board[1]) is board)
print("primary", lv.display_get_default() is s.disp, makerblocks._canvas is s.canvas, on(s.canvas) is s.disp)
second = screens.Screen(Panel())
print("a second one stays additional", lv.display_get_default() is s.disp, makerblocks._canvas is s.canvas)
screens.use(None)
print("use(None) gives the board back", lv.display_get_default() is board, on(makerblocks._canvas) is board)

print("-- attached, a switch block before the screen is set up")
makerblocks, screens = fresh()
s = screens.Screen(Panel())
screens.use(None)
print("the board stays primary", s.disp is not None, lv.display_get_default() is board_display(),
      makerblocks._canvas is not s.canvas)

print("-- attached, a screen method before init_display()")
makerblocks, screens = fresh()
s = screens.Screen(Panel())
s.clear()
print("the board came up", makerblocks._canvas is s.canvas, on(screens._board[1]) is board_display())

print("-- board (the default), the screen made before init_display()")
makerblocks_settings.reset("primary-display")
makerblocks, screens = fresh()
s = screens.Screen(Panel())
makerblocks.init_display()
board = board_display()
print("board primary", lv.display_get_default() is board, on(makerblocks._canvas) is board, on(s.canvas) is s.disp)
screens.use(s)
print("use(s) still works", lv.display_get_default() is s.disp, makerblocks._canvas is s.canvas)

print("-- board, the screen made after init_display()")
makerblocks, screens = fresh()
makerblocks.init_display()
board = board_display()
s = screens.Screen(Panel())
print("board primary", lv.display_get_default() is board, on(makerblocks._canvas) is board, on(s.canvas) is s.disp)
