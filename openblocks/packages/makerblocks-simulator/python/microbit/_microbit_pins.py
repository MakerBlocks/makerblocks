# The pins of the micro:bit's edge, and where its sound goes. They behave as in its MicroPython (src/codal_port/microbit_pin.c and
# microbit_pinmode.c). The pretend hardware counts the pins as they are printed; what has no pin at the edge has a number of its own.
import _machine
import _sim
from binascii import hexlify

_LOGO = 30
_SPEAKER = 31
MICROPHONE_LAMP = 28

# what a pin is used for by the board itself: no other use until that ends
_KEPT = ("display", "button", "i2c", "spi")
_SOUNDS = ("music", "audio")

# the pull resistors by the micro:bit's numbers (up, down, none) in those of the pretend hardware
_PULLS = (2, 1, 0)

# whether a sound comes from it, set by music.py and audio.py
is_sounding = []


class _Pin:
    _allowed = ()

    def __init__(self, number, id, mode="unused"):
        self._number = number
        self._id = id
        self._mode = mode
        self._pull = 1
        self._period = 20000
        self._duty = None

    def _acquire(self, mode):
        """Use the pin for something else; False when it is used for that already."""
        now = self._mode
        if now == mode or (now == "button" and mode == "read_digital"):
            return False
        if now in _KEPT or (now in _SOUNDS and any(f() for f in is_sounding)):
            raise ValueError("Pin %d in %s mode" % (self._number, now))
        if now in _SOUNDS:
            free_sound_pin()
        if now == "write_analog":
            self._duty = None
            _sim.pwm(self._id, 0, 0)
        self._mode = mode
        return True

    def get_mode(self):
        return self._mode


class MicroBitDigitalPin(_Pin):
    PULL_UP = 0
    PULL_DOWN = 1
    NO_PULL = 2

    def write_digital(self, value):
        if value >> 1:
            raise ValueError("value must be 0 or 1")
        self._acquire("write_digital")
        _sim.write(self._id, value)
        _sim.mode(self._id, 3)

    def read_digital(self):
        if self._acquire("read_digital"):
            _sim.mode(self._id, 1)
            _sim.pull(self._id, _PULLS[self._pull])
        return _sim.read(self._id)

    def set_pull(self, value):
        self._acquire("read_digital")
        self._pull = value
        _sim.mode(self._id, 1)
        _sim.pull(self._id, _PULLS[value])

    def get_pull(self):
        if self._mode not in ("read_digital", "button"):
            raise ValueError("Pin %d in %s mode" % (self._number, self._mode))
        return self._pull

    def write_analog(self, value):
        value = int(value + 0.5) if isinstance(value, float) else value
        if not 0 <= value <= 1023:
            raise ValueError("value must be between 0 and 1023")
        self._acquire("write_analog")
        self._duty = value
        self._train()
        if value == 0:
            self._acquire("unused")
            _sim.write(self._id, 0)
            _sim.mode(self._id, 3)

    def _train(self):
        _sim.pwm(self._id, 1000000 / self._period, self._duty * 65535 // 1023)

    def set_analog_period(self, period):
        self.set_analog_period_microseconds(period * 1000)

    def set_analog_period_microseconds(self, period):
        if period < 1:
            raise ValueError("invalid period")
        self._period = period
        if self._duty is not None:
            self._train()

    def get_analog_period_microseconds(self):
        return -1 if self._duty is None else self._period


class MicroBitAnalogDigitalPin(MicroBitDigitalPin):
    def read_analog(self):
        self._acquire("unused")
        _sim.mode(self._id, 1)
        _sim.pull(self._id, 0)
        return _sim.analog(self._id) >> 6


class _Touch:
    RESISTIVE = 0
    CAPACITIVE = 1

    def is_touched(self):
        if self._mode not in ("touch", "button"):
            self._acquire("touch")
            _sim.mode(self._id, 1)
            _sim.pull(self._id, 0)
        return _sim.touched(self._id, self._feels == 1)

    def set_touch_mode(self, value):
        self._feels = value
        self.is_touched()


class MicroBitTouchPin(MicroBitAnalogDigitalPin, _Touch):
    _feels = 0


class MicroBitTouchOnlyPin(_Pin, _Touch):
    _feels = 1


pin0, pin1, pin2 = (MicroBitTouchPin(n, n) for n in (0, 1, 2))
pin3, pin4, pin10 = (MicroBitAnalogDigitalPin(n, n, "display") for n in (3, 4, 10))
pin5, pin11 = (MicroBitDigitalPin(n, n, "button") for n in (5, 11))
pin6, pin7 = (MicroBitDigitalPin(n, n, "display") for n in (6, 7))
pin8, pin9, pin12, pin13, pin14, pin15, pin16 = (MicroBitDigitalPin(n, n) for n in (8, 9, 12, 13, 14, 15, 16))
pin19, pin20 = (MicroBitDigitalPin(n, n, "i2c") for n in (19, 20))
pin_logo = MicroBitTouchOnlyPin(30, _LOGO)
pin_speaker = MicroBitDigitalPin(31, _SPEAKER)

for _button in (pin5, pin11):
    # the board has a resistor to 3.3 V at each button
    _button._pull = 0
    _sim.mode(_button._id, 1)
    _sim.pull(_button._id, 2)


def pin_of(pin):
    if not isinstance(pin, _Pin):
        raise TypeError("expecting a pin")
    return pin


def ws2812_write(pin, buf, bpp=3):
    _sim.pixels(pin_of(pin)._id, bpp, hexlify(buf).decode())


# Sound: it goes to the speaker, unless that is off, and to one pin.
_routed = None
_is_loud = True
volume = 255
# called when it goes somewhere else, or is louder
on_change = []


def outputs():
    """The numbers of the pins that a sound goes to."""
    return ([_SPEAKER] if _is_loud else []) + ([_routed._id] if _routed else [])


def _changed(change):
    before = outputs()
    change()
    for id in before:
        if id not in outputs():
            _sim.pwm(id, 0, 0)
    for f in on_change:
        f()


def _route(pin):
    global _routed
    _routed = pin


def _set_loud(is_on):
    global _is_loud
    _is_loud = is_on


def _set_volume(value):
    global volume
    volume = value


def select_sound_pin(pin, mode):
    if pin is pin_speaker:
        raise ValueError("pin_speaker not allowed")
    if pin is not None:
        pin_of(pin)
    if pin is not _routed:
        old = _routed
        if pin is not None:
            pin._acquire(mode)
        _changed(lambda: _route(pin))
        if old:
            old._mode = "unused"
    elif pin is not None:
        pin._mode = mode


def free_sound_pin():
    if _routed:
        _routed._mode = "unused"
        _changed(lambda: _route(None))


def set_volume(value):
    _changed(lambda: _set_volume(min(255, max(0, value))))


class MicroBitSpeaker:
    def on(self):
        _changed(lambda: _set_loud(True))

    def off(self):
        _changed(lambda: _set_loud(False))


speaker = MicroBitSpeaker()
