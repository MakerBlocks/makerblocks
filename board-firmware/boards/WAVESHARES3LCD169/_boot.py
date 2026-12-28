# Boot script for the Waveshare ESP32-S3-Touch-LCD-1.69 (frozen with opt=3).
#
# 0. Hold the power on, so that the battery stays connected when PWR is let go (power.py).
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
    print("power hold:", _e)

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
    """The chip on a bus of its own for this moment: makerblocks.py, which has the board's, is not needed at every start."""
    try:
        import machine
        import makerblocks_clock

        i2c = machine.I2C(0, scl=machine.Pin(10), sda=machine.Pin(11), freq=400000)
        makerblocks_clock.configure(lambda: makerblocks_clock.PCF85063(i2c))
        makerblocks_clock.start()
    except Exception as e:
        print("clock:", repr(e))


_set_clock()
gc.collect()

# Programming without the cable (Bluetooth, Wi-Fi), update mode (BOOT held for 3 s once the board runs) and keeping a
# firmware that got this far.
import makerblocks_update

makerblocks_update.boot("WSLCD169")
