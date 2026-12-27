# board: WAVESHAREP4WIFI6
# The P4 board's own parts of makerblocks.py against the fake machine: the header's pins, the console left out, the
# analog pins, the board's I2C bus, and the touch functions over a stand-in screen.
import machine
import makerblocks as mb
import makerblocks_board

print(makerblocks_board.BOARD, len(mb.PIN_MAP), "pins", sorted(mb.PIN_MAP))
print("not on this board", [n for n in ("set_led", "radio_on", "radio_send") if hasattr(mb, n)])
for n in (37, 38, 13, 24, 25, 54):
    try:
        mb.set_pin(n, 1)
    except RuntimeError as e:
        print("pin", n, "refused")
mb.set_pin(48, 1)
print("IO48", machine.Pin.levels[48])
machine.ADC.values[20] = 65535
print("analog 20", mb.read_analog(20))
try:
    mb.read_analog(5)
except RuntimeError as e:
    print("RuntimeError:", e)
print("I2C 1", [mb.pin_gpio(p) for p in ("IO7", "IO8")], "button", mb.BUTTON_GPIO)


class Screen:
    max_touches = 10

    def touches(self):
        return [[0, 10, 20, 5], [3, 700, 1200, 9]]


mb._display = Screen()
t = mb.touches()
print("touches", mb.touch_count(), "of", mb.touch_max(), "second finger x", t[1][1], "y", t[1][2])
