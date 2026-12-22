# WS2812 / NeoPixel chains on pins of any board with pins (pack c3-header-neopixel), over the firmware's built-in
# `neopixel` module: one Strip per chain, numbered in the blocks (`_pixels_1 = pixels.Strip(7, 12)`). On the MakerBlocks ESP32 firmware a pin is the board's pin id or silk name
# (makerblocks.pin_gpio); on the micro:bit it is the pin number (P0 = 0). Uploaded with the program: to
# /lib/pixels.py, or next to main.py on the micro:bit.
import neopixel


def _pin(pin):
    """The pin object neopixel.NeoPixel takes on this board."""
    try:
        from makerblocks import pin_gpio
    except ImportError:
        pin_gpio = None
    if pin_gpio is not None:
        import machine

        # low: the line goes back to this level after each send, and the LEDs take their colours while it is low
        return machine.Pin(pin_gpio(pin), machine.Pin.OUT, value=0)
    try:
        import microbit
    except ImportError:
        import machine

        return machine.Pin(int(pin), machine.Pin.OUT, value=0)
    found = getattr(microbit, "pin%d" % int(pin), None)
    if found is None:
        raise ValueError("no pin P%d" % int(pin))
    return found


def _rgb(color):
    color = int(color)
    return ((color >> 16) & 0xFF, (color >> 8) & 0xFF, color & 0xFF)


def _send(np):
    # MicroPython's neopixel sends with write(); the micro:bit's sends with show().
    send = getattr(np, "show", None) or np.write
    send()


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


class Strip:
    """One chain of LEDs on one pin; cleared when made."""

    def __init__(self, pin, count):
        self._count = int(count)
        self._np = neopixel.NeoPixel(_pin(pin), self._count)
        self._brightness = 255
        self.clear()

    def _scaled(self, rgb):
        return tuple(c * self._brightness // 255 for c in rgb)

    def set(self, index, color):
        index = int(index)
        if 0 <= index < self._count:
            self._np[index] = self._scaled(_rgb(color))

    def fill(self, color):
        rgb = self._scaled(_rgb(color))
        for i in range(self._count):
            self._np[i] = rgb

    def show(self):
        _send(self._np)

    def clear(self):
        self.fill(0)
        self.show()

    def brightness(self, percent):
        self._brightness = min(255, max(0, int(float(percent) * 255 / 100)))

    def count(self):
        return self._count

    def rainbow(self, offset=0):
        for i in range(self._count):
            self._np[i] = self._scaled(_rgb(px_wheel((i * 256 // max(1, self._count) + int(offset)) & 0xFF)))
        _send(self._np)

    def shift(self, steps=1):
        if self._count == 0:
            return
        steps = int(steps) % self._count
        pixels = [self._np[i] for i in range(self._count)]
        for i in range(self._count):
            self._np[(i + steps) % self._count] = pixels[i]
        _send(self._np)


# One strip without a number, for programs written before strips were numbered.
_default = None


def _strip():
    if _default is None:
        raise RuntimeError("use the 'set up NeoPixel strip' block first")
    return _default


def px_init(pin, count):
    global _default
    _default = Strip(pin, count)


def px_set(index, color):
    _strip().set(index, color)


def px_fill(color):
    _strip().fill(color)


def px_show():
    _strip().show()


def px_clear():
    _strip().clear()


def px_brightness(percent):
    _strip().brightness(percent)


def px_count():
    return _default.count() if _default is not None else 0


def px_rainbow(offset=0):
    _strip().rainbow(offset)


def px_shift(steps=1):
    _strip().shift(steps)
