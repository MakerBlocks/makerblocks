# board: WAVESHAREP4WIFI6
# The P4 board's screen, sound, SD card, camera and picture functions against the fake machine: the panel found by its
# touch chip, the ES8311 on this board's pins with the amplifier on IO53, a card that is or is not there, the three
# Camera Modules, and an image shown on the screen and saved.
import os
import machine
import makerblocks_camera
import makerblocks_dsi
from makerblocks_image import GRAY, Image


def refused(what, fn, *args):
    try:
        print(what, "ACCEPTED", fn(*args))
    except RuntimeError as e:
        print(what, "->", e)


# the 10.1 inch panel's touch chip on the board's I2C bus: product, 800x1280, 10 fingers
SIZE = bytes((800 & 255, 800 >> 8, 1280 & 255, 1280 >> 8, 0x3A))
machine.I2C.presets[0] = {"regs": {0x45: {}, 0x5D: {}},
                          "script": {(0x5D, 0x8140): b"9271", (0x5D, 0x8048): SIZE, (0x5D, 0x814E): b"\x00"}}
import makerblocks as mb

print("I2C 1 on", mb.PIN_NAMES[7], mb.PIN_NAMES[8], "| before the screen starts", mb.SCREEN_WIDTH)
print("screen", mb.screen_width(), mb.screen_height(), mb.screen().name, "| fingers", mb.touch_max(), mb.touches(), mb.touch_get())
bus = machine.I2C.instances[0]
print("one I2C bus", len(machine.I2C.instances), "| power, then backlight",
      [(hex(r), v[0]) for k, a, r, v in bus.log if k == "w" and a == 0x45])
mb.draw_rectangle(10, 20, 30, 40, 0xFF0000)
print("canvas", mb._canvas.width, mb._canvas.height, "red at 10,20", mb._canvas.fb.pixel(10, 20) == 0xF800)

mb.screen().touch.points = [[0, 10, 20, 5], [3, 700, 1200, 9]]
print("fingers", mb.touch_count(), "second", [mb.touch_finger(2, w) for w in ("x", "y", "size", "id")], "third", mb.touch_finger(3))

# sound
mb.set_volume(50)
mb.play_tone(440, 100)
i2s = machine.I2S.instances[-1]
print("tone on", i2s.id, "out", i2s.mode == machine.I2S.TX, "| amplifier", machine.Pin.levels[53])
mb.set_speaker_mute(1)
print("muted, amplifier", machine.Pin.levels[53])
mb.set_speaker_mute(0)
machine.I2S.rx_pattern = b"\x00\x10\x00\x10"
print("loudness", mb.mic_level(), "in", machine.I2S.instances[-1].mode == machine.I2S.RX)

# camera
refused("picture before the set-up", mb.camera_picture)
refused("no camera", mb.camera_setup)
makerblocks_camera.model = 3
refused("another camera asked for", mb.camera_setup, 1, 1)
refused("another connector", mb.camera_setup, 1, 0, "DISPLAY")
print("camera", mb.camera_setup(1), mb.camera_setup(1, 3), "open", makerblocks_camera.is_open)
refused("a second camera on the connector", mb.camera_setup, 2)
photo = mb.camera_picture(1, 320, 240)
print("picture", photo, hex(photo.get(0, 0)))
mb.show_image(photo, 100, 200)
fb = mb._canvas.fb
print("shown at 100,200", fb.pixel(100, 200) == fb.pixel(419, 439) != fb.pixel(420, 440))
gray = Image(4, 4, GRAY)
gray.fill(0xFFFFFF)
mb.show_image(gray)
print("a gray one too", hex(fb.pixel(3, 3)))
mb.show_image_full(photo)
print("the whole screen", fb.pixel(0, 0) == fb.pixel(799, 1279) == fb.pixel(100, 200))
mb.save_image(photo.resize(8, 6), "test_photo.bmp")
with open("test_photo.bmp", "rb") as f:
    print("saved", f.read(2), os.stat("test_photo.bmp")[6])
os.remove("test_photo.bmp")
mb.camera_stop(1)
print("stopped", not makerblocks_camera.is_open)
refused("after the stop", mb.camera_picture)

# the image blocks' functions
def wrong(what, fn, *args):
    try:
        print(what, "ACCEPTED", fn(*args))
    except TypeError as e:
        print(what, "->", e)


half = mb.image_crop(photo, 0, 0, 160, 240)
print("part", half, mb.image_width(half), mb.image_height(half), "resized", mb.image_resize(photo, 90 / 2, 30))
print("gray", mb.image_gray(photo), "black and white", mb.image_colour(mb.image_threshold(photo, 10), 0, 0) == 0xFFFFFF)
dot = Image(100, 60)
for x in range(20, 40):
    for y in range(10, 20):
        dot.set(x, y, 0xFF0000)
print("patches", mb.image_find_colour(dot, 0xFF0000), "flipped", mb.image_find_colour(mb.image_flip(dot, True, False), 0xFF0000))
print("changed", mb.image_motion(dot, Image(100, 60)), "cells", mb.image_cells(dot, 5, 3)[0], "bright", mb.image_brightness(dot))
wrong("an empty socket", mb.image_gray, None)
wrong("a text", mb.show_image, "photo")

# faces, hands and codes (the models themselves run on the board only: hw-tests, suite media)
import makerblocks_vision

print("nobody", mb.image_faces(photo), repr(mb.image_gesture(photo)), repr(mb.image_qr(photo)))
makerblocks_vision.seen_faces = [[160, 120, 80, 100, 97]]
makerblocks_vision.seen_hands = [[50, 60, 40, 40, 91, "thumb up"], [200, 60, 40, 40, 70, "2"]]
makerblocks_vision.seen_codes = ["https://makerblocks.github.io"]
print("somebody", mb.image_faces(mb.image_gray(photo)), mb.image_gesture(photo), mb.image_qr(photo))
wrong("no picture for the faces", mb.image_faces, None)

# SD card
print("card", mb.sd_mount())
refused("save without a card", mb.save_image, photo, "/sd/a.bmp")
