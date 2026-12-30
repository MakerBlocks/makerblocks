# First, because every moment counts: a XIAO ESP32S3 has two of its pins on the console (xiao.py).
import xiao

xiao.boot()

import gc
import vfs
from flashbdev import bdev


try:
    if bdev:
        vfs.mount(bdev, "/")
except OSError:
    import inisetup

    inisetup.setup()

gc.collect()

# No "hold the buttons to remove main.py" at start-up: the only button is BOOT (GPIO0), and holding it while the board starts
# puts the chip in its download mode, so this script would never see it. A program that will not stop is replaced from the
# editor (Ctrl-C), or the firmware is installed again.

# Programming without the cable (Bluetooth, Wi-Fi), update mode (BOOT held for 3 s once the board runs) and keeping a
# firmware that got this far: makerblocks_update.py.
import makerblocks_update

makerblocks_update.boot("S3", board_id=0)
