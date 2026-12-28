# led.py - the RGB LED of the ESP32-S3-DevKitC-1 and the Freenove ESP32-S3 WROOM Lite: one WS2812 on GPIO48, or on GPIO38
# (the DevKitC-1 v1.1), which the board setting "led-pin" says: the chip cannot see where the LED is.
#
# Same set/on/off/toggle/value API as the other boards' single-colour LEDs, so set_led() behaves the
# same; color() sets any RGB. The strip has one pixel; neopixel (micropython-lib, frozen) writes it
# through machine.bitstream.
import machine

LED_PINS = (48, 38)  # the default first
ON_COLOR = (32, 32, 32)  # a soft white: full brightness on a bare WS2812 is blinding
OFF_COLOR = (0, 0, 0)

_np = None
_state = False
_color = ON_COLOR


def pin():
    """The LED's GPIO: 48 unless the board setting says 38."""
    import makerblocks_settings

    try:
        g = int(makerblocks_settings.get("led-pin", LED_PINS[0]))
    except ValueError:
        g = LED_PINS[0]
    return g if g in LED_PINS else LED_PINS[0]


def _get():
    global _np
    if _np is None:
        import neopixel

        _np = neopixel.NeoPixel(machine.Pin(pin(), machine.Pin.OUT), 1)
    return _np


def color(r, g, b):
    """Light the LED in an RGB colour (0..255 each); (0, 0, 0) switches it off."""
    global _state, _color
    np = _get()
    np[0] = (int(r) & 0xFF, int(g) & 0xFF, int(b) & 0xFF)
    np.write()
    _state = any(np[0])
    if _state:
        _color = np[0]
    return np[0]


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
