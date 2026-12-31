# led.py - the RGB LED of the ESP32-S3-DevKitC-1 and the Freenove ESP32-S3 WROOM Lite: one WS2812 on GPIO48, or on GPIO38
# (the DevKitC-1 v1.1), which the board setting "led-pin" says: the chip cannot see where the LED is.
#
# Same set/on/off/toggle/value API as the other boards' single-colour LEDs, so set_led() behaves the
# same; color() sets any RGB. use_plain() is for a board with an ordinary LED instead (the XIAO ESP32S3). The strip has one pixel; neopixel (micropython-lib, frozen) writes it
# through machine.bitstream.
import machine

LED_PINS = (48, 38)  # the default first
ON_COLOR = (32, 32, 32)  # a soft white: full brightness on a bare WS2812 is blinding
OFF_COLOR = (0, 0, 0)

_np = None
_state = False
_color = ON_COLOR
_plain = None  # (GPIO, level that lights it) of an ordinary LED


def use_plain(gpio, lit):
    """The board has a one-colour LED on this GPIO, lit while the pin is at `lit`."""
    global _plain
    _plain = (gpio, lit)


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
    c = (int(r) & 0xFF, int(g) & 0xFF, int(b) & 0xFF)
    _state = any(c)
    if _plain:
        machine.Pin(_plain[0], machine.Pin.OUT, value=_plain[1] if _state else 1 - _plain[1])
    else:
        np = _get()
        np[0] = c
        np.write()
    if _state:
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
