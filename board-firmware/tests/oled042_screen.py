# board: ESP32C3OLED042
# The 0.42" OLED: the set-up stream, the glass at column 28, the 1-bit flush, the settings, the image grid, the micro:bit's
# LED matrix in one colour, and update mode's text in pages.
import lvgl as lv
import machine
import makerblocks as sp
import makerblocks_microbit as mb
import makerblocks_settings
import makerblocks_update as up
import oled
from lvgl import _ColorP


def cmds(i2c, start=0):
    return [e[2][1:] for e in i2c.log[start:] if e[0] == "wt" and e[2][0] == 0x00]


def datas(i2c, start=0):
    return [e[2][1:] for e in i2c.log[start:] if e[0] == "wt" and e[2][0] == 0x40]


def flush(disp, x1, y1, x2, y2, value):
    cp = _ColorP((x2 - x1 + 1) * (y2 - y1 + 1) * 2)
    for i in range(0, len(cp.buf), 2):
        cp.buf[i] = value & 0xFF
        cp.buf[i + 1] = value >> 8
    disp.flush_cb(disp, lv.area_t(x1, y1, x2, y2), cp)


sp.init_display()
sp.init_display()
bus = sp._screen_i2c()
o = oled.get()
print("controllers", len(machine.I2C.instances), "address", hex(oled.ADDR), "screen", sp.SCREEN_WIDTH, sp.SCREEN_HEIGHT, o.disp.w, o.disp.h)
c = cmds(bus)
print("set-up", " ".join(x.hex() for x in c[:15]))
print("first page", c[15].hex(), "last page", c[19].hex(), "then on", c[20].hex(), "blank", [len(x) for x in datas(bus)[:5]])

makerblocks_settings.set("oled-flip", "on")
other = machine.I2C(1)
oled.Panel(other).init()
print("upside down", [x.hex() for x in cmds(other) if x[0] in (0xA0, 0xA1, 0xC0, 0xC8)], "columns", cmds(other)[15].hex())
makerblocks_settings.reset("oled-flip")

n = len(bus.log)
flush(o.disp, 60, 30, 71, 39, 0xFFFF)
print("corner", [x.hex() for x in cmds(bus, n)], [(len(x), x[0]) for x in datas(bus, n)], "ready", o.disp.ready)
print("brightness", sp.set_brightness(50), cmds(bus)[-1].hex(), sp.set_brightness(-5), cmds(bus)[-1].hex())

# ---- pictures: a square in the middle, as large as whole pixels allow ----------------------------------------------------
s = sp._surface()


def extent(n, border, size=(72, 40)):
    s.fill(0)
    sp.draw_grid([[1] * n] * n, border, 0xFFFFFF, *size)
    on = [(x, y) for y in range(40) for x in range(72) if s.fb.pixel(x, y)]
    xs, ys = [p[0] for p in on], [p[1] for p in on]
    return min(xs), max(xs), min(ys), max(ys), len(on)


print("5x5", extent(5, 2), "16x16", extent(16, 1), "in a corner", extent(5, 1, (21, 21)))

# ---- the micro:bit's LEDs: lit or not -----------------------------------------------------------------------------------
print("matrix", mb.geometry(72, 40, False, "full"), "levels", [hex(mb._level_color(v)) for v in (0, 1, 128, 255)])


# ---- update mode: 72 pixels take about ten letters ------------------------------------------------------------------------
def measure(line, size):
    return len(line) * 7


for text in (["Update mode", "Code K7M2QP"], ["Editor connected", "makerblocks-a1b2", "192.168.200.132", "No code"]):
    for turn in range(3):
        p = up.page(text, 72, 40, measure, turn)
        print(turn, p, "fits", all(measure(x, 12) <= 72 for x in p), [(x, y, size) for _, x, y, size in up.place(p, 72, 40, False, measure)])
