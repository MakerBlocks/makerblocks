# mic.py - the AI Dog's I2S microphone on its own I2S port (BCLK GPIO5, LRCLK GPIO4, data GPIO6), so it works while the
# speaker plays. It sends its samples in 32-bit left slots; they become 16-bit ones, 16 times louder than the top
# 16 bits alone (speech is quiet), clipped.
#
# The microphone's zero line starts far off and takes about half a second to settle, so the slow part of the sound
# (below about 20 Hz at 16 kHz) is taken out all the time.
import machine
import micropython
from array import array

I2S_ID = 1
SCK = 5
WS = 4
SD = 6
SETTLE_MS = 250  # after a pause the zero line first swings over the whole range; by then the filter can follow it

_i2s = None
_rate = 0
_zero = array("i", [0])  # the zero line, 128 times as fine as the samples


@micropython.viper
def _narrow(src, dst, n: int, zero):
    s = ptr32(src)
    d = ptr16(dst)
    z = ptr32(zero)
    slow = ((z[0] & 0xFFFFFFF) ^ 0x8000000) - 0x8000000  # with its sign on a 64-bit host too
    for i in range(n):
        v = s[i] >> 12
        if v > 524287:  # a 64-bit host (the tests) loads the sample without its sign
            v -= 1048576
        v -= slow >> 7
        slow += v
        if v > 32767:
            v = 32767
        elif v < -32768:
            v = -32768
        d[i] = v
    z[0] = slow


def start(rate=16000):
    """The running input at a sample rate; started, and its first samples dropped, when it is not running."""
    global _i2s, _rate
    if _i2s is not None and _rate != rate:
        stop()
    if _i2s is None:
        I2S = machine.I2S
        _i2s = I2S(I2S_ID, sck=machine.Pin(SCK), ws=machine.Pin(WS), sd=machine.Pin(SD), mode=I2S.RX, bits=32,
                   format=I2S.MONO, rate=rate, ibuf=16384)
        _rate = rate
        _zero[0] = 0
        raw = bytearray(4096)
        left = rate * 4 * SETTLE_MS // 1000
        while left > 0:
            n = _i2s.readinto(raw)
            if not n:
                break
            _narrow(raw, raw, n // 4, _zero)
            left -= n
    return _i2s


def read(samples, rate=16000):
    """samples 16-bit mono samples as an array('h') (shorter when the input stops)."""
    i2s = start(rate)
    out = array("h", bytearray(samples * 2))
    mv = memoryview(out)
    raw = bytearray(4096)
    rawmv = memoryview(raw)
    done = 0
    while done < samples:
        n = i2s.readinto(rawmv[:min(4096, (samples - done) * 4)]) // 4
        if not n:
            return out[:done]
        _narrow(raw, mv[done:done + n], n, _zero)
        done += n
    return out


def stop():
    global _i2s
    if _i2s is not None:
        _i2s.deinit()
        _i2s = None
