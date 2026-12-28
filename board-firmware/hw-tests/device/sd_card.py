# sd suite (a board with a card slot): text files on the micro-SD card through makerblocks_sd.py. Writes one file of its
# own and removes it. Without a card: how long a look at the empty slot takes.
import os, time
import makerblocks_sd as sd

NAME = "makerblocks_hwtest.txt"


def R(k, v):
    print("RESULT", k, repr(v))


t = time.ticks_ms()
there = sd.ready()
ms = time.ticks_diff(time.ticks_ms(), t)
if not there:
    R("card", (None, "no card in the slot (or not FAT32), %d ms" % ms))
    t = time.ticks_ms()
    again = sd.ready()
    ms = time.ticks_diff(time.ticks_ms(), t)
    R("empty_slot", (not again and ms < 500, "asked again: %s, %d ms" % (again, ms)))
else:
    s = os.statvfs(sd.DIR)
    R("card", (True, "%d MB, %d MB free" % (s[0] * s[2] >> 20, s[0] * s[3] >> 20)))
    try:
        sd.delete(NAME)
        t = time.ticks_ms()
        for i in range(20):
            sd.add_line(NAME, i)
        ms = time.ticks_diff(time.ticks_ms(), t)
        R("lines", (sd.text(NAME).split() == [str(i) for i in range(20)], "20 lines, %d ms each" % (ms // 20)))
        R("names", (sd.exists(NAME) and NAME in sd.names(), "%d files" % len(sd.names())))
        sd.eject()
        R("eject", (sd._card is None, "let go of"))
        R("again", (sd.ready() and sd.exists(NAME), "the file is there after mounting again"))
    finally:
        sd.delete(NAME)
    R("deleted", (not sd.exists(NAME), "the file is gone"))
print("DONE")
