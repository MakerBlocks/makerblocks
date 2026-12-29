# The simulator's `gc9a01`, the firmware's C driver for colour screens of the GC9A01 and ST7789 family: the same commands over the
# pretend SPI bus. What it leaves out of the start of a GC9A01 are its voltages and curves, which the pretend screen does not have.
import time

import _sim
import uctypes
from machine import Pin

WIDTH = 240
HEIGHT = 240
MADCTL_DEFAULT = 0x48


class Display:
    def __init__(self, sclk=4, mosi=2, cs=5, dc=47, rst=38, freq=40000000, host=2, queue=2, x_gap=0, y_gap=0,
                 chunk=16384, madctl=MADCTL_DEFAULT, invert=True, width=WIDTH, height=HEIGHT, init=None):
        self._bus = (sclk, mosi)
        self._cs = Pin(cs, Pin.OUT, value=1)
        self._dc = Pin(dc, Pin.OUT, value=1)
        self._rst = Pin(rst, Pin.OUT, value=1) if rst >= 0 else None
        self.x_gap = x_gap
        self.y_gap = y_gap
        self.width = width
        self.height = height
        self._madctl = madctl
        self._invert = bool(invert)
        self._init = init

    def _send(self, data, count=None, swap=False):
        _sim.spi_send(*self._bus, uctypes.addressof(data), len(data) if count is None else count, swap)

    def _command(self, code):
        self._dc.value(0)
        self._send(bytes((code,)))
        self._dc.value(1)

    def write_cmd(self, cmd, data=None):
        self._cs.value(0)
        self._command(cmd)
        if data:
            self._send(bytes(data))
        self._cs.value(1)

    def init(self):
        if self._rst:
            for level, ms in ((1, 10), (0, 10), (1, 20)):
                self._rst.value(level)
                time.sleep_ms(ms)
        self.write_cmd(0x11)
        time.sleep_ms(100)
        self.write_cmd(0x36, bytes((self._madctl,)))
        self.write_cmd(0x3A, b"\x55")
        table, at = self._init or b"", 0
        while at < len(table):
            count = table[at + 1]
            self.write_cmd(table[at], table[at + 2 : at + 2 + count])
            at += 2 + count
        self.write_cmd(0x21 if self._invert else 0x20)
        self.write_cmd(0x29)
        time.sleep_ms(20)

    def deinit(self):
        pass

    def madctl(self, v=None):
        if v is None:
            return self._madctl
        self._madctl = v
        self.write_cmd(0x36, bytes((v,)))

    def invert(self, on):
        self._invert = bool(on)
        self.write_cmd(0x21 if on else 0x20)

    def set_window(self, x0, y0, x1, y1):
        for command, a, b in ((0x2A, x0 + self.x_gap, x1 + self.x_gap), (0x2B, y0 + self.y_gap, y1 + self.y_gap)):
            self.write_cmd(command, bytes((a >> 8, a & 255, b >> 8, b & 255)))

    def flush(self, x0, y0, x1, y1, buf, swap=False, wait=True):
        if x0 < 0 or y0 < 0 or x1 < x0 or y1 < y0 or x1 >= self.width or y1 >= self.height:
            raise ValueError("window out of range")
        need = (x1 - x0 + 1) * (y1 - y0 + 1) * 2
        if len(buf) < need:
            raise ValueError("buffer too small for window")
        self.set_window(x0, y0, x1, y1)
        self._cs.value(0)
        self._command(0x2C)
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
        return (self.width, self.height)
