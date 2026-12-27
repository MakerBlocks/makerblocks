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

# No "hold the buttons to remove main.py" at start-up: the board's only button is BOOT (GPIO35), and holding it while
# the board starts puts the chip in its download mode, so this script would never see it. A program that will not stop
# is replaced from the editor (Ctrl-C), or the firmware is installed again.

# Programming without the cable and update mode (BOOT held for 3 s once the board runs): makerblocks_update.py.
# Bluetooth programming is off until the Board settings switch it on: it wakes the Wi-Fi and Bluetooth chip (the
# ESP32-C6) at every start, which takes 3 s and 40 KB of the ESP32-P4's internal memory.
import makerblocks_update

makerblocks_update.boot("P4", button=35, board_id=0, radio_sleeps=True)
