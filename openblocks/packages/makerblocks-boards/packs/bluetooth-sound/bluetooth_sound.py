# bluetooth_sound: Bluetooth speakers and headsets through the MakerBlocks Bluetooth adapter, an ESP32 with the firmware in
# bluetooth-adapter/. The commands go over a UART, one a line, and so do the answers. The sound itself goes over I2S: to
# this board the adapter is an amplifier, with the driver of the Speaker pack.
import time

import makerblocks
import makerblocks_i2s

ANSWER_MS = 1500
CONNECT_MS = 12000
TRIES = 3  # a speaker that was just switched off or lost the connection refuses the first ones
BUTTONS = {"play": "play", "pause": "play", "stop": "play", "next": "next", "previous": "previous"}

_uart = None
_part = b""
_devices = []  # the names of the last search
_connected = ""
_ready = False
_over = None  # how the last connection attempt ended: True, False, "unknown", or None while it goes on
_searched = False
_alive = False
_pressed = []


def setup(n, tx, rx, lrc, bclk, din):
    """The adapter on UART #n, and as output #n of the Sound blocks. RX goes to its pin 32, TX to 33, LRC to 25, BCLK to 26 and
    DIN to 27."""
    global _uart, _part, _alive, _connected, _ready
    makerblocks_i2s.setup(n, din, bclk, lrc, "bluetooth")
    _uart = makerblocks.enable_uart(n, tx, rx, 115200)
    _part = b""
    _alive = _ready = False
    _connected = ""
    _pressed.clear()
    until = time.ticks_add(time.ticks_ms(), 4 * ANSWER_MS)  # it may still be starting
    while not _alive:
        if time.ticks_diff(until, time.ticks_ms()) <= 0:
            raise RuntimeError("the Bluetooth adapter does not answer: check its power and the wires between TX and RX")
        _send("")  # ends what noise on the wire may have begun
        _send("state")
        _wait(lambda: _alive, 500)
    _wait(lambda: _ready, 100)  # it may be connected from before


def _send(line):
    if _uart is None:
        raise ValueError('put a "set up Bluetooth adapter" block first')
    _uart.write(line.encode() + b"\n")


def _heard(line):
    global _connected, _ready, _over, _searched, _alive
    word, _, rest = line.partition(" ")
    if word == "state":
        _alive = True
        _ready = False  # when a device is connected, "connected" and "ready" follow
        _connected = ""
    elif word == "bluetooth-adapter":  # it (re)started
        _alive = True
        if " " not in rest:
            _connected = ""
            _ready = False
            _over = False
            _searched = True
    elif word == "found":  # number, kind, signal, address, name
        part = rest.split(" ", 4)
        i = int(part[0]) - 1
        while len(_devices) <= i:
            _devices.append("")
        _devices[i] = part[4] if len(part) > 4 and part[4] else part[3]
    elif word == "searched":
        _searched = True
    elif word == "connected":
        address, _, name = rest.partition(" ")
        _connected = name or address
    elif word == "ready":
        _ready = _over = True
    elif word == "paused":
        _ready = False
    elif word == "disconnected" or line == "failed connect" or word == "busy":
        if word == "disconnected":
            _connected = ""
            _ready = False
        _over = False
        _searched = _searched or word == "busy"
    elif word == "unknown":
        _over = word
    elif line == "failed find":
        _searched = True
    elif word == "button" and rest in BUTTONS and len(_pressed) < 8:
        _pressed.append(BUTTONS[rest])


def _read():
    """Takes in what the adapter has said until now."""
    global _part
    while _uart is not None and _uart.any():
        data = _uart.read(_uart.any())
        if not data:
            break
        lines = (_part + data).split(b"\n")
        _part = lines.pop()[-200:]
        for line in lines:
            try:
                _heard(str(line, "utf-8").strip())
            except (ValueError, IndexError):  # damaged on the way
                pass


def _wait(done, ms):
    until = time.ticks_add(time.ticks_ms(), ms)
    while True:
        _read()
        if done():
            return True
        if time.ticks_diff(until, time.ticks_ms()) <= 0:
            return False
        time.sleep_ms(10)


def search(seconds=10):
    """Look for speakers and headsets in pairing mode; returns how many there are."""
    global _searched
    _read()
    _devices.clear()
    _searched = False
    seconds = max(2, min(60, int(seconds)))
    _send("find %d" % seconds)
    # after the search it asks those without a name for it, a few seconds each
    if not _wait(lambda: _searched, seconds * 1000 + 30000):
        raise RuntimeError("the Bluetooth adapter does not answer")
    return len(_devices)


def count():
    _read()
    return len(_devices)


def device(number):
    """The name of a device the search found, 1 is the first; "" when there is none."""
    _read()
    i = int(number) - 1
    return _devices[i] if 0 <= i < len(_devices) else ""


def connect(name=""):
    """Connect to a device by its name or the beginning of it, and pair with it the first time; "": the one before.
    Returns whether it worked."""
    global _over
    name = str(name).strip()
    for i in range(TRIES):
        _read()
        if _ready and (not name or _connected.lower().startswith(name.lower())):
            return True
        if _connected:
            disconnect()
        _over = None
        _send("connect " + name)
        _wait(lambda: _over is not None, CONNECT_MS)
        if _over == "unknown":  # not found by the search and never paired
            return False
        if _over:
            return True
        time.sleep_ms(1000)
    return False


def disconnect():
    _read()
    _send("disconnect")
    _wait(lambda: not _connected, 4000)


def forget(name=""):
    """Unpair one device, or all of them with ""."""
    _send("forget " + (str(name).strip() or "all"))


def connected():
    _read()
    return _ready


def name():
    """The name of the connected device."""
    _read()
    return _connected if _ready else ""


def volume(percent):
    _send("volume %d" % max(0, min(100, int(percent))))


def pressed(button):
    """For the hat: a button of the headset was pressed since the last look."""
    _read()
    for i, one in enumerate(_pressed):
        if one == button:
            _pressed.pop(i)
            return True
    return False
