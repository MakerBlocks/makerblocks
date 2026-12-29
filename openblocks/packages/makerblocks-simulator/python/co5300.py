# The simulator's `co5300`, the firmware's C driver for the AMOLED screen on four data wires: the same commands over the pretend SPI
# bus, whose data pin here is the first of the four. A command is 0x02, 0, its number and 0, a picture 0x32, 0, 0x2C, 0.
import time

import _sim
import uctypes
from machine import Pin

WIDTH = 466
HEIGHT = 466
X_GAP = 8
Y_GAP = 0


class Display:
    def __init__(self, sclk=14, d0=9, d1=10, d2=11, d3=12, cs=15, rst=13, te=8, freq=40000000, host=2,
                 queue=2, x_gap=X_GAP, y_gap=Y_GAP, chunk=16384):
        self._bus = (sclk, d0)
        self._cs = Pin(cs, Pin.OUT, value=1)
        self._rst = Pin(rst, Pin.OUT, value=1) if rst >= 0 else None
        self.x_gap = x_gap
        self.y_gap = y_gap
        self._brightness = 255

    def _send(self, data, count=None, swap=False):
        _sim.spi_send(*self._bus, uctypes.addressof(data), len(data) if count is None else count, swap)

    def write_cmd(self, cmd, data=None):
        self._cs.value(0)
        self._send(bytes((0x02, 0, cmd, 0)) + bytes(data or b""))
        self._cs.value(1)

    def init(self):
        if self._rst:
            for level, ms in ((1, 10), (0, 10), (1, 20)):
                self._rst.value(level)
                time.sleep_ms(ms)
        for command, value in ((0xFE, 0), (0xC4, 0x80), (0x3A, 0x55), (0x35, 0), (0x53, 0x20), (0x51, 0xFF), (0x63, 0xFF),
                               (0x36, 0xC0)):
            self.write_cmd(command, bytes((value,)))
        self.write_cmd(0x11)
        time.sleep_ms(100)
        self.write_cmd(0x29)

    def deinit(self):
        pass

    def brightness(self, v=None):
        if v is None:
            return self._brightness
        if not 0 <= v <= 255:
            raise ValueError("brightness must be 0..255")
        self._brightness = v
        self.write_cmd(0x51, bytes((v,)))

    def set_window(self, x0, y0, x1, y1):
        for command, a, b in ((0x2A, x0 + self.x_gap, x1 + self.x_gap), (0x2B, y0 + self.y_gap, y1 + self.y_gap)):
            self.write_cmd(command, bytes((a >> 8, a & 255, b >> 8, b & 255)))

    def flush(self, x0, y0, x1, y1, buf, swap=False, wait=True):
        need = (x1 - x0 + 1) * (y1 - y0 + 1) * 2
        if len(buf) < need:
            raise ValueError("buffer too small for window")
        self.set_window(x0, y0, x1, y1)
        self._cs.value(0)
        self._send(b"\x32\x00\x2c\x00")
        self._send(buf, need, swap)
        self._cs.value(1)

    def wait(self):
        pass

    def done(self):
        return True

    def sleep(self):
        self.write_cmd(0x28)
        self.write_cmd(0x10)
        time.sleep_ms(120)

    def wake(self):
        self.write_cmd(0x11)
        time.sleep_ms(120)
        self.write_cmd(0x29)

    def alloc_buffer(self, n, internal=True):
        return bytearray(n)

    def is_dma(self, buf):
        return True

    def size(self):
        return (WIDTH, HEIGHT)

    def read_cmd(self, cmd, n, sio=True):
        return bytes(n)
