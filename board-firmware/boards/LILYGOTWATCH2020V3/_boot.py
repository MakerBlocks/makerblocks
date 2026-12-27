# Boot script for the LilyGO T-Watch 2020 V3 (frozen with opt=3).
#
# 0. Set up the power chip: screen, sound, charger, crown (power.py).
# 1. Mount the user "vfs" LittleFS at / (format on first boot via inisetup).
# 2. Mount the read-mostly "assets" LittleFS at /assets (format if empty).
# 3. Take the time from the clock chip.
# Last, makerblocks_update.py: update mode, for a program that hangs the board, and programming without the cable.
import gc
import vfs

try:
    import power

    power.start()
except Exception as _e:
    print("power chip:", _e)

from flashbdev import bdev

try:
    if bdev:
        vfs.mount(bdev, "/")
except OSError:
    import inisetup

    inisetup.setup()


def _mount_assets():
    try:
        from esp32 import Partition

        parts = Partition.find(Partition.TYPE_DATA, label="assets")
        if not parts:
            return
        p = parts[0]
        try:
            fs = vfs.VfsLfs2(p)
        except OSError:
            vfs.VfsLfs2.mkfs(p)
            fs = vfs.VfsLfs2(p)
        import os

        # A mount point needs no directory; one left by earlier images makes os.listdir("/")
        # show "assets" twice (the mount and the directory), so an empty leftover goes.
        try:
            os.rmdir("/assets")
        except OSError:
            pass
        vfs.mount(fs, "/assets")
    except Exception:
        pass


_mount_assets()


def _set_clock():
    try:
        import makerblocks_clock

        makerblocks_clock.configure(lambda: makerblocks_clock.PCF8563(power.bus()))
        makerblocks_clock.start()
    except Exception as e:
        print("clock:", repr(e))


_set_clock()
gc.collect()

# Programming without the cable (Bluetooth, Wi-Fi), update mode (the crown held for 3 s once the board runs) and keeping a
# firmware that got this far.
import makerblocks_update

makerblocks_update.boot("TWATCH2020", button=power.key())
