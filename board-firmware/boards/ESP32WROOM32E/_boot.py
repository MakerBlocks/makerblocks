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

# Programming over Wi-Fi and update mode (BOOT held for 3 s once the board runs): makerblocks_update.py. No Bluetooth
# programming: the chip has no memory outside for both radios and a program.
import makerblocks_update

makerblocks_update.boot("WROOM32", ble=False)
