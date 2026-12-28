# board: ESP32S3DEVKIT
# The drv-hcsr04 pack's driver (openblocks/packages/makerblocks-boards/packs/drv-hcsr04/hcsr04.py) against a pretend
# sensor on pretend time: the pulse on TRIG, the distance from the echo's length, nothing in range, the pause between two
# measurements, and two sensors.
import sys

sys.path.append(__file__.rsplit("/", 1)[0] + "/../../openblocks/packages/makerblocks-boards/packs/drv-hcsr04")

import machine
import time


class Clock:
    us = 0


def passes(us):
    Clock.us += us


time_module = type("time", (), {
    "ticks_ms": staticmethod(lambda: Clock.us // 1000),
    "ticks_diff": staticmethod(lambda a, b: a - b),
    "sleep_us": staticmethod(passes),
})

echo_us = {}  # ECHO's pin -> how long it is high, negative as time_pulse_us says that there is none
trigger = []  # (level, for how many us)
measured = []


class Pin(machine.Pin):
    def value(self, v=None):
        if v is not None:
            trigger.append((self.id, v, Clock.us))
        return super().value(v)


def time_pulse_us(pin, level, timeout_us):
    assert level == 1 and pin.mode == Pin.IN
    measured.append((pin.id, timeout_us))
    us = echo_us[pin.id]
    passes(us if us > 0 else timeout_us)
    return us


machine.Pin = Pin
machine.time_pulse_us = time_pulse_us
sys.modules["time"], real_time = time_module, time
import hcsr04

sys.modules["time"] = real_time

a = hcsr04.HCSR04(5, 4)
echo_us[4] = 1160
print("first:", a.distance(), "cm")
print("TRIG, level, at us:", trigger)
print("waits for", measured)

for us in (116, 1000, 23200, 25000, -1, -2):
    echo_us[4] = us
    passes(60000)
    print(us, "us:", a.distance(), "cm")

# asked without a pause it measures once in 60 ms and says the last distance in between
echo_us[4] = 580
passes(60000)
measured.clear()
began = Clock.us
while Clock.us < began + 1000000:
    assert a.distance() == 10
    passes(1000)
print("in a second:", len(measured), "measurements")

passes(60000)
print("nearer than 20:", a.is_nearer(20), "nearer than 10:", a.is_nearer(10))
echo_us[4] = -2
passes(60000)
print("nothing there: nearer than 20:", a.is_nearer(20))

b = hcsr04.HCSR04("IO7", "IO6")
echo_us[6] = 2900
passes(60000)
print("two sensors:", a.distance(), b.distance())
