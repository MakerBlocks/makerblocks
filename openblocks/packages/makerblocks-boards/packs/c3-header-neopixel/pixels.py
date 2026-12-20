# WS2812 / NeoPixel chains on a pin of any board with pins (pack c3-header-neopixel), over the firmware's built-in
# `neopixel` module. On the MakerBlocks ESP32 firmware a pin is the board's pin id or silk name
# (makerblocks.pin_gpio); on the micro:bit it is the pin number (P0 = 0). Uploaded with the program: to
# /lib/pixels.py, or next to main.py on the micro:bit.
import neopixel

_np = None
_count = 0
_brightness = 255


def _pin(pin):
    """The pin object neopixel.NeoPixel takes on this board."""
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


def _rgb(color):
    color = int(color)
    return ((color >> 16) & 0xFF, (color >> 8) & 0xFF, color & 0xFF)


def _scaled(rgb):
    return tuple(c * _brightness // 255 for c in rgb)


def _send(np):
    # MicroPython's neopixel sends with write(); the micro:bit's sends with show().
    send = getattr(np, "show", None) or np.write
    send()


def px_init(pin, count):
    global _np, _count
    _count = int(count)
    _np = neopixel.NeoPixel(_pin(pin), _count)
    px_clear()


def _strip():
    if _np is None:
        raise RuntimeError("use the 'NeoPixels on pin' block first")
    return _np


def px_set(index, color):
    np = _strip()
    index = int(index)
    if 0 <= index < _count:
        np[index] = _scaled(_rgb(color))


def px_fill(color):
    np = _strip()
    rgb = _scaled(_rgb(color))
    for i in range(_count):
        np[i] = rgb


def px_show():
    _send(_strip())


def px_clear():
    px_fill(0)
    px_show()


def px_brightness(percent):
    global _brightness
    _brightness = min(255, max(0, int(float(percent) * 255 / 100)))


def px_count():
    return _count


def px_wheel(pos):
    """A colour of the rainbow, pos 0..255, as 0xRRGGBB."""
    pos = int(pos) & 0xFF
    if pos < 85:
        r, g, b = 255 - pos * 3, pos * 3, 0
    elif pos < 170:
        pos -= 85
        r, g, b = 0, 255 - pos * 3, pos * 3
    else:
        pos -= 170
        r, g, b = pos * 3, 0, 255 - pos * 3
    return (r << 16) | (g << 8) | b


def px_rainbow(offset=0):
    np = _strip()
    for i in range(_count):
        np[i] = _scaled(_rgb(px_wheel((i * 256 // max(1, _count) + int(offset)) & 0xFF)))
    _send(np)


def px_shift(steps=1):
    np = _strip()
    if _count == 0:
        return
    steps = int(steps) % _count
    pixels = [np[i] for i in range(_count)]
    for i in range(_count):
        np[(i + steps) % _count] = pixels[i]
    _send(np)
