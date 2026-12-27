# ft6336.py - FocalTech FT6336 capacitive touch panel (I2C 0x38), with the gestures worked out here: the chip's own gesture
# register stays empty on the watches.
#
# Registers: 0x02 number of fingers, 0x03/0x04 x (12 bits), 0x05/0x06 y, 0x86 what it does when nothing is touched, 0xA3 chip id,
# 0xA4 how the interrupt line behaves.
#
# The gesture numbers are the CST816's (cst820.py), so that the blocks are the same on every board with a touch screen.
import machine
import micropython
import time

ADDR = 0x38
SWIPE = 40  # pixels a finger has to travel for a swipe
TAP_MS = 500  # a shorter touch is a tap
LONG_MS = 800  # a longer one, on the spot, a long press
DOUBLE_MS = 350  # from one tap to the next
SHOW_MS = 250  # a gesture is reported this long after it was made

NAMES = {0: "none", 1: "up", 2: "down", 3: "left", 4: "right", 5: "click", 11: "double", 12: "long"}


def gesture_name(g):
    return NAMES.get(g, "0x%02x" % g)


class FT6336:
    def __init__(self, i2c, addr=ADDR, irq=None, rst=None, width=240, height=240):
        self.i2c = i2c
        self.addr = addr
        self.width = width
        self.height = height
        self.last = (False, 0, 0, 0)
        self._buf = bytearray(5)
        self._irq_pin = irq
        self._irq = None
        self._cb = None
        self._start = None  # (time, x, y) of the touch that goes on
        self._long = False
        self._gesture = 0
        self._gesture_t = 0
        self._tap_t = None
        if rst is not None:
            pin = machine.Pin(rst, machine.Pin.OUT, value=0)
            time.sleep_ms(10)
            pin.value(1)
            time.sleep_ms(300)
        i2c.writeto_mem(addr, 0x86, b"\x00")  # stays awake: asleep it misses the first touch
        i2c.writeto_mem(addr, 0xA4, b"\x01")  # a pulse on the interrupt line for every reading

    def chip_id(self):
        return self.i2c.readfrom_mem(self.addr, 0xA3, 1)[0]

    def read(self, now=None):
        """(pressed, x, y, gesture), also in .last; x and y stay where the finger left."""
        b = self._buf
        self.i2c.readfrom_mem_into(self.addr, 0x02, b)
        pressed = 0 < (b[0] & 0x0F) < 3
        x, y = self.last[1], self.last[2]
        if pressed:
            x = min(((b[1] & 0x0F) << 8) | b[2], self.width - 1)
            y = min(((b[3] & 0x0F) << 8) | b[4], self.height - 1)
        self.last = (pressed, x, y, self._track(pressed, x, y, time.ticks_ms() if now is None else now))
        return self.last

    def _track(self, pressed, x, y, now):
        if pressed:
            if self._start is None:
                self._start = (now, x, y)
                self._long = False
                self._gesture = 0
            elif not self._long and time.ticks_diff(now, self._start[0]) >= LONG_MS and not self._swipe(x, y):
                self._long = True
                self._set(12, now)
        elif self._start is not None:
            t, _, _ = self._start
            swipe = self._swipe(x, y)
            if self._long:
                pass
            elif swipe:
                self._set(swipe, now)
            elif time.ticks_diff(now, t) < TAP_MS:
                double = self._tap_t is not None and time.ticks_diff(now, self._tap_t) < DOUBLE_MS
                self._tap_t = None if double else now
                self._set(11 if double else 5, now)
            self._start = None
        if self._gesture and time.ticks_diff(now, self._gesture_t) > SHOW_MS and not (pressed and self._long):
            self._gesture = 0
        return self._gesture

    def _set(self, gesture, now):
        self._gesture = gesture
        self._gesture_t = now

    def _swipe(self, x, y):
        dx, dy = x - self._start[1], y - self._start[2]
        if max(abs(dx), abs(dy)) < SWIPE:
            return 0
        if abs(dx) > abs(dy):
            return 4 if dx > 0 else 3
        return 2 if dy > 0 else 1

    def _isr(self, pin):
        try:
            micropython.schedule(self._deliver, 0)
        except RuntimeError:
            pass  # the queue is full: the next reading comes in 10 ms

    def _deliver(self, _):
        try:
            t = self.read()
        except OSError:
            return
        if self._cb is not None:
            self._cb(*t)

    def irq(self, callback):
        """callback(pressed, x, y, gesture) on every reading while the screen is touched; None ends it."""
        self._cb = callback
        if self._irq_pin is None:
            return
        if self._irq is None:
            irq = self._irq_pin  # the GPIO, or a Pin for one that has no pull-up
            self._irq = irq if isinstance(irq, machine.Pin) else machine.Pin(irq, machine.Pin.IN, machine.Pin.PULL_UP)
        self._irq.irq(handler=None) if callback is None else self._irq.irq(trigger=machine.Pin.IRQ_FALLING, handler=self._isr)
