# The simulator's `machine`: pins, PWM, analog inputs, I2C, SPI and timers of the pretend hardware (src/machine.ts, the module
# `_sim`), and I2S (src/microphone.ts, the module `_mic`). What it does not simulate comes from the pretend module of the
# firmware's tests (_machine_base.py).
import _machine_base as _base
from _machine_base import *

import _mic
import _sim
import _sound
import struct
import time
import uctypes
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


def time_pulse_us(pin, pulse_level, timeout_us=1000000):
    """How long the next pulse on a pin is; -2 when it does not begin in time, -1 when it does not end in time."""
    start = time.ticks_us()
    left = lambda: timeout_us - time.ticks_diff(time.ticks_us(), start)
    pulse = _sim.pulse(_gpio(pin)) if pulse_level else None
    if pulse:
        # its times are known: how long the computer takes for the program's steps does not matter
        begin, end = (float(ms) * 1000 for ms in pulse.split())
        now = _sim.now() * 1000
        failed = -2 if begin - now > timeout_us else -1 if end - begin > timeout_us else 0
        wait = (max(begin, now) + timeout_us if failed == -1 else now + timeout_us if failed else end) - now
        if wait > 0:
            time.sleep_us(int(wait + 0.5))
        return failed or int(end - begin)
    for level, failed in ((not pulse_level, -2), (pulse_level, -1)):
        begin = time.ticks_us()
        while bool(pin.value()) == bool(level):
            if left() < 0:
                return failed
            time.sleep_us(20)
    return time.ticks_diff(time.ticks_us(), begin)


def dht_readinto(pin, buf):
    """The five bytes a DHT11 or DHT22 on the pin answers with."""
    data = _sim.dht(_gpio(pin))
    if data is None:
        raise OSError(110, "ETIMEDOUT")
    buf[:] = unhexlify(data)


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


class UART:
    """A serial line: what is written is at the other end at once."""

    _pins = {}  # number -> the pins it had last

    def __init__(self, id, baudrate=115200, *args, tx=None, rx=None, **kwargs):
        self._id = id
        self._baud = baudrate
        self._tx, self._rx = UART._pins.get(id, (-1, -1))
        self.init(baudrate, tx=tx, rx=rx)

    def init(self, baudrate=None, *args, tx=None, rx=None, **kwargs):
        self._baud = baudrate or self._baud
        self._tx = self._tx if tx is None else _gpio(tx)
        self._rx = self._rx if rx is None else _gpio(rx)
        UART._pins[self._id] = (self._tx, self._rx)
        _sim.uart_open(self._rx, self._baud)

    def write(self, buf):
        data = buf.encode() if isinstance(buf, str) else bytes(buf)
        _sim.uart_write(self._tx, self._baud, hexlify(data).decode())
        return len(data)

    def any(self):
        return _sim.uart_any(self._rx)

    def read(self, nbytes=-1):
        count = self.any()
        if nbytes >= 0:
            count = min(count, nbytes)
        return unhexlify(_sim.uart_read(self._rx, count)) if count else None

    def readinto(self, buf, nbytes=-1):
        data = self.read(len(buf) if nbytes < 0 else min(nbytes, len(buf)))
        if data is None:
            return None
        buf[: len(data)] = data
        return len(data)

    def readline(self):
        line = b""
        while self.any() and not line.endswith(b"\n"):
            line += self.read(1)
        return line or None

    def flush(self):
        pass

    def txdone(self):
        return True

    def sendbreak(self):
        pass

    def deinit(self):
        pass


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
        register = hexlify(reg.to_bytes(addrsize // 8, "big")).decode()
        data = _sim.i2c_read_mem(self._pins[0], self._pins[1], addr, register, n)
        if data is None:
            raise OSError(_ENODEV, "ENODEV")
        return unhexlify(data)

    def readfrom_mem_into(self, addr, reg, buf, *, addrsize=8):
        buf[:] = self.readfrom_mem(addr, reg, len(buf), addrsize=addrsize)


class SoftI2C(I2C):
    def __init__(self, scl, sda, freq=400000, timeout=50000):
        I2C.__init__(self, -1, scl, sda, freq)


class SPI:
    """What is written arrives; where nothing answers, a read gives zeros."""

    MSB = 0
    LSB = 1

    def __init__(self, id, baudrate=1000000, polarity=0, phase=0, bits=8, firstbit=MSB, sck=None, mosi=None, miso=None):
        self._pins = [-1, -1]
        self._miso = -1
        self.init(sck=sck, mosi=mosi, miso=miso)

    def init(self, baudrate=None, sck=None, mosi=None, miso=None, **kwargs):
        if sck is not None:
            self._pins[0] = _gpio(sck)
        if mosi is not None:
            self._pins[1] = _gpio(mosi)
        if miso is not None:
            self._miso = _gpio(miso)

    def _transfer(self, data):
        heard = _sim.spi_transfer(*self._pins, self._miso, hexlify(data).decode())
        return None if heard is None else unhexlify(heard)

    def deinit(self):
        pass

    def write(self, buf):
        if isinstance(buf, (bytes, bytearray, memoryview)):
            _sim.spi_send(*self._pins, uctypes.addressof(buf), len(buf), False)
        else:
            _sim.spi_write(*self._pins, hexlify(buf).decode())

    def read(self, nbytes, write=0):
        return self._transfer(bytes([write]) * nbytes) or bytes(nbytes)

    def readinto(self, buf, write=0):
        buf[:] = self.read(len(buf), write)

    def write_readinto(self, write_buf, read_buf):
        heard = self._transfer(write_buf)
        if heard is None:
            self.write(write_buf)
        read_buf[:] = heard or bytes(len(read_buf))


class SoftSPI(SPI):
    def __init__(self, baudrate=500000, *, polarity=0, phase=0, bits=8, firstbit=SPI.MSB, sck=None, mosi=None, miso=None):
        if not all(isinstance(pin, Pin) for pin in (sck, mosi, miso)):
            raise ValueError("invalid pin")
        SPI.__init__(self, -1, sck=sck, mosi=mosi, miso=miso)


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


class I2S:
    """An input reads what the microphone on its pins hears, as it comes in; an output plays its samples in
    their time through the amplifier on its pins."""

    RX = 0
    TX = 1
    MONO = 0
    STEREO = 1

    def __init__(self, id, *, sck, ws, sd, mode, bits, format, rate, ibuf, mck=None):
        if not 0 <= id <= 1:
            raise ValueError("invalid id")
        if bits not in (16, 32):
            raise ValueError("invalid bits")
        self._pins = (_gpio(sck), _gpio(ws), _gpio(sd))
        self._mode = mode
        self._bits = bits
        self._channels = 2 if format == I2S.STEREO else 1
        self._frame = bits // 8 * self._channels
        self._rate = rate
        self._most = ibuf // self._frame
        self._start = _mic.now()
        self._at = 0  # frames read or written
        if mode == I2S.TX:
            _sound.i2s_open(*self._pins, rate, self._most + 1024)
            self._at = self._most // 256 * 256  # the real one starts with its buffers full of silence

    def _wait(self, frames):
        """Until so many frames have gone over the wires; they come in buffers of 256."""
        until = self._start + (frames + 255) // 256 * 256 * 1000 / self._rate
        while _mic.now() < until:
            time.sleep_ms(max(1, int(until - _mic.now())))

    def _passed(self):
        return int((_mic.now() - self._start) * self._rate / 1000) // 256 * 256

    def _count(self, buf, mode):
        if self._mode != mode:
            raise OSError(1, "EPERM")
        size = len(bytes(buf))  # len() counts the items of an array
        if size % self._frame:
            raise ValueError("buffer size must be a multiple of the frame size")
        return size // self._frame

    def readinto(self, buf):
        frames = self._count(buf, I2S.RX)
        done = 0
        while done < frames:
            count = min(256, frames - done)
            # a full buffer drops its oldest
            self._at = max(self._at, self._passed() - self._most)
            self._wait(self._at + count)
            hexed = _mic.read(*self._pins, self._start + self._at * 1000 / self._rate, self._rate, count, self._bits,
                              self._channels)
            struct.pack_into("%ds" % (count * self._frame), buf, done * self._frame, unhexlify(hexed))
            self._at += count
            done += count
        return frames * self._frame

    def write(self, buf):
        frames = self._count(buf, I2S.TX)
        self._at = max(self._at, self._passed())
        data = memoryview(bytes(buf))
        for at in range(0, frames, 1024):
            part = data[at * self._frame : (at + 1024) * self._frame]
            _sound.i2s_write(*self._pins, self._at, self._bits, self._channels, hexlify(part).decode())
            self._at += len(part) // self._frame
            self._wait(self._at - self._most)
        return frames * self._frame

    def irq(self, handler):
        raise NotImplementedError("the simulator's I2S has no irq")

    def deinit(self):
        if self._mode == I2S.TX:
            _sound.i2s_close(*self._pins)
        self._mode = None


class SDCard:
    """The card in the board's own slot, whose pins the board knows, or in a module on the pins given (src/sd-card.ts)."""

    _LAST_ERROR = -5  # EIO

    def __init__(self, slot=1, width=1, cd=None, wp=None, sck=None, miso=None, mosi=None, cs=None, freq=20000000, cmd=None,
                 data=None):
        self._is_open = True
        self._at = "@%d,%d,%d,%d" % tuple(_gpio(pin) for pin in (sck, mosi, miso, cs)) if slot >= 2 else ""

    def _ask(self, what, *values):
        return _sim.ask(what + self._at, *values)

    def info(self):
        blocks = self._ask("card.blocks")
        if blocks is None:
            raise OSError(_ENODEV, "ENODEV")
        return (int(blocks) * 512, 512)

    def _move(self, what, block, buf):
        if not self._is_open or self._ask("card.blocks") is None:
            return False  # as the firmware: no card starts up
        return 0 if self._ask(what, block, len(buf) // 512, uctypes.addressof(buf)) else SDCard._LAST_ERROR

    def readblocks(self, block, buf):
        return self._move("card.read", block, buf)

    def writeblocks(self, block, buf):
        return self._move("card.write", block, buf)

    def ioctl(self, op, arg):
        if op == 4:
            blocks = self._ask("card.blocks")
            return -1 if blocks is None else int(blocks)
        return 512 if op == 5 else 0

    def deinit(self):
        self._is_open = False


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
    (2000 + its number), the sound output played a buffer (1900), or an extension's C++ has something to do (1901)."""
    if code == 1900:
        import makerblocks_pdm

        makerblocks_pdm._sent()
        return
    if code == 1901:
        import makerblocks_native

        makerblocks_native.run()
        return
    if code >= 2000:
        timer = Timer._all.get(code - 2000)
        if timer and timer._callback:
            timer._callback(timer)
        return
    rising = code >= 1000
    entry = Pin._handlers.get(code % 1000)
    if entry and entry[0] & (Pin.IRQ_RISING if rising else Pin.IRQ_FALLING):
        entry[1](entry[2])
