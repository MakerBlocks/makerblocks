# media suite (the ESP32-P4 board): what is plugged into the DISPLAY and CAMERA connectors and the card slot, and the
# speaker and microphone, through the block functions a program uses. Prints RESULT <check> (ok, detail) lines, ok None
# for a thing that is not connected. ARGS: {"write_card": whether to write (and remove) a file on the card,
# "sound": whether to play tones}. Nothing is written to the board's own files.
import gc
import os
import time
from array import array

import makerblocks as mb

CARD_FILE = "/sd/makerblocks_hwtest.bmp"


def result(name, ok, detail=""):
    print("RESULT %s %r" % (name, (ok, str(detail))))


def timed(fn, *args):
    t = time.ticks_us()
    v = fn(*args)
    return v, time.ticks_diff(time.ticks_us(), t) / 1000


def attempt(name, fn):
    try:
        fn()
    except Exception as e:
        result(name, False, "%s: %s" % (type(e).__name__, e))


# The I2C bus first: nothing else has started, so an odd device shows here.
result("i2c_bus", "0x18" in mb.i2c_scan(1), "%s (0x18 is the audio chip)" % mb.i2c_scan(1))

have_screen = False


def screen():
    global have_screen
    try:
        panel, ms = timed(mb.screen)
    except RuntimeError as e:
        result("screen", None, e)
        return
    have_screen = True
    result("screen", True, "%s, %dx%d, started in %d ms" % (panel.name, panel.width, panel.height, ms))
    result("touch", panel.max_touches >= 5, "%s, %d fingers at most" % (panel.touch.product(), panel.max_touches))
    _, ms = timed(panel.panel.flush, 0, 0, panel.width - 1, 63, panel.buf1)
    result("flush", ms < 20, "%.1f ms for %d x 64 pixels" % (ms, panel.width))
    import lvgl as lv

    for name, colour in (("red", 0xFF0000), ("green", 0x00FF00), ("blue", 0x0000FF)):
        mb.clear_screen(colour)
        mb.display_text_at_position(name, 40, 40, 0xFFFFFF, 24)
        _, ms = timed(lv.refr_now, None)
    result("full_redraw", ms < 300, "%.0f ms" % ms)


attempt("screen", screen)


def camera():
    import makerblocks_camera

    model = makerblocks_camera.find(mb.I2C_ID)
    if not model:
        result("camera", None, "none on the CAMERA connector")
        return
    _, ms = timed(mb.camera_setup, 1, 0)
    result("camera", True, "%s, started in %d ms" % (mb.CAMERA_NAMES[model], ms))
    time.sleep_ms(1000)
    photo, ms = timed(mb.camera_picture, 1, 320, 240)
    result("picture", photo.width == 320 and photo.height == 240, "320x240 in %.0f ms" % ms)
    light = photo.average()
    result("exposure", 10 < light < 245, "average brightness %d of 255 (a covered lens fails this)" % light)
    cells = [c for row in photo.cells(8, 6) for c in row]
    result("picture_varies", max(cells) - min(cells) > 5, "cells from %d to %d" % (min(cells), max(cells)))
    a = mb.camera_picture(1, 160, 120)
    b = mb.camera_picture(1, 160, 120)
    result("frames_are_new", bytes(a) != bytes(b), "noise alone makes two frames differ")
    result("find_colour", True, "%d red patches in %.0f ms" % (lambda r: (len(r[0]), r[1]))(timed(photo.find_color, 0xFF0000)))
    if have_screen:
        _, ms = timed(mb.show_image_full, mb.camera_picture(1, mb.SCREEN_WIDTH, mb.SCREEN_HEIGHT))
        result("camera_on_screen", True, "whole screen in %.0f ms" % ms)
    # closed and opened again, as a second program does
    mb.camera_stop(1)
    mb.camera_setup(1)
    result("camera_again", mb.camera_picture(1, 64, 48).average() > 0)


attempt("camera", camera)

# "MakerBlocks" as a QR code (version 1-L), a row of 21 squares per number
QR = (
    0x1FCB7F, 0x104E41, 0x175B5D, 0x174A5D, 0x17455D, 0x104141, 0x1FD57F,
    0x001B00, 0x1DFEC4, 0x19B07B, 0x1CC5BF, 0x0D9C20, 0x03D122, 0x001ABE,
    0x1FDEBB, 0x105731, 0x175210, 0x174AE2, 0x1751BD, 0x105932, 0x1FD59B,
)


def vision():
    from makerblocks_image import Image

    blank = Image(320, 240)
    blank.fill(0xFFFFFF)
    seen, ms = timed(mb.image_faces, blank)
    _, again = timed(mb.image_faces, blank)
    result("no_face", seen == [], "%s, %.0f ms with the model's start, %.0f ms after it" % (seen, ms, again))
    seen, ms = timed(mb.image_hands, blank)
    _, again = timed(mb.image_hands, blank)
    result("no_hand", seen == [], "%s, %.0f ms with the model's start, %.0f ms after it" % (seen, ms, again))
    result("no_qr", mb.image_qr(blank) == "")
    for y in range(168):
        for x in range(168):
            if QR[y // 8] >> (20 - x // 8) & 1:
                blank.set(76 + x, 36 + y, 0)
    text, ms = timed(mb.image_qr, blank)
    result("qr", text == "MakerBlocks", "%r in %.0f ms" % (text, ms))


attempt("vision", vision)


def card():
    if not mb.sd_mount():
        result("card", None, "no card in the slot (or not FAT)")
        return
    s = os.statvfs("/sd")
    result("card", True, "%d MB, %d MB free" % (s[0] * s[2] >> 20, s[0] * s[3] >> 20))
    if ARGS["write_card"]:  # noqa: F821
        from makerblocks_image import Image

        image = Image(320, 240)
        image.fill(0x2040C0)
        try:
            _, ms = timed(mb.save_image, image, CARD_FILE)
            size = os.stat(CARD_FILE)[6]
            result("card_write", size == 54 + 320 * 240 * 3, "%d bytes in %.0f ms" % (size, ms))
        finally:
            os.remove(CARD_FILE)
    mb.sd_unmount()


attempt("card", card)


def sound():
    quiet = sorted(mb.mic_level() for _ in range(8))[4]
    result("microphone", 0 <= quiet <= 100, "loudness %d in the room" % quiet)
    heard = array("h", bytearray(8192))
    mb._i2s_in().readinto(heard)
    left, right = (max(abs(heard[i]) for i in range(side, len(heard), 2)) for side in (0, 1))
    result("microphone_sides", left > 0 and right > 0, "loudest sample left %d, right %d" % (left, right))
    if not ARGS["sound"]:  # noqa: F821
        result("speaker", None, "not played: run with --sound")
        return
    mb.set_volume(40)
    _, ms = timed(mb.play_tone, 440, 300)
    result("speaker", 200 < ms < 900, "a 300 ms tone took %d ms: listen for it" % ms)


attempt("sound", sound)
mb.audio_off()
gc.collect()
result("heap", gc.mem_free() > 1000000, "%d bytes free" % gc.mem_free())
print("DONE")
