# board: LILYGOTWATCHS3
# The LilyGO T-Watch S3: the power chip with the crown and the battery, the screen, the touch panel and its gestures, the speaker, the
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

# the chips as they are at power-on: the AXP2101 with a battery on USB power, a clock that never had a time
axp = {0x00: 0x28, 0x01: 0x34, 0x03: 0x4A, 0x16: 1, 0x22: 0x0C, 0x30: 0x03, 0x34: 0x0F, 0x35: 0xA0, 0x64: 0xFB, 0x80: 0xFF, 0x90: 0xFF,
       0x91: 0x01, 0x92: 0xE0, 0x99: 0x40, 0xA4: 77}
regs = {0x34: axp, 0x19: {0: 0x13}, 0x51: {2: 0x80}, 0x5A: {0x1A: 0xB6, 0x1D: 0x80}}
machine.I2C.presets[0] = {"regs": regs}
machine.I2C.presets[1] = {"regs": {0x38: {0xA3: 0x64}}}
import power

power.start()
bus = power.bus()
chip = bus.regs[0x34]
print("bus", bus.sda, bus.scl)
print("supplies %02x %02x, DC %02x, speaker %02x, clock %02x" % tuple(chip[r] for r in (0x90, 0x91, 0x80, 0x99, 0x92)))
print("charger", [(hex(r), hex(chip[r])) for r in (0x50, 0x30, 0x61, 0x62, 0x63, 0x64, 0x6A, 0x18)])
print("crown", hex(chip[0x41]), hex(chip[0x27]), hex(chip[0x22]), "USB", hex(chip[0x15]), hex(chip[0x16]))

import makerblocks_board as sb
import makerblocks as sp
import makerblocks_clock as clock
import makerblocks_motion as motion

info = sb.info_dict("LilyGO T-Watch S3 (version 275f29f5c6) with ESP32S3 (MakerBlocks ESP ABI 1)", "1.30.0")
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
print("touch", t.i2c.sda, t.i2c.scl, hex(touch[0x86]), hex(touch[0xA4]))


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
print("muted", hex(chip[0x90]), end=" ")
sp.set_speaker_mute(False)
print(hex(chip[0x90]))

# vibration
drv = bus.regs[0x5A]
sp.vibrate(300, 50)
tick = machine.Timer.instances[-1]
print("vibrates", hex(drv[1]), drv[2], tick.period, hex(drv[0x1A]), hex(drv[0x1D]), end=" ")
tick.fire()
print("stopped", hex(drv[1]), drv[2])

# battery
import battery

print("battery", battery.voltage_mv(), sp.battery_percent(), sp.is_charging())
chip[0] = 0x20
print("without one", battery.voltage_mv(), sp.battery_percent())

# the crown: the chip notes its ups and downs and pulls the line low until they are read
now = [100000]
time.ticks_ms = lambda: now[0]
b = sp._btn()
INT = power.INT_PIN
events = []


def crown(bits, ms):
    if bits:
        chip[0x49] = bits
        machine.Pin.set_level(INT, 0)
    for i in range(ms // 10):
        now[0] += 10
        events.extend(b.poll(now[0]))
        if chip[0x49] == bits:  # read and written back: cleared
            machine.Pin.set_level(INT, 1)


def told():
    r = events[:]
    events.clear()
    return r, [sp.get_button(n) for n in (1, 2, 3)]


crown(2, 100)
crown(1, 600)
print("click", told())
crown(3, 700)
print("a click the program was too busy to see", told())
crown(2, 80)
crown(1, 120)
crown(2, 80)
crown(1, 600)
print("double", told())
crown(2, 1000)
crown(1, 600)
print("long", told())

# motion: LilyGO's setting for the sensor, and the clock
bus.regs[0x19].update({0x12: 0, 0x13: 0, 0x14: 0, 0x15: 0, 0x16: 0, 0x17: 0xE0})
print("flat on the table", [motion.acceleration(a) for a in ("x", "y", "z", "strength")], motion.tilted("faceup"))
print("never set", clock.is_set(), clock.text())
clock.set(2027, 1, 31, 9, 5, 30)
print("chip", [hex(bus.regs[0x51][r]) for r in range(2, 9)], clock.is_set(), clock.text("seconds"), clock.text("date"))

# sleep: only the clock stays on; off for good without a time
power.deepsleep(5000)
print(machine.log[-1], hex(chip[0x90]))
power.deepsleep(0)
print(machine.log[-1], "off", chip.get(0x10))

# a board without the chip
regs[0x34] = {3: 0}
bus.regs[0x34][3] = 0
try:
    power.start()
except RuntimeError as e:
    print("RuntimeError:", e)
