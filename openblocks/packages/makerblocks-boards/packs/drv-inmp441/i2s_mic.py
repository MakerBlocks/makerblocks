# An INMP441 I2S microphone (pack drv-inmp441). It has I2S controller 1, so it hears while the PDM output (controller 0)
# plays. Pins are the header's logical ids or silk names (makerblocks.pin_gpio). Uploaded to /lib/i2s_mic.py.
#
# A program does not listen all the time. Up to a quarter of a second waits in the buffer and is looked at when the
# program asks; after a longer absence what waits is old (the program's own melody, say) and is dropped.
import machine
import time
from array import array
from math import log

from makerblocks import pin_gpio

I2S_ID = 1
RATE = 16000
CHUNK = 256  # samples in one buffer of the I2S driver, 16 ms
CHUNK_MS = CHUNK * 1000 // RATE
IBUF = 16384  # bytes
WAITING = IBUF // 4 // CHUNK  # chunks the buffer holds
KEPT_MS = WAITING * CHUNK_MS
SETTLE_MS = 250  # the zero line first swings over the whole range
CALM = 6  # chunks after a pause in which nothing counts as a clap: the last of an echo
CLAP_RISE = 25  # a clap is this much louder than it was before
CLAP_LEAST = 60
CLAP_FALL = 15  # and it falls by this much
CLAP_CHUNKS = 8  # within so many chunks: a voice or a tone does not
MOST_SECONDS = 10
RECORD_RATE = RATE // 2
PIECE = 4096  # bytes of a recording in one piece, so that it needs no single large one

_i2s = None
_raw = array("i", bytes(CHUNK * 4))  # its samples are 24 bits at the top of 32
_zero = 0  # the zero line
_heard_at = 0  # when the last chunk came
_level = 0  # the last chunk's loudness
_loudest = 0  # since the program last asked
_floor = 0  # the loudness around, for claps
_peak = 0  # the loudness of what may be a clap, 0 for nothing
_since = 0  # chunks since then
_calm = CALM
_clapped = False
_recording = []


def setup(sd, sck, ws):
    """Start the microphone on its data, clock and word select pins."""
    global _i2s, _heard_at
    if _i2s is not None:
        _i2s.deinit()
        _i2s = None
    I2S = machine.I2S
    _i2s = I2S(I2S_ID, sck=machine.Pin(pin_gpio(sck)), ws=machine.Pin(pin_gpio(ws)), sd=machine.Pin(pin_gpio(sd)),
               mode=I2S.RX, bits=32, format=I2S.MONO, rate=RATE, ibuf=IBUF)
    for _ in range(SETTLE_MS // CHUNK_MS):
        _i2s.readinto(_raw)
    _heard_at = time.ticks_ms()
    _forget()


def _forget():
    global _level, _loudest, _floor, _peak, _calm, _clapped
    _level = _loudest = _floor = _peak = 0
    _calm = CALM
    _clapped = False


def _next():
    """The next chunk; True when it had to be waited for, so that no more is there."""
    global _heard_at
    if _i2s is None:
        raise RuntimeError("no microphone: use its setup block first")
    before = time.ticks_ms()
    _i2s.readinto(_raw)
    _heard_at = time.ticks_ms()
    return time.ticks_diff(_heard_at, before) >= 2


def _drop():
    """Drop what waits in the buffer."""
    for _ in range(WAITING + 1):
        if _next():
            break


def _weigh():
    """The loudness of a chunk, 0 to 100: 0 for a quiet room (about 34 dB), 100 for a clap at the microphone (about 94)."""
    global _zero
    total = strength = 0
    zero = _zero
    raw = _raw
    for i in range(0, CHUNK, 2):
        v = raw[i] >> 12
        total += v
        strength += abs(v - zero)
    _zero = total // (CHUNK // 2)
    strength //= CHUNK // 2
    # 333772: the mean of a sine at full scale (20 bits), which is 120 dB at this microphone; 60 dB below are 100 steps
    return max(0, min(100, int((8.686 * log(strength / 333772) + 86) * 5 / 3))) if strength else 0


def _judge(level):
    """Whether a chunk's loudness ends a clap: loud at once, and soon over."""
    global _floor, _peak, _since, _calm, _clapped
    if _calm:
        _calm -= 1
        _floor = max(level, _floor)
    elif _peak:
        _since += 1
        if level > _peak:
            _peak = level
        elif level <= _peak - CLAP_FALL:
            _clapped = True
            _peak = 0
            _calm = CALM
        elif _since >= CLAP_CHUNKS:
            _peak = 0
            _floor = level
    elif level >= CLAP_LEAST and level >= _floor + CLAP_RISE:
        _peak = level
        _since = 0
    else:
        _floor += (level - _floor) / (16 if level > _floor else 4)


def _listen():
    """Look at everything heard since the last time, at least at one chunk."""
    global _level, _loudest
    if _i2s is not None and time.ticks_diff(time.ticks_ms(), _heard_at) < CHUNK_MS // 2:
        return
    if time.ticks_diff(time.ticks_ms(), _heard_at) >= KEPT_MS:
        _drop()
        _forget()
    for _ in range(WAITING + 1):
        waited = _next()
        _level = _weigh()
        _loudest = max(_loudest, _level)
        _judge(_level)
        if waited:
            return


def loudness():
    """How loud it was since the last time, 0 to 100."""
    global _loudest
    _listen()
    value = max(_loudest, _level)
    _loudest = 0
    return value


def is_louder(level):
    return loudness() > level


def clap():
    """Whether there was a clap, or another short, loud sound, since the last time."""
    global _clapped
    _listen()
    was = _clapped
    _clapped = False
    return was


def record(seconds):
    """Record up to 10 seconds, 8000 samples a second of 16 bits: 16 KB for each."""
    global _recording, _zero
    left = int(max(0, min(MOST_SECONDS, float(seconds))) * RECORD_RATE)
    _recording = []
    pieces = []
    try:
        for start in range(0, left, PIECE // 2):
            pieces.append(array("h", bytes(min(PIECE // 2, left - start) * 2)))
    except MemoryError:
        pieces = None
        raise RuntimeError("not enough memory for %s seconds of sound: record less" % seconds)
    _drop()  # what was heard before does not belong to it
    raw = _raw
    zero = _zero * 2
    for piece in pieces:
        for at in range(0, len(piece), CHUNK // 2):
            _next()
            total = 0
            for i in range(min(CHUNK // 2, len(piece) - at)):
                v = (raw[2 * i] >> 12) + (raw[2 * i + 1] >> 12)
                total += v
                # speech is quiet: this is 16 times as loud as the sound was
                v = (v - zero) >> 1
                piece[at + i] = 32767 if v > 32767 else -32768 if v < -32768 else v
            zero += (total // (CHUNK // 2) - zero) // 4
    _zero = zero // 2
    _recording = pieces
    _forget()


def play():
    """Play the recording on the sound output and wait for its end."""
    import makerblocks_engines
    import makerblocks_sound

    out = makerblocks_engines.sampled_output()
    if out is None:
        raise RuntimeError("no sound output: add a PDM output block")
    makerblocks_sound.sound_stop()
    out.start(RECORD_RATE, 1)
    for piece in _recording:
        left = memoryview(piece)
        while len(left):
            left = left[(out.write(left) or 0) // 2:]
            time.sleep_ms(5)
    while out.queued():
        time.sleep_ms(5)
