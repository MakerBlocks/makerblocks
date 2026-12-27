# board: SPOTPEARS3LCD128BOX
# The micro-SD card (makerblocks_sd.py): no card, a card put in while the program runs, text files on it, the picture
# functions with a "/sd/..." path, a card taken out without a word and another one put in.
import os
import sys
import vfs_fake as vfs
sys.modules["vfs"] = vfs
import machine
import makerblocks_sd as sd

SD = machine.SDCard


def refused(what, fn, *args):
    try:
        print(what, "ACCEPTED", fn(*args))
    except RuntimeError as e:
        print(what, "->", e)


print("empty slot", sd.ready(), "| let go of", [c.kw.get("deinit") for c in SD.instances], "| mounts", vfs.mounted)
refused("a line without a card", sd.add_line, "log.txt", "hello")
refused("names without a card", sd.names)

SD.present = True
print("card put in", sd.ready(), vfs.mounted)
made = len(SD.instances)
print("asked again", sd.ready(), "same card", len(SD.instances) == made)

# the card's files, in a folder of the test
os.mkdir("sd")
os.mkdir("sd/folder")
sd.DIR = "sd"
sd.add_line("log.txt", "hello")
sd.add_line("sd/log.txt", 21.5)
sd.add_line("a.txt")
print("text", repr(sd.text("log.txt")), repr(sd.text("a.txt")), "none", repr(sd.text("nothing.txt")))
print("there", sd.exists("log.txt"), sd.exists("nothing.txt"), "| names", sd.names())
sd.delete("a.txt")
sd.delete("a.txt")
print("after delete", sd.names())

import makerblocks as mb
from makerblocks_image import Image

mb.save_image(Image(4, 2), "sd/p.bmp")
image = mb.load_image("sd/p.bmp")
print("picture on the card", image.width, image.height, sd.names())

sd.DIR = "/sd"
SD.present = False
print("taken out", sd.ready(), "| let go of", SD.instances[made - 1].kw.get("deinit"), "| mounts", vfs.mounted)
refused("a picture without a card", mb.load_image, "/sd/p.bmp")
refused("a recording without a card", mb.record_wav, "/sd/r.wav", 10)
print("the board's own files need no card", sd.file("photo.bmp"))
SD.present = True
print("another card", sd.ready(), vfs.mounted)
sd.eject()
sd.eject()
print("finished with it", SD.instances[-1].kw.get("deinit"), vfs.mounted)
