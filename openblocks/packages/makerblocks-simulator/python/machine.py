# The simulator's `machine`: pins, PWM, analog inputs, I2C and timers of the pretend hardware (src/machine.ts, the module
# `_sim`). What it does not simulate comes from the pretend module of the firmware's tests (_machine_base.py).
import _machine_base as _base
from _machine_base import *

import time

import _sim
from binascii import hexlify, unhexlify


class Pin:
    IN = 1
    OUT = 3
    OPEN_DRAIN = 7
    PULL_UP = 2
    PULL_DOWN = 1
    IRQ_FALLING = 2
    IRQ_RISING = 1
    IRQ_LOW_LEVEL = 4
    IRQ_HIGH_LEVEL = 5
    DRIVE_0 = 0
    DRIVE_1 = 1
    DRIVE_2 = 2
    DRIVE_3 = 3

    _handlers = {}  # GPIO -> (trigger, handler)

    def __init__(self, id, mode=-1, pull=-1, *, value=None, drive=None, hold=None):
        self.id = id.id if isinstance(id, Pin) else int(id)
        self.init(mode, pull, value=value)

    def init(self, mode=-1, pull=-1, *, value=None, drive=None, hold=None):
        if value is not None:
            _sim.write(self.id, 1 if value else 0)
        if mode != -1:
            _sim.mode(self.id, 0 if mode is None else mode)
        if pull != -1:
            _sim.pull(self.id, 0 if pull is None else pull)

    def value(self, v=None):
        if v is None:
            return _sim.read(self.id)
        _sim.write(self.id, 1 if v else 0)

    __call__ = value

    def on(self):
        self.value(1)

    def off(self):
        self.value(0)

    def toggle(self):
        self.value(not self.value())

    def irq(self, handler=None, trigger=IRQ_FALLING | IRQ_RISING, wake=None, hard=False):
        if handler is None:
            Pin._handlers.pop(self.id, None)
        else:
            Pin._handlers[self.id] = (trigger, handler, self)
        _sim.watch(self.id, handler is not None)
        return self

    def __eq__(self, other):
        return isinstance(other, Pin) and other.id == self.id

    def __hash__(self):
        return self.id

    def __repr__(self):
        return "Pin(%d)" % self.id


def _gpio(pin):
    return pin.id if isinstance(pin, Pin) else int(pin)


class PWM:
    def __init__(self, pin, freq=5000, duty_u16=0, duty=None, duty_ns=None, invert=False):
        self._pin = _gpio(pin)
        self._freq = int(freq)
        self._duty = 0
        self.init(freq=freq, duty_u16=duty_u16, duty=duty, duty_ns=duty_ns)

    def init(self, freq=None, duty_u16=None, duty=None, duty_ns=None):
        if freq is not None:
            self._freq = int(freq)
        if duty_ns is not None:
            duty_u16 = duty_ns * self._freq * 65535 // 1000000000
        elif duty is not None:
            duty_u16 = min(65535, duty << 6)
        if duty_u16 is not None:
            if not 0 <= duty_u16 <= 65535:
                raise ValueError("duty_u16 must be from 0 to 65535")
            self._duty = int(duty_u16)
        _sim.pwm(self._pin, self._freq, self._duty)

    def freq(self, value=None):
        if value is None:
            return self._freq
        self.init(freq=value)

    def duty_u16(self, value=None):
        if value is None:
            return self._duty
        self.init(duty_u16=value)

    def duty(self, value=None):
        if value is None:
            return self._duty >> 6
        self.init(duty=value)

    def duty_ns(self, value=None):
        if value is None:
            return self._duty * 1000000000 // 65535 // self._freq
        self.init(duty_ns=value)

    def deinit(self):
        _sim.pwm(self._pin, 0, 0)


class ADC:
    ATTN_0DB = 0
    ATTN_2_5DB = 1
    ATTN_6DB = 2
    ATTN_11DB = 3
    WIDTH_12BIT = 12

    def __init__(self, pin, atten=3, **kwargs):
        self._pin = _gpio(pin)

    def init(self, **kwargs):
        pass

    def atten(self, value):
        pass

    def width(self, value):
        pass

    def read_u16(self):
        return _sim.analog(self._pin)

    def read_uv(self):
        return self.read_u16() * 3300000 // 65535

    def read(self):
        return self.read_u16() >> 4


_ENODEV = 19


class I2C:
    # the pins of each bus until the program gives others
    _buses = {}

    def __init__(self, id=0, scl=None, sda=None, freq=400000, timeout=50000):
        scl, sda = (None if p is None else _gpio(p) for p in (scl, sda))
        old = I2C._buses.get(id, (9, 8))
        self._pins = (old[0] if scl is None else scl, old[1] if sda is None else sda)
        if id != -1:
            I2C._buses[id] = self._pins

    def init(self, scl=None, sda=None, freq=400000):
        self.__init__(-1, self._pins[0] if scl is None else scl, self._pins[1] if sda is None else sda)

    def deinit(self):
        pass

    def scan(self):
        found = _sim.i2c_scan(*self._pins)
        return [int(a) for a in found.split()]

    def writeto(self, addr, buf, stop=True):
        self.writevto(addr, (buf,), stop)
        return len(buf)

    def writevto(self, addr, bufs, stop=True):
        data = b"".join(bytes(b) for b in bufs)
        if not _sim.i2c_write(self._pins[0], self._pins[1], addr, hexlify(data).decode()):
            raise OSError(_ENODEV, "ENODEV")
        return len(bufs) + 1

    def readfrom(self, addr, n, stop=True):
        data = _sim.i2c_read(self._pins[0], self._pins[1], addr, n)
        if data is None:
            raise OSError(_ENODEV, "ENODEV")
        return unhexlify(data)

    def readfrom_into(self, addr, buf, stop=True):
        buf[:] = self.readfrom(addr, len(buf))

    def writeto_mem(self, addr, reg, buf, *, addrsize=8):
        self.writevto(addr, (reg.to_bytes(addrsize // 8, "big"), buf))

    def readfrom_mem(self, addr, reg, n, *, addrsize=8):
        self.writeto(addr, reg.to_bytes(addrsize // 8, "big"), False)
        return self.readfrom(addr, n)

    def readfrom_mem_into(self, addr, reg, buf, *, addrsize=8):
        buf[:] = self.readfrom_mem(addr, reg, len(buf), addrsize=addrsize)


class SoftI2C(I2C):
    def __init__(self, scl, sda, freq=400000, timeout=50000):
        I2C.__init__(self, -1, scl, sda, freq)


class Timer:
    ONE_SHOT = 0
    PERIODIC = 1

    _all = {}  # number -> Timer

    def __init__(self, id=-1, **kwargs):
        self._id = max(Timer._all, default=99) + 1 if id == -1 else id
        self._callback = None
        if kwargs:
            self.init(**kwargs)

    def init(self, *, mode=PERIODIC, freq=-1, period=-1, callback=None, tick_hz=1000, hard=False):
        ms = 1000 / freq if freq > 0 else period * 1000 / tick_hz
        self._callback = callback
        Timer._all[self._id] = self
        _sim.timer(self._id, ms, mode == Timer.PERIODIC)

    def deinit(self):
        Timer._all.pop(self._id, None)
        _sim.timer(self._id, 0, False)


class TouchPad:
    def __init__(self, pin):
        self._pin = _gpio(pin)

    def read(self):
        return _sim.touch(self._pin)

    def config(self, *args):
        pass


def lightsleep(ms=None):
    """Nothing but the time wakes the board up here."""
    if ms is None:
        while True:
            time.sleep_ms(1000)
    time.sleep_ms(ms)


def deepsleep(ms=None):
    lightsleep(ms)
    reset()


def reset():
    _sim.reset()
    raise SystemExit


soft_reset = reset


def _event(code):
    """What the hardware did meanwhile: a watched pin changed (its number, + 1000 when it went up) or a timer ran out
    (2000 + its number)."""
    if code >= 2000:
        timer = Timer._all.get(code - 2000)
        if timer and timer._callback:
            timer._callback(timer)
        return
    rising = code >= 1000
    entry = Pin._handlers.get(code % 1000)
    if entry and entry[0] & (Pin.IRQ_RISING if rising else Pin.IRQ_FALLING):
        entry[1](entry[2])
