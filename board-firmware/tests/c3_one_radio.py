# board: SPOTPEARC3
# The C3 has memory for Wi-Fi or for Bluetooth: a program that uses Bluetooth while the board is on Wi-Fi only to be
# programmed restarts it without Wi-Fi, once; a program that uses both is told so.
import sys
import esp32
import machine
import network
import vfs_fake as vfs
sys.modules["vfs"] = vfs
import makerblocks_net as net
import makerblocks_settings as store
import makerblocks_update as update
import makerblocks_ws

net.FILE = "wifi.ini"
update.ROOT = ""
makerblocks_ws.start = lambda: print("  listening on Wi-Fi")
update._restart = lambda t: print("  restart")
net.save(ssid="home", password="pw", ota_wifi="on")


def boot(what, one_radio=True):
    print(what)
    net._one_radio = net._program = update.active = False
    net._radio = None
    machine.set_reset_cause(machine.SOFT_RESET)
    update.boot("X", button=9, ble=not one_radio)


def bluetooth():
    try:
        net._take_bluetooth()
        print("  Bluetooth starts")
    except SystemExit:
        print("  the program ends here")
    except RuntimeError as e:
        print(" ", e)


boot("a program that uses Bluetooth")
print("  joining", network.WLAN(0).log[-1][:2], net.connected())
bluetooth()
boot("the start after it")
print("  connected", net.connected(), repr(net.address()))
bluetooth()
bluetooth()
try:
    net.join("home", "pw", 0.1)
except RuntimeError as e:
    print("  joining then:", e)
print("  left", net.leave(), net.start_ota_network())
boot("the next start is a normal one")
print("  a program that joins a network itself", net.join("Other", "pw", 0.1))
bluetooth()
