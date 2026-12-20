# LED strip driver of the example-led-strip pack: a WS2812 / NeoPixel chain on one pin of the board, over the
# firmware's built-in `neopixel` module. Uploaded with the program (to /lib/ledstrip.py, or next to main.py on the
# micro:bit); the blocks call the functions below.
import neopixel

_strip = None
_count = 0


def _pin(pin):
    """The pin object neopixel.NeoPixel takes: the board's pin id through makerblocks.pin_gpio on the MakerBlocks
    ESP32 firmware, microbit.pinN on the micro:bit, else the pin number as a GPIO number."""
    try:
        from makerblocks import pin_gpio
    except ImportError:
        pin_gpio = None
    if pin_gpio is not None:
        import machine

        return machine.Pin(pin_gpio(pin), machine.Pin.OUT)
    try:
        import microbit
    except ImportError:
        import machine

        return machine.Pin(int(pin), machine.Pin.OUT)
    found = getattr(microbit, "pin%d" % int(pin), None)
    if found is None:
        raise ValueError("no pin P%d" % int(pin))
    return found


def strip_init(pin, count):
    global _strip, _count
    _count = int(count)
    _strip = neopixel.NeoPixel(_pin(pin), _count)
    strip_clear()


def _rgb(color):
    color = int(color)
    return ((color >> 16) & 0xFF, (color >> 8) & 0xFF, color & 0xFF)


def strip_set(index, color):
    if _strip is not None and 0 <= int(index) < _count:
        _strip[int(index)] = _rgb(color)


def strip_fill(color):
    if _strip is not None:
        rgb = _rgb(color)
        for i in range(_count):
            _strip[i] = rgb


def strip_show():
    if _strip is not None:
        # MicroPython's neopixel sends with write(); the micro:bit's sends with show().
        (getattr(_strip, "show", None) or _strip.write)()


def strip_clear():
    strip_fill(0)
    strip_show()


def strip_count():
    return _count
