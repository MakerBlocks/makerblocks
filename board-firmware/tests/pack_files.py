# board: ESP32S3DEVKIT
# The pack Files and folders: names, folders, texts, reading piece by piece, what belongs to the program, and a card module.
import os
import sys

sys.path.append(__file__.rsplit("/", 1)[0] + "/../../openblocks/packages/makerblocks-boards/packs/files")
import machine
import vfs

import makerblocks
import makerblocks_engines as engines


class Ram:
    def __init__(self, blocks):
        self.data = bytearray(blocks * 512)

    def readblocks(self, n, buf, off=0):
        buf[:] = self.data[n * 512 + off:n * 512 + off + len(buf)]
        return 0

    def writeblocks(self, n, buf, off=0):
        self.data[n * 512 + off:n * 512 + off + len(buf)] = buf
        return 0

    def ioctl(self, op, arg):
        return {4: len(self.data) // 512, 5: 512}.get(op, 0)


flash, on_card = Ram(400), Ram(400)
vfs.VfsFat.mkfs(flash)
vfs.VfsFat.mkfs(on_card)
import files

vfs.umount("/")
vfs.mount(vfs.VfsFat(flash), "/")
for name in ("main.py", "wifi.ini"):
    with open("/" + name, "w") as f:
        f.write("x")


def tell(what, *args):
    try:
        return what(*args)
    except (RuntimeError, ValueError, OSError) as e:
        return "%s: %s" % (type(e).__name__, e)


print("-- folders")
files.make_folder("/songs/rock/old")
files.make_folder("songs")
for name in ("b.mp3", "a.mp3", ".hidden"):
    files.write_text("/songs/" + name, name)
print(files.names("/songs"), files.folders("/songs"), files.folders("/"), files.names("/"))
print(files.count("/songs"), files.name(1, "/songs"), files.name(2, "songs/"), repr(files.name(3, "/songs")), files.names("/nothing"))
print(files.exists("/songs/a.mp3"), files.exists("/songs"), files.exists("/c"), files.size("/songs/a.mp3"), files.size("/c"))
files.rename("/songs/a.mp3", "c.mp3")
files.rename("/songs/b.mp3", "/songs/rock/b.mp3")
print(files.names("/songs"), files.names("/songs/rock"), tell(files.rename, "/songs/c.mp3", "/songs/rock/b.mp3"))
print(tell(files.delete, "/songs/rock"), files.delete("/songs/rock/old"), files.delete("/songs/rock/b.mp3"), files.delete("/songs/rock"),
      files.delete("/none"), files.folders("/songs"), files.free("/") > 100)

print("-- what belongs to the program")
for what, args in ((files.write_text, ("main.py", "")), (files.delete, ("/lib/streams.py",)), (files.delete, ("/songs/../main.py",)), (files.text, ("wifi.ini",)),
                   (files.rename, ("/songs", "/lib/songs")), (files.open_file, (1, "/boot.py", "wb")), (files.delete, ("/",))):
    print(tell(what, *args))

print("-- texts")
print(repr(files.text("/log.txt")))
files.write_text("/log.txt", "one\n")
files.add_line("/log.txt", 2)
files.add_line("/log.txt", "drei ä")
print(repr(files.text("/log.txt")))

print("-- piece by piece")
files.open_file(1, "/log.txt", "rb")
print(files.read_line(1), files.position(1), files.at_end(1), files.read(1, 2), files.read_line(1), files.at_end(1), files.read(1, 5), repr(files.read_line(1)))
files.go_to(1, 4)
print(files.read(1, 1))
files.open_file(2, "/data.bin", "wb")
files.write(2, b"\x00\xff")
files.write(2, 12)
files.write(2, "é")
print(files.position(2))
files.close(2)
files.open_file(2, "/data.bin", "ab")
files.write(2, bytearray(3))
files.close(2)
files.close(2)
files.open_file(2, "/data.bin", "rb")
print(files.read(2, 1000), files.at_end(2), tell(files.write, 3, "x"))
files.open_file(1, "/none", "rb")
print(files.read(1, 10), files.at_end(1), files.position(1))

print("-- a card module")
print(files.card_ready(), tell(files.names, "/sd"), files.exists("/songs"))
there = [False]


class SDCard:
    def __init__(self, **how):
        print("card", sorted(how.items()))
        if not there[0]:
            raise OSError(16)

    def readblocks(self, n, buf, off=0):
        return on_card.readblocks(n, buf, off) if there[0] else -1

    writeblocks = on_card.writeblocks
    ioctl = on_card.ioctl

    def deinit(self):
        print("card off")


machine.SDCard = SDCard
files.setup_card(12, 11, 13, 10)
print(files.card_ready(), tell(files.text, "/sd/a.txt"))
there[0] = True
files.make_folder("/sd/songs")
files.write_text("/sd/songs/x.txt", "on the card")
files.open_file(1, "/sd/songs/x.txt", "rb")
print(files.card_ready(), files.folders("/sd"), files.folders("/"), files.read(1, 6), files.free("/sd") > 100)
import makerblocks_sd

print(makerblocks_sd.file("/sd/songs/x.txt"), makerblocks_sd.file("/x"))
files.eject()
print(files.position(1), files.exists("/sd/songs/x.txt"))
print(tell(engines._claim, ((12, "TX"),), "uart", 1))
files.setup_card(12, 11, 13, 9)
print(files.text("/sd/songs/x.txt"))
