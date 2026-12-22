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
