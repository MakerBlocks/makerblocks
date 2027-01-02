# Microphones with an analog output (pack drv-analog-mic): a MAX9814 or MAX4466 amplifier, or the A0 of a KY-037 or KY-038.
# The output swings around a resting level, the wider the louder, so one reading says nothing: this one reads as often as it
# can and takes the lowest and the highest. Pins are the header's logical ids or silk names (makerblocks.pin_gpio).
# Uploaded to /lib/analog_mic.py.
import machine
import time
from math import log

from makerblocks import pin_gpio

PART_MS = 25  # a full swing of the lowest sounds, 40 Hz; what counts is this part and the one before
LOOK_MS = 2  # of a program that asks again and again, so that the rest of it goes on
QUIET = 0.02  # volts from the lowest to the highest that are 0: what an analog pin makes up by itself
STEPS = 21.7147  # by which the logarithm becomes 50 for ten times the swing: 2 volts are 100
VOLTS = 3.3 / 65535

_mics = {}


class _Mic:
    def __init__(self, pin):
        self._read = machine.ADC(machine.Pin(pin_gpio(pin)), atten=machine.ADC.ATTN_11DB).read_u16
        self._at = None  # when this part began
        self._low = self._high = self._low_before = self._high_before = 0

    def level(self):
        """How loud it is now, 0 to 100."""
        now = time.ticks_ms()
        age = PART_MS * 2 if self._at is None else time.ticks_diff(now, self._at)
        wanted = LOOK_MS
        if age >= PART_MS:
            if age < PART_MS * 2:
                self._low_before, self._high_before = self._low, self._high
            else:  # nobody asked for a while
                self._low_before, self._high_before = 65535, 0
                wanted = PART_MS
            self._low, self._high = 65535, 0
            self._at = now
        read, low, high = self._read, self._low, self._high
        while True:
            value = read()
            if value < low:
                low = value
            if value > high:
                high = value
            if time.ticks_diff(time.ticks_ms(), now) >= wanted:
                break
        self._low, self._high = low, high
        swing = (max(high, self._high_before) - min(low, self._low_before)) * VOLTS
        return max(0, min(100, round(STEPS * log(swing / QUIET)))) if swing > QUIET else 0


def setup(n, pin):
    """Microphone n is on this analog pin."""
    _mics[str(n)] = _Mic(pin)


def level(n):
    mic = _mics.get(str(n))
    if mic is None:
        raise RuntimeError("no microphone %s: use its setup block first" % n)
    return mic.level()


def is_louder(n, than):
    """False for a microphone without a setup block so far: "when microphone hears" may ask before."""
    return str(n) in _mics and level(n) > float(than)
