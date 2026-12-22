# makerblocks_net.py - the board's Wi-Fi: the network it joins, its name on it and wifi.ini, the file that keeps them.
#
# /wifi.ini is written by the editor's Board settings and may be edited by hand, one key=value a line:
#   ssid="My network"      the network for over-the-air programming
#   password="secret"      readable by anyone who has the board in hand
#   ota_wifi=on            join it at every start and wait for the editor (makerblocks_ws.py)
#   ota_bluetooth=on       Bluetooth programming (ble_serial.py); off keeps the radio free for the program
#   code=12345678          what the editor must know to program the board without a cable
#   name=makerblocks-1a2b  the board's name on the network: makerblocks-1a2b.local
# A value in quotes is a JSON string (spaces at its ends, quotes and other characters survive).
import json
import network
import os
import time

FILE = "/wifi.ini"
_config = None
_joined = None  # the network a program joined last with join()
# Set by makerblocks_update.boot(). A board with one radio at a time (the C3) has too little memory for Wi-Fi and
# Bluetooth: started second, Bluetooth stops the chip, even when Wi-Fi was switched off before.
_one_radio = False
_radio = None  # there: "wifi" or "bluetooth", whichever was started since the last reset
_program = False  # whether the program started Wi-Fi, not only programming without the cable


def _take_wifi(program=True):
    """Called before Wi-Fi is used: refuses it on a board with one radio at a time whose program uses Bluetooth."""
    global _radio, _program
    if _one_radio and _radio == "bluetooth":
        raise RuntimeError(_ONE)
    _radio = "wifi"
    _program = _program or program


def _take_bluetooth():
    """Called before Bluetooth is used. On a board with one radio at a time that is on Wi-Fi only to be programmed, the
    board restarts without Wi-Fi, and the program starts again."""
    global _radio
    if not _one_radio or _radio == "bluetooth":
        return
    if _radio == "wifi":
        if _program:
            raise RuntimeError(_ONE)
        import makerblocks_update

        makerblocks_update.restart_without_wifi()
    _radio = "bluetooth"


_ONE = "This board has memory for Wi-Fi or for Bluetooth, not for both in one program"


def config():
    """wifi.ini as a dict of texts; empty without the file."""
    global _config
    if _config is None:
        _config = {}
        try:
            with open(FILE) as f:
                for line in f:
                    line = line.strip()
                    if not line or line[0] in "#;[" or "=" not in line:
                        continue
                    key, value = line.split("=", 1)
                    value = value.strip()
                    if value[:1] == '"':
                        try:
                            value = json.loads(value)
                        except ValueError:
                            value = value.strip('"')
                    _config[key.strip().lower()] = value
        except OSError:
            pass
    return _config


def save(**changes):
    """Change keys of wifi.ini and write it; None removes a key. Written next to the old file first, so a power cut
    leaves one of the two."""
    c = config()
    before = dict(c)
    for key, value in changes.items():
        if value is None:
            c.pop(key, None)
        else:
            c[key] = str(value)
    if c == before:
        return
    with open(FILE + ".tmp", "w") as f:
        f.write("# Wi-Fi and over-the-air programming, written by MakerBlocks' Board settings\n")
        for key in sorted(c):
            f.write("%s=%s\n" % (key, json.dumps(c[key])))
    try:
        os.remove(FILE)
    except OSError:
        pass
    os.rename(FILE + ".tmp", FILE)


def is_on(key, default=False):
    value = config().get(key)
    return default if value is None else value.lower() in ("on", "yes", "true", "1")


def _id():
    """The last two bytes of the board's Bluetooth address (its Wi-Fi address + 2), so both names end the same."""
    import machine

    n = int.from_bytes(machine.unique_id()[-2:], "big") + 2 & 0xFFFF
    return n >> 8, n & 0xFF


def name():
    """The board's name on the network, without ".local"."""
    return config().get("name") or "makerblocks-%02x%02x" % _id()


def code():
    """The 8 digits the editor proves it knows; made up once and kept in wifi.ini."""
    c = config().get("code")
    if not c:
        c = "%08d" % (int.from_bytes(os.urandom(4), "big") % 100000000)
        save(code=c)
    return c


def station(program=True):
    """The Wi-Fi client, on, with the board's name on it."""
    _take_wifi(program)
    sta = network.WLAN(network.STA_IF)
    if not sta.active():
        network.hostname(name())
        sta.active(True)
    return sta


def begin(ssid, password="", program=True):
    """Start joining a network and return at once."""
    sta = station(program)
    try:
        sta.disconnect()
    except OSError:
        pass
    if password:
        sta.connect(ssid, password)
    else:
        sta.connect(ssid)
    return sta


def join(ssid, password="", timeout=20):
    """Join a Wi-Fi network and wait up to timeout seconds: True when the board is on it."""
    global _joined
    ssid = str(ssid)
    sta = station()
    if not (sta.isconnected() and _current() == ssid):
        begin(ssid, str(password))
        end = time.ticks_add(time.ticks_ms(), int(timeout * 1000))
        while not sta.isconnected():
            if time.ticks_diff(end, time.ticks_ms()) <= 0:
                return False
            time.sleep_ms(50)
    _joined = ssid
    return True


def _current():
    try:
        return network.WLAN(network.STA_IF).config("ssid")
    except (OSError, ValueError):
        return _joined


def leave():
    """Leave the network; the board goes back to the one for over-the-air programming, if it has one."""
    if _one_radio and _radio != "wifi":
        return
    sta = network.WLAN(network.STA_IF)
    if sta.active():
        try:
            sta.disconnect()
        except OSError:
            pass
    start_ota_network()


def connected():
    if _one_radio and _radio != "wifi":
        return False  # only looking would already take the memory Bluetooth needs
    sta = network.WLAN(network.STA_IF)
    return sta.active() and sta.isconnected()


def address():
    """The board's IP address, "" when it is on no network."""
    return network.WLAN(network.STA_IF).ifconfig()[0] if connected() else ""


def start_ota_network():
    """Start joining the network of wifi.ini when over-the-air programming is on; False when it is not."""
    ssid = config().get("ssid")
    if not ssid or not is_on("ota_wifi") or _one_radio and _radio == "bluetooth":
        return False
    begin(ssid, config().get("password", ""), False)
    return True


def hotspot():
    """The board's own network, for a place without Wi-Fi: its name and password (the code)."""
    _take_wifi(False)
    ap = network.WLAN(network.AP_IF)
    ssid = "MakerBlocks-%02X%02X" % _id()
    ap.active(True)
    ap.config(ssid=ssid, password=code(), security=3)  # WPA2
    return ssid, code()


def hotspot_off():
    network.WLAN(network.AP_IF).active(False)


def info():
    """What the editor remembers to find the board again, as a JSON text; the code only while Wi-Fi programming is on."""
    c = config()
    wifi = is_on("ota_wifi")
    return json.dumps({"name": name(), "code": code() if wifi else "", "address": address(), "wifi": wifi,
                       "bluetooth": is_on("ota_bluetooth", not _one_radio), "ssid": c.get("ssid", "")})
