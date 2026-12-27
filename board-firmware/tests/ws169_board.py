# board: WAVESHARES3LCD169
# The Waveshare ESP32-S3-Touch-LCD-1.69: screen, touch panel, pins and engines, the two buttons, the buzzer, the battery, the
# power hold, and the motion sensor and the clock chip on the board's own I2C bus.
import json
import sys
import time
import vfs_fake as vfs
sys.modules["vfs"] = vfs
import esp32
import gc9a01
import lvgl as lv
import machine

# the chips: 1 g along the sensor's x, a clock that never had a time
regs = {0x15: {0xA7: 0xB5}, 0x51: {4: 0x80}, 0x6B: {0: 5, 0x35: 0, 0x36: 0x20}}
machine.I2C.presets[0] = {"regs": regs}
import makerblocks_board as sb
import makerblocks as sp
import makerblocks_clock as clock
import makerblocks_motion as motion

info = sb.info_dict("Waveshare ESP32-S3-Touch-LCD-1.69 (version 275f29f5c6) with ESP32S3 (MakerBlocks ESP ABI 1)", "1.30.0")
print(info["board"], info["version"], info["api"], info["features"])
api = json.loads(sb.api())
print("api", api["board"], "not listed", [n for n in dir(sp) if n[0] != "_" and type(getattr(sp, n)).__name__ == "function"
                                          and n not in api["modules"]["makerblocks"]["functions"]])

sp.init_display()
panel = gc9a01.instances[-1]
bl = machine.PWM.instances[-1]
print("panel", panel.pins, panel.size(), "gaps", panel.x_gap, panel.y_gap, "log", panel.log[0], panel.log[1], panel.log[-1])
print("backlight", bl.pin, bl.duty_u16(), sp.set_brightness(50), bl.duty_u16())
sp.board_setup()
print('board_setup', sp._surface().fb.pixel(120, 140) == sp._surface()._c565(0x0000ff))
c = sp._surface()
c.fill(0)
for size in ((128, 128), (240, 280)):
    c.fill(0)
    sp.draw_grid([[1] * 5 for _ in range(5)], 5, 0xff0000, *size)
    red = c._c565(0xff0000)
    ys = [y for y in range(280) if any(c.fb.pixel(x, y) == red for x in range(0, 240, 3))]
    print("grid", size, "rows", ys[0], ys[-1])

bus = sp.i2c(1)
print("i2c #1 is the board's", bus is sp._board_i2c(), bus.sda, bus.scl, "touch never sleeps", bus.regs[0x15][0xFE])
bus.regs[0x15].update({1: 5, 2: 1, 3: 0x80, 4: 100, 5: 1, 6: 4})
print("touch", sp.touch_get())
bus.script[(0x15, 1)] = OSError(19)
print("no answer", sp.touch_get())

for what in (lambda: sp.set_pin(11, 1), lambda: sp.set_pin(1, 1), lambda: sp.read_analog(17), lambda: sp.pin_touched(17),
             lambda: sp.enable_pwm(1, "SCL")):
    try:
        what()
    except RuntimeError as e:
        print("RuntimeError:", e)
sp.set_pin(17, 1)
print("pin 17", machine.Pin.levels[17], "analog", sp.read_analog(2))
other = sp.enable_i2c(2, "IO17", "IO18")
print("i2c #2", type(other).__name__, other.sda, "uart", sp.uart(1).tx)

sp.play_tone(440, 1)
print("sound", sp.sound_output_name(), machine.PWM.instances[-1].pin)

import battery

machine.ADC.uv = 1300000
print("battery", battery.voltage_mv(), sp.battery_percent())

# the buttons
print("buttons", [sp.get_button(n) for n in (1, 2, 3, 4)])
boot, pwr = sp._btn()
t = 1000
seen = []
sp.set_button_callback(4, lambda: seen.append("PWR"))
for pin, b in ((0, boot), (40, pwr)):
    for level, ms in ((0, 50), (1, 400)):
        machine.Pin.set_level(pin, level)
        for i in range(ms // 10):
            t += 10
            b.poll(t)
print("clicks", [sp.get_button(n) for n in (1, 2, 3, 4)], "again", [sp.get_button(n) for n in (1, 4)], seen)

# power: held at the start; PWR for 3 s, dark, let go, and still there a second later on USB power
import power

now = [0]
time.ticks_ms = lambda: now[0]
power.start()
tick = machine.Timer.instances[-1]
states = []


def run(ms):
    for i in range(ms // 100):
        now[0] += 100
        tick.fire()
    states.append((machine.Pin.levels[41], bl.duty_u16() > 0))


run(200)
machine.Pin.set_level(40, 0)
run(2900)
run(300)
machine.Pin.set_level(40, 1)
run(100)
run(1300)
print("hold and light: start, 2.9 s, 3.2 s, let go, 1.3 s later", states)
esp32.gpio_deep_sleep_hold = lambda on: print("pins held in deep sleep", on)
power.deepsleep(5000)
print(machine.log[-1], "hold", power._hold.hold, machine.Pin.levels[41])
power.deepsleep(0)
print(machine.log[-1], "hold", machine.Pin.levels[41])

# motion: the sensor's x at +1 g is the top edge up, so the board stands upright
print("upright", [motion.acceleration(a) for a in ("x", "y", "z", "strength")], motion.tilted("back"), motion.tilted("forward"),
      motion.tilted("any"), motion.shaken())
bus.regs[0x6B].update({0x36: 0, 0x3A: 0xE0})
print("on its back", motion.read(), motion.tilted("faceup"), motion.tilted("any"))
bus.regs[0x6B].update({0x3A: 0x80})
print("shaken", motion.shaken())
print("sensor set up", bus.writes(0x6B))

# clock
print("never set", clock.is_set(), clock.now(), clock.text(), clock.text("date"))
clock.set(2027, 1, 31, 9, 5, 30)
print("chip", [hex(bus.regs[0x51][r]) for r in range(4, 11)], "system", machine.RTC.now)
print(clock.is_set(), clock.text(), clock.text("seconds"), clock.text("date"), clock.text("weekday"),
      [clock.get(w) for w in ("year", "month", "day", "weekday", "hour", "minute", "second")])
for bad in ((2027, 2, 29, 0, 0), (2028, 2, 29, 0, 0), (2027, 1, 1, 24, 0)):
    try:
        print(clock.set(*bad))
    except ValueError as e:
        print("ValueError:", e)
