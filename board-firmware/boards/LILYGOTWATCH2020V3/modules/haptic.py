# haptic.py - the vibration motor of the LilyGO T-Watch 2020 V3, switched by GPIO4. It knows on and off only: a capacitor at its
# transistor keeps it on for about 30 ms after a pulse, so PWM does not make it weaker.
import machine

PIN = 4

_pin = None
_timer = None


def _start():
    global _pin, _timer
    if _pin is None:
        # the pin drives a transistor without a resistor between them: the weakest drive is plenty
        _pin = machine.Pin(PIN, machine.Pin.OUT, value=0, drive=machine.Pin.DRIVE_0)
        _timer = machine.Timer(-1)


def stop(_=None):
    if _pin is not None:
        _timer.deinit()
        _pin.value(0)


def vibrate(ms=200, strength=100):
    """Vibrate for ms milliseconds; the program goes on meanwhile. Every strength above 0 is the same."""
    _start()
    stop()
    ms = int(ms)
    if ms <= 0 or int(strength) <= 0:
        return
    _pin.value(1)
    _timer.init(mode=machine.Timer.ONE_SHOT, period=ms, callback=stop)
