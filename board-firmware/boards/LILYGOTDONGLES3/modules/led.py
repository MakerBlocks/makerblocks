# led.py - the RGB LED of the T-Dongle S3: one APA102 (data GPIO40, clock GPIO39).
#
# Same set/on/off/toggle/value/color API as the LCD BOX's WS2812. An APA102 takes its bits with a clock of any speed,
# so two pins driven from here do, and no SPI controller or timer is taken. A frame: 32 zero bits, the LED's 111 and its
# 5-bit brightness, blue, green, red, and 32 one bits.
import machine

DATA_PIN = 40
CLOCK_PIN = 39
BRIGHTNESS = 8  # of 31: the bare LED at full brightness is blinding
ON_COLOR = (255, 255, 255)
OFF_COLOR = (0, 0, 0)

_data = None
_clock = None
_state = False
_color = ON_COLOR


def _write(frame):
    global _data, _clock
    if _data is None:
        _data = machine.Pin(DATA_PIN, machine.Pin.OUT, value=0)
        _clock = machine.Pin(CLOCK_PIN, machine.Pin.OUT, value=0)
    data, clock = _data, _clock
    for byte in frame:
        for bit in (128, 64, 32, 16, 8, 4, 2, 1):
            data.value(1 if byte & bit else 0)
            clock.value(1)
            clock.value(0)


def color(r, g, b):
    """Light the LED in an RGB colour (0..255 each); (0, 0, 0) switches it off."""
    global _state, _color
    c = (int(r) & 0xFF, int(g) & 0xFF, int(b) & 0xFF)
    _write(bytes((0, 0, 0, 0, 0xE0 | BRIGHTNESS, c[2], c[1], c[0], 255, 255, 255, 255)))
    _state = any(c)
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
