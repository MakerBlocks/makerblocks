# board: LILYGOTDONGLES3
# The T-Dongle S3's screen (lcd160.LCD160 on the fake panel driver: size, gaps, the ST7735's own commands, backlight), the
# show-image grid in the middle of it, and the APA102 LED's frames.
import lvgl as lv
import machine
import gc9a01
import lcd160
import led
import makerblocks as sp

sp.init_display()
d = lcd160.get()
panel = gc9a01.instances[-1]
print("panels", len(gc9a01.instances), "pins", panel.pins, "size", panel.size(), "gaps", panel.x_gap, panel.y_gap)
print("log", panel.log[:5], "buffers", panel.buffers)
bl = machine.PWM.instances[-1]
print("backlight pin", bl.pin, "duty at 100 %", bl.duty_u16())
sp.set_brightness(0)
print("at 0 %", bl.duty_u16())
sp.set_brightness(50)
print("at 50 %", bl.duty_u16(), "too much", sp.set_brightness(250))

# the set-up commands: command, length, data, to the end without a byte left over
t, i, cmds = panel.init_table, 0, []
while i < len(t):
    cmds.append((t[i], t[i + 1]))
    i += 2 + t[i + 1]
print("set-up", [(hex(c), n) for c, n in cmds], "whole", i == len(t))

print("screen", sp.SCREEN_WIDTH, sp.SCREEN_HEIGHT, "display", lv.display_get_default().w, lv.display_get_default().h)
d.disp.simulate_flush(0, 60, 159, 79)
print("flush", panel.log[-1], "ready", d.disp.ready)

# a 5x5 picture as the blocks draw it on the C3 (128x128): a square as high as the screen, in the middle
c = sp._surface()
c.fill(0)
sp.draw_grid(sp.parse_matrix("11111:11111:11111:11111:11111"), 5, 0xff0000, 128, 128)
red = c._c565(0xff0000)
xs = [x for x in range(160) if any(c.fb.pixel(x, y) == red for y in range(80))]
ys = [y for y in range(80) if any(c.fb.pixel(x, y) == red for x in range(160))]
print("grid", xs[0], xs[-1], ys[0], ys[-1], "left and right margins", xs[0], 159 - xs[-1])

# the LED: 12 bytes, data read at each rising clock
frames = []
bits = []
_value = machine.Pin.value


def value(self, v=None):
    if self.id == 39 and v == 1:
        bits.append(machine.Pin.levels[40])
    return _value(self, v)


machine.Pin.value = value


def frame():
    out = [int("".join(str(b) for b in bits[i:i + 8]), 2) for i in range(0, len(bits), 8)]
    del bits[:]
    return out


sp.set_led_color(0x102030)
print("LED 0x102030", frame(), led.value())
sp.set_led(0)
print("off", frame()[4:8], led.value())
sp.set_led(1)
print("on again in its colour", frame()[4:8], led.value())
sp.set_led_color(0)
print("black is off", frame()[4:8], led.value())
