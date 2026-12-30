# board: SPOTPEARS3AIDOG
# The dog's makerblocks.py: the display through LVGL and the OLED, the show-image grid on a 64-pixel-high screen, the
# battery on IO2 (x2), the NS4168 on I2S (no MCLK, mono, the volume as the samples' amplitude), no pads.
import struct

import machine
import lvgl as lv
import makerblocks as sp
import makerblocks_engines

print(sp.BOARD, sp.API_VERSION, sp.SCREEN_WIDTH, sp.SCREEN_HEIGHT, "require 1.10", sp.require_api("1.10"))
sp.init_display()
d = sp._display
print("display", d.width, d.height, "i2c(1) is the OLED's bus", sp.i2c(1) is d.panel.i2c)
print("canvas", sp._canvas.width, sp._canvas.height, len(sp._canvas.buf))

# the show-image block's 16x16 heart at the legacy 128x128: a 64x64 square centred, 4-pixel cells, no border
print("grid area", sp._grid_area(128, 128), sp.grid_geometry(16, 2, 128, 128), sp._grid_area(32, 32))
grid = [[1] * 16 for _ in range(16)]
sp.draw_grid(grid, 2, 0xFFFFFF, 128, 128)
fb = sp._canvas.fb
print("grid pixels", fb.pixel(32, 0) != 0, fb.pixel(31, 0) != 0, fb.pixel(95, 63) != 0, fb.pixel(96, 0) != 0)

print("brightness", sp.set_brightness(40))

machine.ADC.values = {2: 39718}  # 2.0 V at the pin -> 4.0 V battery
print("battery", sp.battery_voltage(), sp.battery_percent(), sp.is_charging(), machine.ADC.instances[-1].pin)

for f in (lambda: sp.set_pin(1, 1), lambda: sp.read_analog(1), lambda: sp.pin_touched(1)):
    try:
        f()
    except RuntimeError as e:
        print("RuntimeError", e)

print("sound output", makerblocks_engines.sound_output_name())
sp.set_volume(50)
sp.play_tone(1000, 100)
i2s = machine.I2S.instances[-1]
print("i2s", i2s.id, i2s.sck, i2s.ws, i2s.sd, "mck", i2s.mck, "mono", i2s.format == machine.I2S.MONO, i2s.rate)
peak = max(abs(v) for v in struct.unpack("<160h", b"".join(i2s.written)[:320]))
print("tone at 50 %: peak", peak, "frames written >= 100 ms", sum(len(b) for b in i2s.written) // 2 >= 1600)
sp.set_speaker_mute(1)
i2s.written.clear()
sp.play_tone(1000, 100)
print("muted: loudest", max(b"".join(i2s.written)))
sp.set_speaker_mute(0)
sp.tone_start(440)
t = machine.Timer.instances[-1]
print("tone_start feed timer", t.period, "primed", len(machine.I2S.instances[-1].written) >= 1)
sp.tone_stop()
print("tone_stop released", not machine.I2S.instances[-1].alive)
sp.audio_off()
print("functions", all(hasattr(sp, n) for n in ("set_leg", "move_leg", "leg_angle", "dog_pose", "dog_walk",
                                                 "dog_wave", "relax_legs", "set_leg_trim", "set_tail", "wag_tail",
                                                 "sound_play")),
      "none of", [n for n in ("touch_get", "codec_volume") if hasattr(sp, n)])

# the lamp (four LEDs on IO8) and the status LED (IO48)
import neopixel

sp.set_lamp(0xFF8000)
sp.set_lamp(0x0000FF, 2)
strip = neopixel.NeoPixel.instances[-1]
print("lamp", strip.pin, strip.writes[-1])
sp.set_led(1)
print("status LED", neopixel.NeoPixel.instances[-1].pin, neopixel.NeoPixel.instances[-1].buf)
try:
    sp.set_lamp(0, 5)
except ValueError as e:
    print("ValueError", e)

# the fan: nothing is driven until the board setting says which board it is
import makerblocks_settings

n = len(machine.PWM.instances)
try:
    sp.set_fan(50)
except RuntimeError as e:
    print("RuntimeError", e, "| pins driven", len(machine.PWM.instances) - n)
makerblocks_settings.set("dog-fan", "pcb12")
print("fan", sp.set_fan(50), machine.PWM.instances[-1].pin, machine.PWM.instances[-1].freq(), sp.set_fan(300))
makerblocks_settings.set("dog-fan", "pcb11")
import fan

print("fan of PCB 1.0 and 1.1 on", fan.pin())

# the microphone: 32-bit left slots on I2S1 while the speaker's I2S0 runs, 16-bit samples out, clipped
import mic

machine.I2S.rx_pattern = struct.pack("<4i", 1000 << 12, -1000 << 12, 0x7FFFFFFF, -0x80000000)
speaker = sp._speaker().start(16000)._i2s
print("samples", list(mic.read(6)))
i2s = machine.I2S.instances[-1]
print("i2s", i2s.id, i2s.sck, i2s.ws, i2s.sd, "rx", i2s.mode == machine.I2S.RX, i2s.bits, "speaker still on", speaker.alive)
machine.I2S.rx_pattern = struct.pack("<2i", 800 << 12, -800 << 12)
mic.stop()
print("loudness", sp.mic_level(), "recorded", sp.record_wav("rec.wav", 100))
with open("rec.wav", "rb") as f:
    print("wav", sp.wav_info(f))
# a zero line far off, as it is right after the start, is not loudness
machine.I2S.rx_pattern = struct.pack("<2i", -8000 << 12, -9600 << 12)
mic.stop()
print("off the zero line", sp.mic_level(), list(mic.read(2)))
sp.audio_off()
print("off", i2s.alive, speaker.alive)

# the touch button on IO10, high while touched
print("touch button", sp.touch_button())
b = sp._touch
print("pin", b._pin, "active high", b._active)


def press(down, up, t):
    machine.Pin.levels[10] = 1
    b.poll(t)
    b.poll(t + 40)
    held = sp.touch_button()
    b.poll(t + down)
    machine.Pin.levels[10] = 0
    b.poll(t + down + 1)
    b.poll(t + down + 41)
    b.poll(t + down + up)
    return held, [sp.touch_button(n) for n in (1, 2, 3)]


print("tap", press(100, 500, 1000), "again", sp.touch_button(1))
print("long", press(1000, 500, 5000))
press(100, 100, 8000)
print("double", press(100, 100, 8200))
