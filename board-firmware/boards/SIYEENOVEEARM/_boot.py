import gc
import machine
import vfs
from flashbdev import bdev


try:
    if bdev:
        vfs.mount(bdev, "/")
except OSError:
    import inisetup

    inisetup.setup()

gc.collect()

# The buzzer has current while its pin is low, so it is let go here (a program that stops leaves a PWM pin low). IO18 and IO19 are the
# chip's USB wires until something sets them up as pins; no socket is on them here.
machine.Pin(9, machine.Pin.IN, machine.Pin.PULL_UP)
for _p in (18, 19):
    machine.Pin(_p, machine.Pin.IN)

# Programming over Wi-Fi and update mode (joystick 1 pressed in for 3 s once the board runs): makerblocks_update.py. There is no
# Bluetooth programming on the C3: with both radios at work the chip ran out of what they share and stopped.
import makerblocks_update

makerblocks_update.boot("EARM", button=10, ble=False)
