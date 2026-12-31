# speaker suite (the boards with a loudspeaker of their own): a project sound goes on while the program does something else, "until
# done" is over when it has been heard, notes follow each other without a gap, and a block that listens gives a started sound its
# time. All of it silent: the sound is silence and the notes have volume 0. Prints RESULT <check> (ok, detail) lines, then DONE.
# ARGS: {"microphone": "shared" (it has the speaker's I2S), "own" or None}. Its one file is its own and is removed.
import os
import struct
import time

import makerblocks as mb
import makerblocks_sound

NAME = "/hwtest_silence.wav"
BLOCKS = 64
MS = BLOCKS * 505 // 16  # 505 samples a block, at 16 kHz


def result(name, ok, detail=""):
    print("RESULT %s %r" % (name, (bool(ok), str(detail))))


def since(t):
    return time.ticks_diff(time.ticks_ms(), t)


fmt = struct.pack("<HHIIHHHH", 0x11, 1, 16000, 8110, 256, 4, 2, 505)
folder = makerblocks_sound.SOUND_DIR
makerblocks_sound.SOUND_DIR = ""
try:
    with open(NAME, "wb") as f:
        f.write(b"RIFF" + struct.pack("<I", 40 + BLOCKS * 256) + b"WAVEfmt " + struct.pack("<I", len(fmt)) + fmt + b"data"
                + struct.pack("<I", BLOCKS * 256))
        for _ in range(BLOCKS):
            f.write(bytes(256))
    mb.audio_off()
    out = mb.sound_output()
    for name in ("start_sound", "start_again"):
        t = time.ticks_ms()
        mb.sound_play(NAME)
        started = since(t)
        rounds, least = 0, 1 << 30
        while mb.sound_playing():
            time.sleep_ms(1)
            rounds += 1
            if 500 < since(t) < MS - 300:
                least = min(least, out.queued())
        ms = since(t)
        result(name, started < 600 and rounds > 1000 and MS - 20 < ms < MS + 900 and least > 3200,
               "%d ms of sound: back after %d ms, over after %d, the program went round %d times, never less than %d ms waiting"
               % (MS, started, ms, rounds, least // 32))
    t = time.ticks_ms()
    mb.sound_play(NAME, True)
    ms = since(t)
    result("until_done", MS - 20 < ms < MS + 600, "%d ms for %d" % (ms, MS))
    mb.set_volume(0)
    t = time.ticks_ms()
    for _ in range(4):
        mb.play_tone(500, 250)
    ms = since(t)
    result("notes", 940 < ms < 1100, "4 notes of 250 ms took %d ms" % ms)
    t = time.ticks_ms()
    mb.tone_start(500)
    ms = since(t)
    time.sleep_ms(300)
    mb.tone_stop()
    result("held_tone", ms < 100, "started in %d ms" % ms)
    mb.set_volume(100)
    if ARGS["microphone"]:  # noqa: F821 - set by hwtest.py
        mb.sound_play(NAME)
        t = time.ticks_ms()
        mb.mic_level()
        ms = since(t)
        playing = mb.sound_playing()
        if ARGS["microphone"] == "shared":  # noqa: F821
            result("microphone_waits", ms > MS - 200 and not playing, "listened after the sound, %d ms" % ms)
        else:
            result("microphone_beside", ms < 1000 and playing, "listened while the sound went on, %d ms" % ms)
finally:
    mb.sound_stop()
    makerblocks_sound.SOUND_DIR = folder
    os.remove(NAME)
mb.audio_off()
print("DONE")
