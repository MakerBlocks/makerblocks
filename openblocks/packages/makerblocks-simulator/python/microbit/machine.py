# The micro:bit's `machine`: only what its MicroPython has in it. The pretend hardware's own (_machine.py) serves the other modules.
import _machine
from _machine import _event, reset


def unique_id():
    return b"makerbit"


def freq():
    return 64000000


def disable_irq():
    return False


def enable_irq(state):
    pass


def time_pulse_us(pin, pulse_level, timeout_us=1000000):
    """How long the next pulse on a pin is; -2 when it does not begin in time, -1 when it does not end in time."""
    from _microbit_pins import pin_of

    return _machine.time_pulse_us(_machine.Pin(pin_of(pin)._id), pulse_level, timeout_us)
