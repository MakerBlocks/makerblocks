# lamp.py - the AI Dog's lamp: four WS2812 colour LEDs in a row on GPIO8 (the status LED on GPIO48 is led.py's).
import machine

LAMP_PIN = 8
COUNT = 4

_np = None


def _get():
    global _np
    if _np is None:
        import neopixel

        _np = neopixel.NeoPixel(machine.Pin(LAMP_PIN, machine.Pin.OUT), COUNT)
    return _np


def color(rgb, which=0):
    """Give one light (1..4) or all (0) a colour 0xRRGGBB; 0 is off."""
    which = int(which)
    if not 0 <= which <= COUNT:
        raise ValueError("light must be 1 to %d, or 0 for all, got %d" % (COUNT, which))
    rgb = int(rgb)
    value = (rgb >> 16 & 0xFF, rgb >> 8 & 0xFF, rgb & 0xFF)
    np = _get()
    if which:
        np[which - 1] = value
    else:
        np.fill(value)
    np.write()
