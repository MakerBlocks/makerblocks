# haptic.py - the vibration motor of the LilyGO T-Watch S3 behind a DRV2605 (I2C 0x5A), driven with a steady strength.
import machine

import power

ADDR = 0x5A

_ready = False
_timer = None


def _put(reg, value):
    power.bus().writeto_mem(ADDR, reg, bytes((value,)))


def _start():
    global _ready, _timer
    if _ready:
        return
    b = power.bus()
    _put(0x01, 0x00)  # out of standby
    _put(0x1A, b.readfrom_mem(ADDR, 0x1A, 1)[0] & 0x7F)  # a motor with an off-centre weight
    _put(0x1D, b.readfrom_mem(ADDR, 0x1D, 1)[0] | 0x20)  # without measuring its speed
    _timer = machine.Timer(-1)
    _ready = True


def stop(_=None):
    if _ready:
        _timer.deinit()
        _put(0x02, 0)
        _put(0x01, 0x40)


def vibrate(ms=200, strength=100):
    """Vibrate for ms milliseconds at 0 to 100 percent; the program goes on meanwhile."""
    _start()
    _timer.deinit()
    ms, strength = int(ms), max(0, min(100, int(strength)))
    if ms <= 0 or not strength:
        stop()
        return
    _put(0x01, 0x05)
    _put(0x02, strength * 127 // 100)
    _timer.init(mode=machine.Timer.ONE_SHOT, period=ms, callback=stop)
