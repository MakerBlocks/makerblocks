# makerblocks_net.py - the board's Wi-Fi: the network it joins, its name on it and wifi.ini, the file that keeps them.
#
# /wifi.ini is written by the editor's Board settings and may be edited by hand, one key=value a line:
#   ssid="My network"      the network for over-the-air programming
#   password="secret"      readable by anyone who has the board in hand
#   ota_wifi=on            join it at every start and wait for the editor (makerblocks_ws.py)
#   ota_bluetooth=on       Bluetooth programming (ble_serial.py); off keeps the radio free for the program
#   code=K7MR4X            what the editor must know to program the board without a cable, over Wi-Fi or Bluetooth
#   ota_code=off           no code: everyone on the network, or near the board, can program it
#   name=makerblocks-1a2b  the board's name on the network: makerblocks-1a2b.local
# A value in quotes is a JSON string (spaces at its ends, quotes and other characters survive).
import hashlib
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
_radio = None  # "wifi" or "bluetooth", whichever was started last since the last reset
# Also by makerblocks_update.boot(). The radio is a chip of its own that takes 2 s to wake (the P4 board's ESP32-C6):
# it sleeps until the program or wifi.ini asks for it.
_radio_sleeps = False
_program = False  # whether the program started Wi-Fi, not only programming without the cable
_bluetooth = ""  # the board's part of its Bluetooth name, "" on a board that is not programmed over Bluetooth
# The code's characters: none that is easily taken for another (0 O Q, 1 I L, 2 Z, 5 S, 6 G, 8 B, U V)
_CODE_CHARS = "34679ACDEFHJKMNPRTWXY"
_CODE_LENGTH = 6
_MAX_WRONG = 5
_LOCK_MS = 60000
_wrong = 0
_locked_at = 0


def _take_wifi(program=True):
    """Called before Wi-Fi is used: refuses it on a board with one radio at a time whose program uses Bluetooth."""
    global _radio, _program
    if _one_radio and _radio == "bluetooth":
        raise RuntimeError(_ONE)
    if _radio_sleeps:
        network.WLAN(network.STA_IF)  # wakes it; when it does not answer this raises, and Wi-Fi counts as off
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


def bluetooth_name():
    """The name the board has over Bluetooth, also while that is off; "" when it cannot be programmed that way."""
    return "MakerBlocks-%s-%02X%02X" % ((_bluetooth,) + _id()) if _bluetooth else ""


def code(make=True):
    """The code the editor proves it knows, "" on a board that asks for none. Made up once (unless make is False) and
    kept in wifi.ini; a board that had 8 digits from an earlier firmware keeps them until use_code()."""
    if not is_on("ota_code", True):
        return ""
    c = config().get("code") or ""
    if not c and make:
        c = "".join([_CODE_CHARS[b % len(_CODE_CHARS)] for b in os.urandom(_CODE_LENGTH)])
        save(code=c)
    return c


def use_code(on=True):
    """The Board settings' choice: ask for a code or not. 8 digits from an earlier firmware give way to a short one."""
    c = config().get("code") or ""
    if on and len(c) == 8 and c.isdigit():
        save(ota_code="on", code=None)
    else:
        save(ota_code="on" if on else "off")


def _hmac(key, message):
    key = key + bytes(64 - len(key))
    inner = hashlib.sha256(bytes(b ^ 0x36 for b in key) + message).digest()
    return hashlib.sha256(bytes(b ^ 0x5C for b in key) + inner).digest()


def _refuses():
    """Whether too many wrong answers came: for a minute after the last one, none is looked at."""
    return _wrong >= _MAX_WRONG and time.ticks_diff(time.ticks_ms(), _locked_at) < _LOCK_MS


def _proves(nonce, answer):
    """Whether an editor's answer to the nonce shows that it knows the code: the HMAC-SHA256 of the nonce with the
    code as the key, or its first 16 bytes. Right as well when the board asks for no code."""
    global _wrong, _locked_at
    c = code()
    if c:
        if _refuses():
            return False
        if len(answer) < 16 or _hmac(c.encode(), nonce)[:len(answer)] != answer:
            _wrong += 1
            _locked_at = time.ticks_ms()
            return False
    _wrong = 0
    return True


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
    if (_one_radio or _radio_sleeps) and _radio != "wifi":
        return
    sta = network.WLAN(network.STA_IF)
    if sta.active():
        try:
            sta.disconnect()
        except OSError:
            pass
    start_ota_network()


def connected():
    if (_one_radio or _radio_sleeps) and _radio != "wifi":
        return False  # only looking would already take the memory Bluetooth needs, or wake the radio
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
    """Start the board's own network, for a place without Wi-Fi: its name and password (hotspot_login())."""
    _take_wifi(False)
    ap = network.WLAN(network.AP_IF)
    ssid, password = hotspot_login()
    ap.active(True)
    if password:
        ap.config(ssid=ssid, password=password, security=3)  # WPA2
    else:
        ap.config(ssid=ssid, security=0)
    return ssid, password


def hotspot_login():
    """The name and password of the board's own network. A password has at least 8 characters, so a short code gets
    "MAKE" in front; a board without a code has an open network."""
    c = code()
    return "MakerBlocks-%02X%02X" % _id(), c if not c or len(c) >= 8 else "MAKE" + c


def hotspot_off():
    network.WLAN(network.AP_IF).active(False)


def info():
    """What the editor shows and remembers to find the board again, as a JSON text: also the names it will have once
    Wi-Fi or Bluetooth programming is switched on, since a board may have no screen that tells them."""
    return json.dumps({"name": name(), "code": code(), "address": address(), "wifi": is_on("ota_wifi"),
                       "bluetooth": is_on("ota_bluetooth", not (_one_radio or _radio_sleeps)),
                       "bluetoothName": bluetooth_name(),
                       "ssid": config().get("ssid", ""), "hotspot": hotspot_login()})
