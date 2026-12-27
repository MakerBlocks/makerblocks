# board: WAVESHAREP4WIFI6
# The P4 board without its cable (_boot.py): neither radio is touched until wifi.ini says so, Bluetooth programming has
# the name the board tells the editor (the Bluetooth chip's own address ends otherwise), Wi-Fi and Bluetooth work side
# by side, and there is no ESP-NOW and no firmware over the air.
import json
import os
import sys
import vfs_fake as vfs

sys.modules["vfs"] = vfs
import bluetooth
import machine
import network
import makerblocks_board
import makerblocks_net as net
import makerblocks_update as update

net.FILE = "wifi.ini"
update.ROOT = ""
boot_src = open(os.getenv("MAKERBLOCKS_BOARD_DIR") + "/_boot.py").read()


def boot():
    sys.modules.pop("ble_serial", None)
    sys.modules.pop("makerblocks_gatt", None)
    vfs.mounted[:] = [("root", "/")]
    machine.set_reset_cause(machine.SOFT_RESET)
    machine.Pin.set_level(35, 1)
    update.active = False
    exec(boot_src, {"__name__": "_boot"})
    ble = sys.modules.get("ble_serial")
    return ble and ble.serial()


print("as it comes", boot(), "ble_serial" in sys.modules, sorted(network._ifaces), "update mode", update.active)
said = json.loads(net.info())
print("only looking", net.connected(), repr(net.address()), net.leave(), sorted(network._ifaces))
print("says", "Wi-Fi", said["wifi"], "Bluetooth", said["bluetooth"], said["bluetoothName"], said["name"])

net.save(ota_bluetooth="on")
link = boot()
print("Bluetooth on", link.name, link.name == said["bluetoothName"], json.loads(net.info())["bluetooth"])
sta = net.station()
print("and Wi-Fi beside it", sta.active(), network.hostname())
net.save(ota_bluetooth="off")
print("off again", boot())

have = makerblocks_board.FEATURES
print([f for f in ("wifi", "wifi-direct", "ble", "ble-direct", "espnow", "ota") if f in have])
try:
    import ota
except ImportError:
    print("no ota.py")

# A radio chip that does not answer: an error once, and looking on does not try again
real = network.WLAN


def silent(iface=0):
    print("  the chip is asked")
    raise RuntimeError("Wifi Unknown Error 0xffffffff")


boot()
net._radio = None
network.WLAN = silent
try:
    net.hotspot()
except RuntimeError as e:
    print("silent chip:", e)
print("connected", net.connected(), repr(net.address()))
network.WLAN = real
