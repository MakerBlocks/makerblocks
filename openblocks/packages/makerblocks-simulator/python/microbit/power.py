# The micro:bit's `power`, as in its MicroPython (src/codal_port/modpower.c).
import time

import _microbit_pins as _pins


def off():
    """Only the reset button would wake it up again."""
    raise SystemExit


def deep_sleep(ms=None, wake_on=None, run_every=True):
    from microbit import MicroBitButton

    wakers = () if wake_on is None else wake_on if isinstance(wake_on, (tuple, list)) else (wake_on,)
    for waker in wakers:
        if not isinstance(waker, (MicroBitButton, _pins.MicroBitDigitalPin)):
            raise ValueError("expecting a pin or button")
    start = time.ticks_ms()
    while ms is None or time.ticks_diff(time.ticks_ms(), start) < ms:
        if any(w.is_pressed() if isinstance(w, MicroBitButton) else w.read_digital() for w in wakers):
            return
        time.sleep_ms(10 if ms is None else min(10, max(1, ms - time.ticks_diff(time.ticks_ms(), start))))
