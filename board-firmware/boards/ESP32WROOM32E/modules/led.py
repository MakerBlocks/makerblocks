# led.py - the LED of the boards with an ESP32-WROOM-32E module. They differ, and the chip cannot see which it is on, so the board
# setting "led-pin" says: "16" a WS2812 RGB LED on GPIO16 (the default), "2" an ordinary one on GPIO2 that is lit while the pin is
# high, "none" for a board without (Espressif's DevKitC V4): both pins are then left alone.
#
# The same set/on/off/toggle/value/color API as the other boards' led.py.
import machine

RGB_PIN = 16
PLAIN_PIN = 2
ON_COLOR = (32, 32, 32)  # a soft white: full brightness on a bare WS2812 is blinding
OFF_COLOR = (0, 0, 0)

_np = None
_state = False
_color = ON_COLOR


def pin():
    """The LED's GPIO, or None on a board without one."""
    import makerblocks_settings

    return {"none": None, "2": PLAIN_PIN}.get(makerblocks_settings.get("led-pin", ""), RGB_PIN)


def color(r, g, b):
    """Light the LED in an RGB colour (0..255 each); (0, 0, 0) switches it off."""
    global _np, _state, _color
    c = (int(r) & 0xFF, int(g) & 0xFF, int(b) & 0xFF)
    gpio = pin()
    _state = any(c) and gpio is not None
    if gpio == PLAIN_PIN:
        machine.Pin(gpio, machine.Pin.OUT, value=int(_state))
    elif gpio is not None:
        if _np is None:
            import neopixel

            _np = neopixel.NeoPixel(machine.Pin(gpio, machine.Pin.OUT), 1)
        _np[0] = c
        _np.write()
    if any(c):
        _color = c
    return c


def set(on):
    """Set the LED; accepts 0/1 or True/False. Returns the new state."""
    color(*(_color if on else OFF_COLOR))
    return _state


def on():
    return set(True)


def off():
    return set(False)


def toggle():
    return set(not _state)


def value():
    return _state
