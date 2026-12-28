# The simulator's `makerblocks_pdm` (board-firmware/cmodules/makerblocks_pdm): the sampled sound output, played by
# src/pdm-port.ts (the module `_sound`) at the simulated time.
import time
from binascii import hexlify

import _sound

BUF_BYTES = 512
RING_BYTES = BUF_BYTES * 8

_active = False
_handler = None


def _started():
    if not _active:
        raise OSError("pdm not started")


def start(dout, rate, clk=-1, port=0):
    global _active
    if rate < 8000 or rate > 48000:
        raise ValueError("rate must be 8000..48000 Hz")
    if not 0 <= port <= 1:
        raise ValueError("no such I2S port")
    _active = True
    _sound.pdm_start(dout, rate)


def write(buf, timeout_ms=0):
    _started()
    data = memoryview(bytes(buf))
    until = time.ticks_add(time.ticks_ms(), timeout_ms)
    sent = _sound.pdm_write(hexlify(data[:RING_BYTES]).decode())
    while sent < len(data) and time.ticks_diff(until, time.ticks_ms()) > 0:
        time.sleep_ms(1)
        sent += _sound.pdm_write(hexlify(data[sent : sent + RING_BYTES]).decode())
    return sent


def irq(handler):
    global _handler
    if handler is not None and not callable(handler):
        raise TypeError("handler must be callable or None")
    _handler = handler
    _sound.pdm_ask(handler is not None)


def _sent():
    """A buffer went out (machine.py calls it)."""
    if _handler is not None and _active:
        _handler(None)


def tone_start(freq):
    _started()
    _sound.pdm_tone(int(freq))


def tone_stop():
    _sound.pdm_tone(0)


def set_volume(percent):
    volume = max(0, min(100, int(percent)))
    _sound.pdm_volume(volume)
    return volume


def queued():
    return _sound.pdm_queued()


def stop():
    global _active
    _active = False
    _sound.pdm_stop()


def active():
    return _active
