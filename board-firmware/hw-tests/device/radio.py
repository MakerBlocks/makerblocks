# radio suite (the P4 board): Wi-Fi and Bluetooth through its ESP32-C6. No network is joined, nothing is written to the
# board or to the C6, and of what is around only the number is told: no names, no addresses.
import os, time
import bluetooth, network
import makerblocks_c6 as c6
import makerblocks_sd as sd


def R(k, v):
    print("RESULT", k, repr(v))


def timed(f, *a):
    t = time.ticks_ms()
    r = f(*a)
    return r, time.ticks_diff(time.ticks_ms(), t)


try:
    v, ms = timed(c6.version)
    R("chip", (True, "firmware %s, %d ms" % ("%d.%d.%d" % v if any(v) else "older than 1.0.0", ms)))
except OSError as e:
    R("chip", (False, "the ESP32-C6 does not answer: %r" % e))

sta = network.WLAN(network.STA_IF)
ap = network.WLAN(network.AP_IF)
ble = bluetooth.BLE()
heard = [0, 0]


def irq(event, data):
    if event == 5:  # an advertisement
        heard[0] += 1
    elif event == 6:  # the scan is over
        heard[1] += 1


def around():
    """(how many networks, ms); None when nothing is heard, which a quiet place explains too."""
    nets, ms = timed(sta.scan)
    return (True if nets else None), "%d networks, %d ms" % (len(nets), ms)


try:
    sta.active(True)
    R("wifi_scan", around())
    name = "makerblocks-hwtest"
    ap.active(True)
    ap.config(ssid=name, password=os.urandom(6).hex(), security=3)
    ok = ap.active() and ap.config("ssid") == name and ap.ifconfig()[0] != "0.0.0.0"
    R("own_network", (ok, "WPA2, channel %d, %d stations" % (ap.config("channel"), len(ap.status("stations")))))
    R("scan_beside_it", around())

    _, ms = timed(ble.active, True)
    ble.irq(irq)
    ble.gap_advertise(100000, adv_data=b"\x02\x01\x06\x05\xff\xff\xffMB")
    R("bluetooth", (ble.active(), "on and advertising after %d ms" % ms))
    ble.gap_scan(4000, 30000, 30000, True)
    ok, text = around()
    for i in range(50):
        if heard[1]:
            break
        time.sleep_ms(100)
    R("bluetooth_scan", ((True if heard[0] else None) if heard[1] else False, "%d advertisements in 4 s" % heard[0]))
    R("wifi_beside_bluetooth", (ok, text))

    there, ms = timed(sd.ready)
    R("sd_beside_radio", (there or ms < 500, "%s, %d ms" % ("card mounted" if there else "no card", ms)))
    R("scan_after_sd", around())
finally:
    ble.active(False)
    ap.active(False)
    sta.active(False)
R("off", (not (ble.active() or ap.active() or sta.active()), "both"))
_, ms = timed(ble.active, True)
ble.active(False)
R("bluetooth_again", (True, "on after %d ms" % ms))
print("DONE")
