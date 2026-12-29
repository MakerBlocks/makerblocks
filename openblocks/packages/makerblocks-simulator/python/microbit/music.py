# The micro:bit's `music`, as in its MicroPython (src/codal_port/modmusic.c).
import _machine
import _sim
import math
import time

import _microbit_pins as _pins
from _microbit_data import TUNES

for _name, _tune in TUNES.items():
    globals()[_name] = tuple(_tune.split())

# the silence between two notes, in milliseconds
_GAP = 10
# microseconds of a turn in octave 4, from A on
_PERIODS = (2273, 2025, 3822, 3405, 3034, 2863, 2551)
_SHARPS = (2145, 0, 3608, 3214, 0, 2703, 2408)

_IDLE, _NEXT, _END = range(3)
_state = _IDLE
_until = 0
_notes = ()
_at = 0
_loop = False
_period = 0
_is_on = False
_timer = _machine.Timer()


def reset():
    global _bpm, _ticks, _octave, _duration
    _bpm = 120
    _ticks = 4
    _octave = 4
    _duration = 4


reset()


def _sound():
    """Bring what it plays to the pins. A square wave that is quieter is a narrower one here."""
    wide = 0
    if _is_on and _period and _pins.volume:
        wide = math.asin(_pins.volume / 255) / math.pi
    for id in _pins.outputs():
        _sim.pwm(id, 1000000 / _period if wide else 0, int(wide * 65535))


def _tone(is_on, period=None):
    global _is_on, _period
    _is_on = is_on
    if period is not None:
        _period = period
    _sound()


def _is_busy():
    return _state != _IDLE


_pins.on_change.append(lambda: _is_on and _sound())
_pins.is_sounding.append(_is_busy)


def _start(note):
    """Play a note as `c#5:4`; how long it sounds, in milliseconds."""
    global _octave, _duration
    letter = (ord(note[0]) & 31) - 1
    at = 1
    down = 0
    sharp = note[at : at + 1] in ("#", "b")
    if sharp:
        if note[at] == "b":
            letter = (letter - 1) % 7
            down = 1 if letter == 1 else 0
        at += 1
    if at < len(note) and note[at] != ":":
        _octave = ord(note[at]) & 15
        at += 1
    if note[at : at + 1] == ":" and at + 1 < len(note):
        _duration = 0
        for c in note[at + 1 : at + 3]:
            _duration = _duration * 10 + (ord(c) & 15)
    if letter < 7:
        up = _octave - down - 4
        period = (_SHARPS if sharp else _PERIODS)[letter]
        _tone(True, period >> up if up >= 0 else period << -up)
    else:
        _tone(False)
    return max(_GAP, 60000 // _bpm // _ticks * _duration - _GAP)


def _step(_=None):
    """What comes next: the end of a note, or a new one."""
    global _state, _until, _at
    if _state == _END:
        _tone(False)
        _until += _GAP
        _state = _NEXT
    elif _state == _NEXT:
        if _at >= len(_notes):
            if not _loop or not _notes:
                _state = _IDLE
                return
            _at = 0
        note = _notes[_at]
        if not isinstance(note, (str, bytes)):
            print("TypeError: expecting a str for note")
            _state = _IDLE
            return
        _until += _start(note)
        _at += 1
        _state = _END


def _wait():
    return max(0, _until - time.ticks_ms())


def _behind(_=None):
    """Go on beside the program."""
    _step()
    if _state != _IDLE:
        _timer.init(mode=_machine.Timer.ONE_SHOT, period=max(1, _wait()), callback=_behind)


def _go(wait):
    if not wait:
        _behind()
        return
    try:
        while _state != _IDLE:
            time.sleep_ms(_wait())
            _step()
    except BaseException:
        _silence()
        raise


def _silence():
    global _state
    _state = _IDLE
    _timer.deinit()
    _tone(False)


def play(music, pin=_pins.pin0, wait=True, loop=False):
    global _octave, _duration, _state, _until, _notes, _at, _loop
    _octave = 4
    _duration = 4
    _timer.deinit()
    _state = _IDLE
    _pins.select_sound_pin(pin, "music")
    _notes = (music,) if isinstance(music, (str, bytes)) else tuple(music)
    _loop = loop
    _at = 0
    _until = time.ticks_ms()
    _state = _NEXT
    _go(wait)


def pitch(frequency, duration=-1, pin=_pins.pin0, wait=True):
    global _state, _until, _notes, _at, _loop
    _timer.deinit()
    _state = _IDLE
    _pins.select_sound_pin(pin, "music")
    if frequency < 0:
        raise ValueError("invalid pitch")
    _tone(True, 1000000 / frequency if frequency else None)
    if duration < 0:
        return
    _notes = ()
    _at = 0
    _loop = False
    _until = time.ticks_ms() + duration
    _state = _END
    if wait:
        _go(True)
    else:
        _timer.init(mode=_machine.Timer.ONE_SHOT, period=max(1, duration), callback=_behind)


def stop(pin=_pins.pin0):
    _pins.select_sound_pin(pin, "music")
    _silence()


def set_tempo(*, ticks=0, bpm=0):
    global _ticks, _bpm
    _ticks = ticks or _ticks
    _bpm = bpm or _bpm


def get_tempo():
    return (_bpm, _ticks)
