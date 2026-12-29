# The micro:bit's pictures and its 5 x 5 lamps: Image and display, as in its MicroPython (src/codal_port/microbit_image.c,
# microbit_display.c and drv_display.c).
import _machine
import _sim
import time

import _microbit_pins as _pins
from _microbit_data import FONT, IMAGES

_SIZE = 5
_font = bytes(int(FONT[i : i + 2], 16) for i in range(0, len(FONT), 2))


def _letter(char):
    """The five rows of a letter."""
    n = ord(char) - 32
    if not 0 <= n < len(_font) // 5:
        n = ord("?") - 32
    return _font[n * 5 : n * 5 + 5]


class MicroBitImage:
    def __init__(self, *args):
        self._fixed = False
        if len(args) > 3:
            raise TypeError("function expected at most 3 arguments, got %d" % len(args))
        if len(args) == 0:
            self._make(_SIZE, _SIZE)
        elif len(args) == 1:
            if not isinstance(args[0], str):
                raise TypeError("Image(s) takes a string")
            if len(args[0]) == 1:
                self._make(_SIZE, _SIZE)
                self._write(args[0])
            else:
                self._parse(args[0])
        else:
            w, h = args[:2]
            if len(args) == 3:
                data = bytes(args[2])
                if w < 0 or h < 0 or w * h != len(data):
                    raise ValueError("image data is incorrect size")
                self._make(w, h, bytearray(min(9, n) for n in data))
            else:
                self._make(w, h)

    def _make(self, w, h, lamps=None):
        self._w = w
        self._h = h
        self._lamps = lamps if lamps is not None else bytearray(w * h)

    def _write(self, char):
        for y, row in enumerate(_letter(char)):
            for x in range(5):
                self._lamps[y * 5 + x] = 9 * (row >> (4 - x) & 1)

    def _parse(self, text):
        rows = [[]]
        for c in text:
            if c in "\n:":
                rows.append([])
            elif c == " ":
                rows[-1].append(0)
            elif c <= "9":
                rows[-1].append(ord(c) & 15)
            else:
                raise ValueError("unexpected character in Image definition")
        if not rows[-1]:
            rows.pop()
        w = max(len(row) for row in rows) if rows else 0
        self._make(w, len(rows), bytearray(n for row in rows for n in row + [0] * (w - len(row))))

    def width(self):
        return self._w

    def height(self):
        return self._h

    def _at(self, x, y):
        if x < 0 or y < 0:
            raise ValueError("index cannot be negative")
        if x >= self._w or y >= self._h:
            raise ValueError("index too large")
        return y * self._w + x

    def get_pixel(self, x, y):
        return self._lamps[self._at(x, y)]

    def _change(self):
        if self._fixed:
            raise TypeError("image cannot be modified (try copying first)")

    def set_pixel(self, x, y, value):
        self._change()
        if x < 0 or y < 0:
            raise ValueError("index cannot be negative")
        if not 0 <= value <= 9:
            raise ValueError("brightness out of bounds")
        self._lamps[self._at(x, y)] = value

    def fill(self, value):
        self._change()
        if not 0 <= value <= 9:
            raise ValueError("brightness out of bounds")
        for i in range(len(self._lamps)):
            self._lamps[i] = value

    def blit(self, src, x, y, w, h, *to):
        self._change()
        if not isinstance(src, MicroBitImage):
            raise TypeError("expecting an image")
        if len(to) == 1:
            raise TypeError("must specify both offsets")
        if w < 0 or h < 0:
            raise ValueError("size cannot be negative")
        self._blit(src, x, y, w, h, *(to or (0, 0)))

    def _blit(self, src, x, y, w, h, xdest, ydest):
        old = bytes(src._lamps)
        for row in range(h):
            for column in range(w):
                tx, ty = xdest + column, ydest + row
                if 0 <= tx < self._w and 0 <= ty < self._h:
                    fx, fy = x + column, y + row
                    is_in = 0 <= fx < src._w and 0 <= fy < src._h
                    self._lamps[ty * self._w + tx] = old[fy * src._w + fx] if is_in else 0

    def crop(self, x, y, w, h):
        image = MicroBitImage(max(0, w), max(0, h))
        image._blit(self, x, y, image._w, image._h, 0, 0)
        return image

    def _shift(self, x, y):
        image = MicroBitImage(self._w, self._h)
        image._blit(self, x, y, self._w, self._h, 0, 0)
        return image

    def shift_left(self, n):
        return self._shift(n, 0)

    def shift_right(self, n):
        return self._shift(-n, 0)

    def shift_up(self, n):
        return self._shift(0, n)

    def shift_down(self, n):
        return self._shift(0, -n)

    def _each(self, f):
        return MicroBitImage(self._w, self._h, bytes(min(9, max(0, f(i))) for i in range(len(self._lamps))))

    def copy(self):
        return self._each(lambda i: self._lamps[i])

    def invert(self):
        return self._each(lambda i: 9 - self._lamps[i])

    def _with(self, other, sign):
        if not isinstance(other, MicroBitImage):
            raise TypeError("unsupported types for %s" % ("__add__" if sign > 0 else "__sub__"))
        if other._w != self._w or other._h != self._h:
            raise ValueError("images must be the same size")
        return self._each(lambda i: self._lamps[i] + sign * other._lamps[i])

    def __add__(self, other):
        return self._with(other, 1)

    def __sub__(self, other):
        return self._with(other, -1)

    def __mul__(self, n):
        if n < 0:
            raise ValueError("brightness multiplier must not be negative")
        return self._each(lambda i: int(self._lamps[i] * n + 0.5))

    def __truediv__(self, n):
        return self * (1 / n)

    def _rows(self):
        return ["".join(str(n) for n in self._lamps[y * self._w : (y + 1) * self._w]) + ":" for y in range(self._h)]

    def __repr__(self):
        return "Image('%s')" % "".join(self._rows())

    def __str__(self):
        return "Image(\n    '%s'\n)" % "'\n    '".join(self._rows())


def _picture(lamps):
    image = MicroBitImage(5, 5, bytes(9 * int(c) for c in lamps))
    image._fixed = True
    return image


for _name, _lamps in IMAGES.items():
    setattr(MicroBitImage, _name, _picture(_lamps))
MicroBitImage.ALL_CLOCKS = tuple(getattr(MicroBitImage, "CLOCK%d" % (n or 12)) for n in range(12))
MicroBitImage.ALL_ARROWS = tuple(getattr(MicroBitImage, "ARROW_" + n) for n in ("N", "NE", "E", "SE", "S", "SW", "W", "NW"))


def _scrolling(text, monospace):
    """A text that comes in from the right, picture by picture."""
    image = MicroBitImage()
    lamps = image._lamps
    for i, char in enumerate(text + " "):
        rows = _letter(char) if i < len(text) else bytes(5)
        used = rows[0] | rows[1] | rows[2] | rows[3] | rows[4]
        # a letter's empty columns at its right, but not the middle one, and one at its left are left out
        last = 4 if monospace or used & 1 or i == len(text) else 3 if used & 2 else 2
        first = 1 if i == len(text) or (i > 0 and not monospace and not used & 16) else 0
        columns = list(range(first, last + 1)) + ([] if i == len(text) else [None])
        for x in columns:
            for y in range(5):
                at = y * 5
                lamps[at : at + 4] = lamps[at + 1 : at + 5]
                lamps[at + 4] = 0 if x is None else 9 * (rows[y] >> (4 - x) & 1)
            yield image


class MicroBitDisplay:
    def __init__(self):
        self._lamps = bytearray(25)
        self._is_on = True
        self._pictures = None
        self._timer = _machine.Timer()

    def _send(self):
        _sim.ask("lamps", "".join(str(n) for n in self._lamps) if self._is_on else "")

    def _put(self, image):
        if isinstance(image, str) and len(image) == 1:
            image = MicroBitImage(image)
        if not isinstance(image, MicroBitImage):
            raise TypeError("not an image")
        for i in range(25):
            x, y = i % 5, i // 5
            self._lamps[i] = image._lamps[y * image._w + x] if x < image._w and y < image._h else 0
        self._send()

    def _stop(self):
        self._pictures = None
        self._timer.deinit()

    def _step(self, _=None):
        """The next picture; the end after the last one."""
        pictures, clear, loop = self._pictures
        try:
            image = next(pictures)
        except StopIteration:
            if loop:
                pictures = loop()
                self._pictures = (pictures, clear, loop)
                image = next(pictures, None)
                if image is None:
                    return self._stop()
            elif clear:
                image = MicroBitImage()
                self._pictures = (pictures, False, None)
            else:
                return self._stop()
        try:
            self._put(image)
        except TypeError:
            self._stop()
            raise

    def _animate(self, make, delay, clear, wait, loop):
        self._pictures = (make(), clear, make if loop else None)
        self._step()
        if not wait:
            self._timer.init(period=max(1, delay), callback=self._step)
            return
        while self._pictures:
            time.sleep_ms(delay)
            if self._pictures:
                self._step()

    def show(self, image, delay=400, *, clear=False, wait=True, loop=False):
        self._stop()
        if isinstance(image, (int, float)):
            image = str(image)
        if image == "":
            return
        if isinstance(image, MicroBitImage) or (isinstance(image, str) and len(image) == 1):
            if not clear and not loop:
                self._put(image)
                return
            image = (image,)
        self._animate(lambda: iter(image), delay, clear, wait, loop)

    def scroll(self, text, delay=150, *, wait=True, monospace=False, loop=False):
        self._stop()
        if isinstance(text, (int, float)):
            text = str(text)
        if not isinstance(text, str):
            raise TypeError("can't convert '%s' object to str implicitly" % type(text).__name__)
        self._animate(lambda: _scrolling(text, monospace), delay, False, wait, loop)

    def clear(self):
        self._stop()
        self._put(MicroBitImage())

    def _at(self, x, y):
        if not (0 <= x < 5 and 0 <= y < 5):
            raise ValueError("index out of bounds")
        return y * 5 + x

    def set_pixel(self, x, y, value):
        at = self._at(x, y)
        if not 0 <= value <= 9:
            raise ValueError("brightness out of bounds")
        self._lamps[at] = value
        self._send()

    def get_pixel(self, x, y):
        return self._lamps[self._at(x, y)]

    def on(self):
        for pin in (_pins.pin3, _pins.pin4, _pins.pin6, _pins.pin7, _pins.pin10):
            pin._acquire("display")
            _sim.mode(pin._id, 1)
        self._is_on = True
        self._send()

    def off(self):
        self._is_on = False
        for pin in (_pins.pin3, _pins.pin4, _pins.pin6, _pins.pin7, _pins.pin10):
            pin._mode = "unused"
        self._send()

    def is_on(self):
        return self._is_on

    def read_light_level(self):
        return _sim.ask("light")


display = MicroBitDisplay()
