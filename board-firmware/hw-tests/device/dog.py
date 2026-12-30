# The AI Dog's own parts, run by hand (README.md): the screen, the lights, the speaker heard by the microphone, a sound in the
# background, the battery and the touch button, through the block functions a program uses. The legs only move with
# ARGS["legs"]. Prints RESULT <check> (ok, detail) lines, ok None for what a person has to look at, then DONE. Its one file is its own and is removed.
# ARGS: {"sound": whether to play tones, "legs": whether the dog is held up and its legs may move}.
import gc
import machine
import math
import os
import struct
import time

import makerblocks as mb
import makerblocks_sound

REC = "/hwtest_rec.wav"
GPIO_OUT_SEL = 0x60004554  # GPIO_FUNC0_OUT_SEL_CFG_REG of the ESP32-S3: which signal drives each pin
GPIO_SIGNAL = 256  # the pin's own output
try:
    ARGS
except NameError:
    ARGS = {"sound": True, "legs": False}


def result(name, ok, detail=""):
    print("RESULT %s %r" % (name, (ok, str(detail))))


def attempt(name, fn):
    try:
        fn()
    except Exception as e:
        result(name, False, "%s: %s" % (type(e).__name__, e))


def timed(fn, *args):
    t = time.ticks_us()
    v = fn(*args)
    return v, time.ticks_diff(time.ticks_us(), t) / 1000


def screen():
    import lvgl as lv
    import oled

    _, ms = timed(mb.init_display)
    panel = oled.get().panel
    answers = []
    for _ in range(5):
        panel.i2c.writeto(oled.ADDR, b"\x00")
        answers.append(panel.i2c.readfrom(oled.ADDR, 1)[0])
    result("i2c_bus", panel.i2c.scan() == [oled.ADDR], [hex(a) for a in panel.i2c.scan()])
    result("screen", oled.detect(panel.i2c) is not None,
           "%s, status bytes %s, started in %d ms" % (panel.controller, [hex(a) for a in answers], ms))
    mb.clear_screen(0)
    mb.draw_rectangle_outline(0, 0, mb.SCREEN_WIDTH, mb.SCREEN_HEIGHT, 0xFFFFFF)
    mb.display_text_at_position("MakerBlocks", 12, 6, 0xFFFFFF, 14)
    mb.draw_circle(20, 44, 10, 0xFFFFFF)
    mb.display_text_at_position("< left", 40, 36, 0xFFFFFF, 14)
    _, ms = timed(lv.refr_now, None)
    lit = sum(bin(b).count("1") for b in oled.get().frame)
    result("drawing", 400 < lit < 4000, "%d dots lit, drawn in %.0f ms" % (lit, ms))
    _, ms = timed(oled.get().refresh)
    result("full_redraw", ms < 60, "the whole picture sent in %.0f ms" % ms)


def lights():
    for i in range(20):
        mb.set_led(i % 2 == 0)
    result("status_led", None, "20 writes: on and off")
    for n, colour in enumerate((0x200000, 0x002000, 0x000020, 0x181818), 1):
        mb.set_lamp(colour, n)
    result("lamp", None, "red, green, blue, white, if the dog has a lamp")


def battery():
    v = [mb.battery_voltage() for _ in range(5)]
    result("battery", 3.0 < min(v) and max(v) < 4.4 and max(v) - min(v) < 0.1,
           "%.2f to %.2f V, %d %%" % (min(v), max(v), mb.battery_percent()))


def touch():
    seen = set()
    for _ in range(50):
        seen.add(mb.touch_button())
        time.sleep_ms(10)
    result("touch_button", None if 1 in seen else True, "reads %s in half a second, nobody touching" % sorted(seen))


def strength(samples, freq, rate):
    """How much of the sound is one frequency (Goertzel), 0 to 1."""
    k = 2 * math.cos(2 * math.pi * freq / rate)
    a = b = total = 0.0
    mean = sum(samples) / len(samples)
    for s in samples:
        s -= mean
        total += s * s
        a, b = s + k * a - b, a
    return 2 * (a * a + b * b - k * a * b) / (len(samples) * total) if total else 0


def tone_part(samples, freq, rate):
    """How much of the sound is a tone_samples() tone: the frequency and its overtones, which a small speaker plays
    louder than a low tone itself."""
    return sum(strength(samples, freq * n, rate) for n in (1, 3, 5) if freq * n < rate // 2)


def microphone():
    import mic

    mic.stop()
    time.sleep_ms(5000)  # the longer it was off, the further its zero line swings
    first = mb.mic_level()  # right after the microphone is switched on, while its zero line still settles
    time.sleep_ms(500)
    mic.read(8192)
    later = sorted(mb.mic_level() for _ in range(5))[2]
    result("microphone_first", first <= later + 5, "loudness %d right after the start, %d later" % (first, later))
    quiet = mic.read(4096)
    result("microphone", max(quiet) - min(quiet) > 4,
           "samples %d to %d, loudness %d in the room" % (min(quiet), max(quiet), mb.mic_level()))
    size = mb.record_wav(REC, 500)
    result("recording", size == 16000 and os.stat(REC)[6] == 44 + size, "%d bytes of sound" % size)
    os.remove(REC)


def speaker():
    if not ARGS["sound"]:
        result("speaker", None, "not played")
        return
    import mic

    rate = 16000
    mb.set_volume(10)  # louder is more than the microphone can take, so close to the speaker
    for freq in (500, 1000, 2000):
        before = tone_part(mic.read(2048, rate), freq, rate)
        mb.tone_start(freq)
        time.sleep_ms(500)  # it starts a quarter of a second late
        mic.stop()  # drop what was recorded before the tone
        mic.start(rate)
        time.sleep_ms(100)
        during = mic.read(2048, rate)
        s = tone_part(during, freq, rate)
        result("speaker_heard_%d" % freq, s > 0.5 and s > 3 * before,
               "%d Hz is %d %% of what the microphone hears, %d %% before, loudness %d"
               % (freq, 100 * s, 100 * before, mb.rms_level(during)))
        mb.audio_off()
        time.sleep_ms(200)


def background():
    """A sound file goes on while the program does something else (2 seconds of silence, so nothing is heard)."""
    fmt = struct.pack("<HHIIHHHH", 0x11, 1, 16000, 8110, 256, 4, 2, 505)
    blocks = 64
    folder = makerblocks_sound.SOUND_DIR
    with open(REC, "wb") as f:
        f.write(b"RIFF" + struct.pack("<I", 40 + blocks * 256) + b"WAVEfmt " + struct.pack("<I", len(fmt)) + fmt + b"data"
                + struct.pack("<I", blocks * 256))
        for _ in range(blocks):
            f.write(bytes(256))
    try:
        makerblocks_sound.SOUND_DIR = ""
        out = mb.sound_output()
        t = time.ticks_ms()
        mb.sound_play(REC)
        started = time.ticks_diff(time.ticks_ms(), t)
        rounds, least = 0, 1 << 30
        while mb.sound_playing():
            time.sleep_ms(1)
            rounds += 1
            if 500 < time.ticks_diff(time.ticks_ms(), t) < 1700:
                least = min(least, out.queued())
        ms = time.ticks_diff(time.ticks_ms(), t)
        result("start_sound", started < 400 and rounds > 1000 and 2000 < ms < 2700 and least > 3200,
               "back after %d ms, over after %d, the program went round %d times, never less than %d ms waiting"
               % (started, ms, rounds, least // 32))
    finally:
        mb.sound_stop()
        makerblocks_sound.SOUND_DIR = folder
        os.remove(REC)


def legs():
    import dog

    result("legs_at_rest", dog.powered() == [], "powered: %s" % dog.powered())
    # A leg that is let go must not follow the next one: its pin leaves the PWM channel, which the next PWM gets. A
    # duty of 0 has no pulses, so nothing moves here.
    pins = [dog.SERVO_PINS[leg] for leg in dog.LEGS]
    for pin in pins:
        machine.PWM(machine.Pin(pin), freq=dog.SERVO_FREQ, duty_u16=0).deinit()
    signals = [machine.mem32[GPIO_OUT_SEL + 4 * pin] & 0x1FF for pin in pins]
    result("legs_let_go", signals == [GPIO_SIGNAL] * 4, "signals %s, %d is no PWM" % (signals, GPIO_SIGNAL))
    if not ARGS["legs"]:
        result("legs", None, "not moved")
        return
    try:
        for leg in dog.LEGS:
            v = []
            mb.set_leg(leg, 90)
            time.sleep_ms(500)
            for angle in (105, 75, 90):
                mb.move_leg(leg, angle, 400)
                v.append(mb.battery_voltage())
            result("leg_%d" % leg, None, "moved 15 degrees each way, battery down to %.2f V" % min(v))
            time.sleep_ms(500)
        for pose in ("sit", "bow", "stand"):
            mb.dog_pose(pose)
            time.sleep_ms(1000)
        result("poses", None, "sit, bow, stand; battery %.2f V" % mb.battery_voltage())
    finally:
        mb.relax_legs()


for name, fn in (("screen", screen), ("lights", lights), ("battery", battery), ("touch_button", touch),
                 ("microphone", microphone), ("speaker", speaker), ("start_sound", background), ("legs", legs)):
    attempt(name, fn)
mb.audio_off()
gc.collect()
result("heap", gc.mem_free() > 1000000, "%d bytes free" % gc.mem_free())
print("DONE")
