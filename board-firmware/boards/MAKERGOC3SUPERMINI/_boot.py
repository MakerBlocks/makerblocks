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

# No "hold the buttons to remove main.py" at start-up, unlike the C3 MiniTV: the SuperMini's only button is BOOT
# (GPIO9), and holding it while the board starts puts the chip in its download mode, so this script would never see
# it. A program that will not stop is replaced from the editor (Ctrl-C over USB), or the firmware is installed again
# from download mode (hold BOOT, press RESET).

# Programming over Wi-Fi and update mode (BOOT held for 3 s once the board runs): makerblocks_update.py. There is no
# Bluetooth programming on the C3: with both radios at work the chip ran out of what they share and stopped.
import makerblocks_update

makerblocks_update.boot("SUPERMINI", button=9, ble=False)
