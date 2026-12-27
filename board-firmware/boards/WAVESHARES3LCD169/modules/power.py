# power.py - power hold, the PWR button and sleep for the Waveshare ESP32-S3-Touch-LCD-1.69 (schematic V2.1).
#
# On the battery the board runs while PWR is held or GPIO41 (SYS_EN) is high: _boot.py calls start(), which drives it high.
# GPIO40 (SYS_OUT) is low while PWR is held. Holding it for 3 s darkens the screen, and letting go then switches the board off;
# on USB power it stays on, and the screen comes back.
#
# The first boards had these lines on GPIO35 and GPIO36, which the ESP32-S3R8's memory needs: with this firmware they run on
# USB power, and on the battery only while PWR is held.
import machine
import time

HOLD_PIN = 41
KEY_PIN = 40
OFF_MS = 3000
_POLL_MS = 100

_hold = None
_key = None
_timer = None
_down_since = None
_dark = False
_released = None


def start():
    """The first thing _boot.py does: hold the power on, and watch the button from now on."""
    global _key, _timer
    hold(True)
    _key = machine.Pin(KEY_PIN, machine.Pin.IN, machine.Pin.PULL_UP)
    _timer = machine.Timer(-1)
    _timer.init(mode=machine.Timer.PERIODIC, period=_POLL_MS, callback=_poll)


def hold(on=True):
    """Keep the board powered on the battery (True) or let go (False)."""
    global _hold
    if _hold is None:
        _hold = machine.Pin(HOLD_PIN, machine.Pin.OUT, value=1 if on else 0, hold=False)
    _hold.value(1 if on else 0)
    return bool(on)


def _screen(on):
    import lcd169

    lcd = lcd169._instance
    if lcd is not None:
        (lcd.wake if on else lcd.sleep)()


def _poll(_):
    global _down_since, _dark, _released
    now = time.ticks_ms()
    if _released is not None:
        if time.ticks_diff(now, _released) > 1000:  # still running: USB power
            _released = None
            hold(True)
            _screen(True)
        return
    if _key.value() == 0:
        if _down_since is None:
            _down_since = now
        elif not _dark and time.ticks_diff(now, _down_since) >= OFF_MS:
            _dark = True
            _screen(False)
        return
    _down_since = None
    if _dark:
        _dark = False
        _released = now
        hold(False)


def power_off():
    """Switch the board off. On USB power it cannot: then this returns False and the board stays on."""
    hold(False)
    time.sleep_ms(500)
    hold(True)
    return False


def lightsleep(ms=None):
    """Light sleep; the screen and the rest keep their state."""
    if ms is None:
        machine.lightsleep()
    else:
        machine.lightsleep(int(ms))


def deepsleep(ms=None):
    """Deep sleep, a restart on wake-up. The power hold stays high meanwhile, or the battery would be off for good. Without a
    time (or with 0) the board switches off, and on USB power sleeps until RST is pressed."""
    _screen(False)
    if not ms:
        hold(False)
        machine.deepsleep()
        return
    import esp32

    _hold.init(machine.Pin.OUT, value=1, hold=True)
    esp32.gpio_deep_sleep_hold(True)
    machine.deepsleep(int(ms))


def reset():
    machine.reset()
