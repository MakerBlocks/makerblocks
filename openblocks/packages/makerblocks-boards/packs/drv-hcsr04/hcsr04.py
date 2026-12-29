# HC-SR04 ultrasonic distance sensors and their 3.3 V relatives (pack drv-hcsr04): a short pulse on TRIG sends a burst
# of sound, and ECHO is high for as long as the sound takes there and back. Pins are the header's logical ids or silk
# names (makerblocks.pin_gpio). Uploaded to /lib/hcsr04.py.
#
# From ElecFreaks' data sheet of the HC-SR04: a pulse of 10 us, 2 to 400 cm, distance in cm = time in us / 58, and at
# least 60 ms from one measurement to the next, so that the last echo has died away.
import machine
import time

from makerblocks import pin_gpio

FAR = 400  # cm: nothing in range
US_PER_CM = 58
TIMEOUT_US = 30000  # the echo from 400 cm is back after 23200 us
PAUSE_MS = 60


class HCSR04:
    def __init__(self, trig, echo):
        self._trig = machine.Pin(pin_gpio(trig), machine.Pin.OUT, value=0)
        self._echo = machine.Pin(pin_gpio(echo), machine.Pin.IN)
        self._at = None  # when the last measurement began
        self._cm = FAR

    def distance(self):
        """The distance in cm, 400 when nothing is in range; asked again within 60 ms, the last one."""
        now = time.ticks_ms()
        if self._at is None or time.ticks_diff(now, self._at) >= PAUSE_MS:
            self._at = now
            self._cm = self._measure()
        return self._cm

    def _measure(self):
        trig = self._trig
        trig.value(0)
        time.sleep_us(2)
        trig.value(1)
        time.sleep_us(10)
        trig.value(0)
        us = machine.time_pulse_us(self._echo, 1, TIMEOUT_US)
        # negative: no echo began (-2), or it lasted too long (-1)
        return min(FAR, round(us / US_PER_CM, 1)) if us >= 0 else FAR

    def is_nearer(self, cm):
        return self.distance() < cm
