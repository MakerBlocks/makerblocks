# board: ESP32S3DEVKIT
# The drv-analog-mic pack's driver (openblocks/packages/makerblocks-boards/packs/drv-analog-mic/analog_mic.py) against a pretend
# microphone on pretend time: the level from the swing, not from the resting level; how long one question takes; a clap between two
# questions; two microphones.
import sys

sys.path.append(__file__.rsplit("/", 1)[0] + "/../../openblocks/packages/makerblocks-boards/packs/drv-analog-mic")

import machine
import time
from math import pi, sin


class Clock:
    us = 0


time_module = type("time", (), {
    "ticks_ms": staticmethod(lambda: Clock.us // 1000),
    "ticks_diff": staticmethod(lambda a, b: a - b),
})
sounds = {}  # pin -> (resting volts, swing in volts from the lowest to the highest, Hz)


class ADC(machine.ADC):
    def read_u16(self):
        Clock.us += 60
        rest, swing, hz = sounds[self.pin.id]
        return int((rest + swing / 2 * sin(2 * pi * hz * Clock.us / 1000000)) / 3.3 * 65535)


machine.ADC = ADC
sys.modules["time"], real_time = time_module, time
import analog_mic as mic
sys.modules["time"] = real_time

mic.setup(1, 1)
mic.setup(2, 2)
sounds[2] = (1.65, 0.2, 300)
for swing in (0, 0.02, 0.063, 0.2, 0.632, 2):
    sounds[1] = (1.25, swing, 440)
    Clock.us += 1000000
    print(swing, "V:", mic.level(1))
sounds[1] = (0.9, 0.2, 440)
Clock.us += 1000000
print("another resting level:", mic.level(1))


def took():
    before = Clock.us
    mic.level(1)
    return (Clock.us - before) // 1000


Clock.us += 1000000
print("ms of the first question, and of the next:", took(), took(), took())

sounds[1] = (1.25, 0, 440)
Clock.us += 1000000
print("quiet:", mic.level(1), mic.is_louder(1, 30))
sounds[1] = (1.25, 2, 1000)
print("a clap:", mic.is_louder(1, 70), mic.is_louder("1", "70"))
sounds[1] = (1.25, 0, 440)
ms = 0
while mic.is_louder(1, 70):
    Clock.us += 5000
    ms += 7
print("over after", ms, "ms")
print("the other one:", mic.level(2), mic.level("2"))
print("not set up yet:", mic.is_louder(3, 0))
try:
    mic.level(3)
except RuntimeError as error:
    print(error)
