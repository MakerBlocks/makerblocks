# sound_led suite (the boards with an RGB LED, a microphone and a speaker behind a codec): the LED while a UART is
# open, a recording's file, and a project sound played by its path. Prints RESULT <check> (ok, detail) lines, then
# DONE. ARGS: {"uart": [number, tx, rx] header pins with nothing connected}. Its files are its own
# and are removed.
import os
import struct
import time
from array import array

import makerblocks as mb

REC = "/hwtest_rec.wav"


def result(name, ok, detail=""):
    print("RESULT %s %r" % (name, (bool(ok), str(detail))))


def led_writes(count):
    """How many LED writes went through, and the first error."""
    done = 0
    for i in range(count):
        try:
            mb.set_led(i % 2 == 0)
            done += 1
        except OSError as e:
            return done, repr(e)
    return done, ""


# TODO 123: with a UART open every LED write failed (no interrupt left for the RMT driver)
done, error = led_writes(20)
result("led", done == 20, error or "20 writes")
mb.disable("i2c", 1)  # the natmod suite leaves its I2C on these pins
mb.enable_uart(*(ARGS["uart"] + [115200]))  # noqa: F821 - set by hwtest.py
done, error = led_writes(100)
result("led_with_uart", done == 100, error or "100 writes with UART %d open" % ARGS["uart"][0])  # noqa: F821
mb.disable("uart", ARGS["uart"][0])  # noqa: F821
done, error = led_writes(20)
result("led_after_uart", done == 20, error or "20 writes")
mb.set_led(False)

try:
    mb.audio_off()  # so the microphone is switched on for the recording
    # TODO 118: a recording is raised to _REC_PEAK, by at most _REC_MAX_GAIN
    n = mb.record_wav(REC, 500)
    with open(REC, "rb") as f:
        channels, rate, bits, offset, size = mb.wav_info(f)
        data = array("h", bytearray(size))
        f.seek(offset)
        f.readinto(data)
    loudest = max(max(data), -min(data))
    result("recording", n == size == 32000 and (channels, rate, bits) == (2, 16000, 16), "%d bytes" % size)
    # not above the peak it is raised to: louder means the microphone's switch-on swing is in it (or a real bang)
    result("recording_level", 0 < loudest <= mb._REC_PEAK, "loudest sample %d of 32767 (a quiet room: a few thousand, "
           "speech: up to %d)" % (loudest, mb._REC_PEAK))
    left, right = (max(abs(data[i]) for i in range(side, len(data), 2)) for side in (0, 1))
    result("recording_sides", left > 0 and right > 0, "loudest sample left %d, right %d" % (left, right))
finally:
    try:
        os.remove(REC)
    except OSError:
        pass

# TODO 124: a file in the editor's format (mono IMA ADPCM), one second of silence (nothing is heard)
block = bytes(256)
blocks = 32
fmt = struct.pack("<HHIIHHHH", 0x11, 1, 16000, 8110, 256, 4, 2, 505)
try:
    with open(REC, "wb") as f:
        f.write(b"RIFF" + struct.pack("<I", 40 + blocks * 256) + b"WAVEfmt " + struct.pack("<I", len(fmt)) + fmt
                + b"data" + struct.pack("<I", blocks * 256))
        for _ in range(blocks):
            f.write(block)
    t = time.ticks_ms()
    n = mb.play_wav(REC)
    ms = time.ticks_diff(time.ticks_ms(), t)
    # 32 x 505 samples at 16 kHz = 1010 ms, after the quarter of a second of silence the output starts with
    result("play_project_sound", n == blocks * 256 and 1000 < ms < 1700, "%d bytes in %d ms" % (n, ms))
finally:
    os.remove(REC)
mb.audio_off()
print("DONE")
