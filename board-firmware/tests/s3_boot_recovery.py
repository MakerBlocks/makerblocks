# _boot.py of the S3 board: mounts vfs + assets, starts Bluetooth programming, and leaves main.py
# alone whatever BOOT does (update mode: ota_update_mode.py).
import os
import machine
import sys
import vfs_fake as vfs
sys.modules["vfs"] = vfs  # the builtin vfs is not extensible; _boot.py must see the fake
import bluetooth
import esp32

import makerblocks_net
import makerblocks_update

makerblocks_net.FILE = "wifi.ini"
makerblocks_update.ROOT = ""
boot_src = open(os.getenv("MAKERBLOCKS_BOARD_DIR") + "/_boot.py").read()

def run(button_low, ble_off=False):
    for f in ("main.py", "ble.off"):
        try:
            os.remove(f)
        except OSError:
            pass
    with open("main.py", "w") as f:
        f.write("print('user program')\n")
    if ble_off:
        with open("ble.off", "w") as f:
            f.write("")
    machine.Pin.set_level(0, 0 if button_low else 1)
    del vfs.mounted[:]
    import ble_serial
    ble_serial.stop()
    makerblocks_net._config = None
    machine.set_reset_cause(machine.SOFT_RESET)  # the editor's restarts are no quick starts
    exec(boot_src, {"__name__": "_boot"})
    s = ble_serial.serial()
    print("button", "held" if button_low else "up", "-> main.py", "removed" if "main.py" not in os.listdir() else "kept",
          "| mounts", vfs.mounted, "| ble", None if s is None else (s.name, s.started))

run(False)
run(True)
run(False, ble_off=True)
