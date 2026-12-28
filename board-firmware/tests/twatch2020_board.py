# board: LILYGOTWATCH2020V3
# The LilyGO T-Watch 2020 V3 (the original ESP32): the power chip with the crown and the battery, the screen, the touch panel and its gestures, the speaker, the
# vibration motor, and the motion sensor and the clock chip on the watch's own I2C bus.
import json
import struct
import sys
import time
import vfs_fake as vfs
sys.modules["vfs"] = vfs
import gc9a01
import lvgl as lv
import machine

# the chips as they are at power-on: the AXP202 with a battery on USB power, a clock that never had a time
axp = {0x00: 0x35, 0x01: 0x70, 0x03: 0x41, 0x12: 0x5F, 0x28: 0x00, 0x30: 0x63, 0x32: 0x46, 0x33: 0xC9, 0x36: 0x5C, 0x78: 0xE1, 0x79: 0x05,
       0x82: 0x03}
regs = {0x35: axp, 0x19: {0: 0x13}, 0x51: {2: 0x80}}
machine.I2C.presets[0] = {"regs": regs}
machine.I2C.presets[1] = {"regs": {0x38: {0xA3: 0x64}}}
machine.Pin.set_level(35, 1)  # the watch holds the power chip's line high
import power

power.start()
bus = power.bus()
chip = bus.regs[0x35]
print("bus", bus.sda, bus.scl)
print("supplies %02x at %02x" % (chip[0x12], chip[0x28]))
print("charger", hex(chip[0x33]), "USB", hex(chip[0x30]), "light", hex(chip[0x32]), "measures", hex(chip[0x82]))
print("crown", hex(chip[0x44]), hex(chip[0x36]))

import makerblocks_board as sb
import makerblocks as sp
import makerblocks_clock as clock
import makerblocks_motion as motion

info = sb.info_dict("LilyGO T-Watch 2020 V3 (version 275f29f5c6) with ESP32 (MakerBlocks ESP ABI 1)", "1.30.0")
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

# touch: a tap, two quick ones, a swipe and a long press
t = sp._touch
touch = t.i2c.regs[0x38]
print("touch", t.i2c.sda, t.i2c.scl, "reset", machine.Pin.levels[14], hex(touch[0x86]), hex(touch[0xA4]))
t.irq(print)
print("no pull-up asked of the pins without one", [c for c in machine.Pin.created if c[0] >= 34 and c[2] != -1])


def finger(now, x=None, y=0):
    touch.update({2: 0} if x is None else {2: 1, 3: 0x80 | x >> 8, 4: x & 255, 5: y >> 8, 6: y & 255})
    p, x, y, g = t.read(now)
    return p, x, y, t_name(g)


import ft6336

t_name = ft6336.gesture_name
print("tap", finger(1000, 100, 50), finger(1080), finger(1200), finger(1400))
print("double", finger(3000, 100, 50), finger(3080), finger(3200, 101, 50), finger(3280))
print("swipes", [(finger(at, 120, 120), finger(at + 100, x, y), finger(at + 150))[2][3]
                 for at, x, y in ((5000, 20, 110), (6000, 220, 110), (7000, 110, 10), (8000, 110, 230))])
print("long", finger(9000, 5, 5), finger(9900, 7, 5), finger(10500, 7, 5), finger(10600), finger(10800))
print("outside", finger(12000, 4000, 239)[:3], "slow and short", (finger(12700, 230, 239), finger(12800))[1])
t.i2c.script[(0x38, 2)] = OSError(19)
print("no answer", sp.touch_get())

for what in (lambda: sp.set_pin(17, 1), lambda: sp.read_analog(1), lambda: sp.pin_touched(1), lambda: sp.i2c(1),
             lambda: sp.enable_pwm(1, 3)):
    try:
        what()
        print("no error")
    except (RuntimeError, ValueError) as e:
        print(type(e).__name__ + ":", e)

# the speaker: a tone, louder and quieter, a WAV file, mute
sp.play_tone(440, 10)
i2s = machine.I2S.instances[-1]
print("sound", sp.sound_output_name(), i2s.sck.id, i2s.ws.id, i2s.sd.id, i2s.rate)


def loudest(b):
    return max(abs(v) for v in struct.unpack("<%dh" % (len(b) // 2), b))


out = sp.makerblocks_engines.sound_output()
for v in (100, 50, 0):
    sp.set_volume(v)
    print("volume", v, loudest(bytes(out._samples(1000))))
pcm = struct.pack("<4h", 1000, -1000, 2000, -32768)
with open("test-twatch.wav", "wb") as f:
    f.write(b"RIFF" + struct.pack("<I", 36 + len(pcm)) + b"WAVEfmt " + struct.pack("<IHHIIHH", 16, 1, 1, 8000, 16000, 2, 16)
            + b"data" + struct.pack("<I", len(pcm)) + pcm)
got = []
write = out.write
out.write = lambda b: got.append(bytes(b)) or write(b)
for v in (100, 50):
    sp.set_volume(v)
    got.clear()
    print("wav", sp.play_wav("test-twatch.wav"), struct.unpack("<4h", got[0]), machine.I2S.instances[-1].rate)
import os

os.remove("test-twatch.wav")
sp.audio_off()
sp.set_speaker_mute(True)
print("muted", hex(chip[0x12]), end=" ")
sp.set_speaker_mute(False)
print(hex(chip[0x12]))

# vibration: on or off
import haptic

sp.vibrate(300, 50)
tick = machine.Timer.instances[-1]
print("vibrates", haptic._pin.id, haptic._pin.value(), "drive", haptic._pin.drive, tick.period, end=" ")
tick.fire()
print("stopped", haptic._pin.value(), end=" ")
sp.vibrate(300, 0)
print("strength 0", haptic._pin.value())

# battery
import battery

print("battery", battery.voltage_mv(), sp.battery_percent(), sp.is_charging())
print("curve", [power.percent_from_mv(mv) for mv in (4300, 4200, 4150, 3900, 3850, 3400, 3300, 0)])
chip[1] = 0x00
print("without one", battery.voltage_mv(), sp.battery_percent(), sp.is_charging())

# the crown: the chip notes its ups and downs and pulls the line low until they are read
now = [100000]
time.ticks_ms = lambda: now[0]
b = sp._btn()
INT = power.INT_PIN
DOWN, UP = 0x20, 0x40
events = []


def crown(bits, ms):
    if bits:
        chip[0x4C] = bits
        machine.Pin.set_level(INT, 0)
    for i in range(ms // 10):
        now[0] += 10
        events.extend(b.poll(now[0]))
        if chip[0x4C] == bits:  # read and written back: cleared
            machine.Pin.set_level(INT, 1)


def told():
    r = events[:]
    events.clear()
    return r, [sp.get_button(n) for n in (1, 2, 3)]


crown(DOWN, 100)
crown(UP, 600)
print("click", told())
crown(DOWN | UP, 700)
print("a click the program was too busy to see", told())
crown(DOWN, 80)
crown(UP, 120)
crown(DOWN, 80)
crown(UP, 600)
print("double", told())
crown(DOWN, 1000)
crown(UP, 600)
print("long", told())

# motion: LilyGO's setting for the sensor, and the clock
bus.regs[0x19].update({0x12: 0, 0x13: 0, 0x14: 0, 0x15: 0, 0x16: 0, 0x17: 0xE0})
print("flat on the table", [motion.acceleration(a) for a in ("x", "y", "z", "strength")], motion.tilted("faceup"))
print("never set", clock.is_set(), clock.text())
clock.set(2027, 1, 31, 9, 5, 30)
print("chip", [hex(bus.regs[0x51][r]) for r in range(2, 9)], clock.is_set(), clock.text("seconds"), clock.text("date"))

# sleep: only the ESP32 (and the clock) stays on; off for good without a time
power.deepsleep(5000)
print(machine.log[-1], hex(chip[0x12]))
power.deepsleep(0)
print(machine.log[-1], "off", hex(chip[0x32]))

# a board without the chip
bus.regs[0x35][3] = 0
try:
    power.start()
except RuntimeError as e:
    print("RuntimeError:", e)
