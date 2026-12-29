# The micro:bit's `microbit` for the simulator, as in MicroPython for the micro:bit V2 (src/codal_port/modmicrobit.c and the files
# beside it). What sits on the board is asked by name: `_sim.ask` (src/microbit.ts, src/tilt.ts, src/microphone.ts).
import _machine
import _sim
import machine as _own
import math as _math
import sys as _sys
import time as _time

import _microbit_pins as _pins
import audio
from _microbit_display import MicroBitImage as Image, display
from _microbit_pins import (
    pin0, pin1, pin2, pin3, pin4, pin5, pin6, pin7, pin8, pin9, pin10, pin11, pin12, pin13, pin14, pin15, pin16, pin19, pin20,
    pin_logo, pin_speaker, set_volume, speaker, ws2812_write,
)
from audio import MicroBitSound as Sound

_ENODEV = 19


def reset():
    _own.reset()


def sleep(ms):
    ms = int(ms)
    if ms > 0:
        _time.sleep_ms(ms)


def running_time():
    return _time.ticks_ms()


def panic(n=999):
    """The sad face and the number, until the board is restarted."""
    print("panic %d" % n)
    display.show(Image.SAD)
    raise SystemExit


def temperature():
    return _sim.ask("temperature")


def scale(value, from_, to):
    (from_min, from_max), (to_min, to_max) = from_, to
    result = (value - from_min) / (from_max - from_min) * (to_max - to_min) + to_min
    return result if isinstance(to_min, float) or isinstance(to_max, float) else round(result)


class _RunEvery:
    def __init__(self, ms):
        self._ms = ms
        self._timer = _machine.Timer()

    def _call(self, _):
        try:
            self._callback()
        except Exception as error:
            self._timer.deinit()
            _sys.print_exception(error)

    def __call__(self, callback):
        self._callback = callback
        self._timer.init(period=max(1, self._ms), callback=self._call)
        return self


def run_every(callback=None, *, days=0, h=0, min=0, s=0, ms=0):
    every = _RunEvery((((days * 24 + h) * 60 + min) * 60 + s) * 1000 + ms)
    return every if callback is None else every(callback)


class MicroBitButton:
    def __init__(self, pin):
        self._pin = pin
        self._presses = 0
        self._was = False
        _machine.Pin._handlers[pin._id] = (_machine.Pin.IRQ_FALLING, self._pressed, None)
        _sim.watch(pin._id, True, True)

    def _pressed(self, _):
        self._presses += 1
        self._was = True

    def is_pressed(self):
        return _sim.read(self._pin._id) == 0

    def was_pressed(self):
        was, self._was = self._was, False
        return was

    def get_presses(self):
        presses, self._presses = self._presses, 0
        return presses


button_a = MicroBitButton(pin5)
button_b = MicroBitButton(pin11)

_GESTURES = ("", "up", "down", "left", "right", "face up", "face down", "freefall", "3g", "6g", "8g", "shake", "2g")


class MicroBitAccelerometer:
    def __init__(self):
        self._most = 2048
        self._made = []

    def get_values(self):
        return tuple(max(-self._most, min(self._most - 1, int(n))) for n in _sim.ask("acceleration").split())

    def get_x(self):
        return self.get_values()[0]

    def get_y(self):
        return self.get_values()[1]

    def get_z(self):
        return self.get_values()[2]

    def get_strength(self):
        x, y, z = self.get_values()
        return int(_math.sqrt(x * x + y * y + z * z))

    def set_range(self, value):
        self._most = 1024 * (2 if value <= 2 else 4 if value <= 4 else 8)

    def _look(self):
        """Take over the gestures that were made since the last look."""
        now, *made = (int(n) for n in _sim.ask("gestures").split())
        self._made.extend(made)
        return _GESTURES[now]

    def _check(self, name):
        if name not in _GESTURES:
            raise ValueError("invalid gesture")
        return name

    def current_gesture(self):
        return self._look()

    def is_gesture(self, name):
        return self._look() == self._check(name)

    def was_gesture(self, name):
        n = _GESTURES.index(self._check(name))
        self._look()
        was = n in self._past()
        self._states.discard(n)
        self._made = []
        return was

    _states = set()

    def _past(self):
        self._states.update(self._made)
        return self._states

    def get_gestures(self):
        self._look()
        self._past()
        made, self._made = self._made, []
        return tuple(_GESTURES[n] for n in made[:16])


accelerometer = MicroBitAccelerometer()


class MicroBitCompass:
    """It is calibrated from the start: there is nothing to play the game of the lamps with."""

    _is_calibrated = True

    def is_calibrated(self):
        return self._is_calibrated

    def calibrate(self):
        self._is_calibrated = True

    def clear_calibration(self):
        self._is_calibrated = False

    def heading(self):
        self.calibrate()
        return _sim.ask("heading")

    def _field(self):
        return [int(n) for n in _sim.ask("magnetic-field").split()]

    def get_x(self):
        return self._field()[0]

    def get_y(self):
        return self._field()[1]

    def get_z(self):
        return self._field()[2]

    def get_field_strength(self):
        return int(_math.sqrt(sum(n * n for n in self._field())))


compass = MicroBitCompass()


class SoundEvent:
    def __init__(self, name):
        self._name = name

    def __repr__(self):
        return "SoundEvent('%s')" % self._name


SoundEvent.QUIET = SoundEvent("quiet")
SoundEvent.LOUD = SoundEvent("loud")
_EVENTS = (SoundEvent.QUIET, SoundEvent.LOUD)


class MicroBitMicrophone:
    LOUD = SoundEvent.LOUD
    QUIET = SoundEvent.QUIET

    def __init__(self):
        self._now = SoundEvent.QUIET
        self._were = set()
        self._made = []

    def _look(self):
        # its lamp shines while it listens
        _sim.write(_pins.MICROPHONE_LAMP, 1)
        _sim.mode(_pins.MICROPHONE_LAMP, 3)
        for n in _sim.ask("sound-events").split():
            self._now = _EVENTS[int(n)]
            self._were.add(self._now)
            self._made.append(self._now)
        return self._now

    def _check(self, event):
        if event not in _EVENTS:
            raise ValueError("invalid sound")
        return event

    def set_threshold(self, event, value):
        self._look()
        _sim.ask("sound-threshold", _EVENTS.index(self._check(event)), value)

    def sound_level(self):
        self._look()
        return _sim.ask("sound-level")

    def current_event(self):
        return self._look()

    def is_event(self, event):
        return self._look() is self._check(event)

    def was_event(self, event):
        self._look()
        was = self._check(event) in self._were
        self._were.discard(event)
        self._made = []
        return was

    def get_events(self):
        self._look()
        made, self._made = self._made, []
        return tuple(made[:10])


microphone = MicroBitMicrophone()


class MicroBitI2C:
    def __init__(self):
        self.init()

    def init(self, freq=100000, sda=None, scl=None):
        # as in the firmware, the pins stay those of the edge
        for pin in (sda, scl):
            if pin is not None:
                _pins.pin_of(pin)
        self._bus = _machine.I2C(0, scl=19, sda=20)

    def scan(self):
        return self._bus.scan()

    def read(self, addr, n, repeat=False):
        return self._bus.readfrom(addr, n)

    def write(self, addr, buf, repeat=False):
        self._bus.writeto(addr, buf)


i2c = MicroBitI2C()


class MicroBitSPI:
    _bus = None

    def init(self, baudrate=1000000, bits=8, mode=0, *, sclk=None, mosi=None, miso=None):
        pins = [_pins.pin_of(pin) for pin in (sclk or pin13, mosi or pin15, miso or pin14)]
        for pin in pins:
            pin._acquire("spi")
        self._bus = _machine.SPI(1, sck=pins[0]._id, mosi=pins[1]._id, miso=pins[2]._id)

    def _ready(self):
        if not self._bus:
            raise ValueError("SPI not initialised")
        return self._bus

    def write(self, buf):
        self._ready().write(buf)

    def read(self, n, out=0):
        return self._ready().read(n, out)

    def write_readinto(self, out, into):
        if len(out) != len(into):
            raise ValueError("write and read buffers must be the same length")
        self._ready().write_readinto(out, into)


spi = MicroBitSPI()


class MicroBitUART:
    """The serial line: to the computer (what is written is printed) until it is given pins."""

    ODD = 1
    EVEN = 0
    _line = None

    def init(self, baudrate=9600, bits=8, parity=None, stop=1, *, pins=None, tx=None, rx=None):
        if pins is not None:
            tx, rx = pins
        if tx is None and rx is None:
            self._line = None
            return
        tx, rx = (-1 if pin is None else _pins.pin_of(pin)._id for pin in (tx, rx))
        self._line = _machine.UART(1, baudrate, tx=tx, rx=rx)

    def any(self):
        return self._line is not None and self._line.any() > 0

    def read(self, n=-1):
        return self._line and self._line.read(n)

    def readinto(self, buf, n=-1):
        return self._line and self._line.readinto(buf, n)

    def readline(self):
        return self._line and self._line.readline()

    def write(self, buf):
        if self._line:
            return self._line.write(buf)
        print(buf if isinstance(buf, str) else bytes(buf).decode(), end="")
        return len(buf)


uart = MicroBitUART()
