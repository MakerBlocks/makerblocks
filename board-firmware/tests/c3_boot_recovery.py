# board: SPOTPEARC3
# _boot.py of the C3 board: both buttons held at boot delete main.py.
import os
import machine
import sys
import vfs_fake as vfs
sys.modules["vfs"] = vfs  # the builtin vfs is not extensible; _boot.py must see the fake

import makerblocks_net
import makerblocks_update

makerblocks_net.FILE = "wifi.ini"
makerblocks_update.ROOT = ""
boot_src = open(os.getenv("MAKERBLOCKS_BOARD_DIR") + "/_boot.py").read()

def run(b1, b2):
    try:
        os.remove("main.py")
    except OSError:
        pass
    with open("main.py", "w") as f:
        f.write("print('user program')\n")
    machine.Pin.set_level(8, 0 if b1 else 1)
    machine.Pin.set_level(10, 0 if b2 else 1)
    del vfs.mounted[:]
    machine.set_reset_cause(machine.SOFT_RESET)  # the editor's restarts are no quick starts
    exec(boot_src, {"__name__": "_boot"})
    print("buttons", b1, b2, "-> main.py", "removed" if "main.py" not in os.listdir() else "kept", "| mounts", vfs.mounted)

run(False, False)
run(True, False)
run(False, True)
run(True, True)
print("no Bluetooth programming on the C3:", "ble_serial" not in sys.modules, makerblocks_net.info().find('"bluetooth": false') > 0)
