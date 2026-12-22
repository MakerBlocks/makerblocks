# Boot script for the SpotPear ESP32-S3 AI Dog board (frozen with opt=3). WORK IN PROGRESS: written before the dog
# arrived (README.ESP32-S3-AI-Dog.md).
#
# 1. Mount the user "vfs" LittleFS at / (format on first boot via inisetup).
# 2. Mount the read-mostly "assets" LittleFS at /assets (format if empty).
# Last, makerblocks_update.py: update mode, for a program that hangs the board, and programming without the cable.
#
# Nothing here touches the servos: a leg moves only when a program asks it to (dog.py).
import gc
import vfs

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
gc.collect()

# Programming without the cable (Bluetooth, Wi-Fi), update mode (BOOT held for 3 s once the board runs) and keeping a
# firmware that got this far.
import makerblocks_update

makerblocks_update.boot("AIDOG", board_id=0)
