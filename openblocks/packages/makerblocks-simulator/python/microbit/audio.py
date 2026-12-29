# The micro:bit's `audio`, as in its MicroPython (src/codal_port/modaudio.c and microbit_soundeffect.c). Its sampled sound comes out
# of the pretend sampled output (src/pdm-port.ts); src/sound-effect.ts makes the samples of a sound effect.
import _machine
import _sound
import struct
import time
from binascii import hexlify

import _microbit_pins as _pins
from _microbit_data import SOUNDS

_RATE = 7812
# frames that are fetched ahead: a little more than two of the output's buffers
_AHEAD = 20

_source = None
_timer = _machine.Timer()


class MicroBitSound:
    def __init__(self, name):
        self._name = name

    def __repr__(self):
        return "Sound('%s')" % self._name


for _name in SOUNDS:
    setattr(MicroBitSound, _name.upper(), MicroBitSound(_name))


class AudioFrame:
    def __init__(self):
        self._data = bytearray(b"\x80" * 32)

    def __len__(self):
        return 32

    def _at(self, i):
        if not 0 <= i < 32:
            raise ValueError("index out of bounds")
        return i

    def __getitem__(self, i):
        return self._data[self._at(i)]

    def __setitem__(self, i, value):
        self._at(i)
        if not 0 <= value <= 255:
            raise ValueError("value out of range")
        self._data[i] = value

    def copyfrom(self, other):
        data = bytes(other._data if isinstance(other, AudioFrame) else other)[:32]
        self._data[: len(data)] = data

    def _put(self, f):
        for i in range(32):
            self._data[i] = min(255, max(0, f(i)))
        return self

    def _copy(self):
        frame = AudioFrame()
        frame._data[:] = self._data
        return frame

    def __iadd__(self, other):
        return self._put(lambda i: self._data[i] + other._data[i] - 128)

    def __isub__(self, other):
        return self._put(lambda i: self._data[i] - other._data[i] + 128)

    def __imul__(self, n):
        return self._put(lambda i: int((self._data[i] - 128) * n) + 128)

    def __add__(self, other):
        frame = self._copy()
        frame += other
        return frame

    def __sub__(self, other):
        frame = self._copy()
        frame -= other
        return frame

    def __mul__(self, n):
        frame = self._copy()
        frame *= n
        return frame


# where each value is in the 72 digits of a sound effect, and how many digits it has
_PLACES = {
    "freq_start": (5, 4),
    "freq_end": (18, 4),
    "duration": (9, 4),
    "vol_start": (1, 4),
    "vol_end": (26, 4),
    "waveform": (0, 1),
    "fx": (34, 2),
    "shape": (13, 2),
}
_NAMES = {
    "waveform": ("WAVEFORM_SINE", "WAVEFORM_SAWTOOTH", "WAVEFORM_TRIANGLE", "WAVEFORM_SQUARE", "WAVEFORM_NOISE"),
    "fx": ("FX_NONE", "FX_VIBRATO", "FX_TREMOLO", "FX_WARBLE"),
    "shape": {1: "SHAPE_LINEAR", 2: "SHAPE_CURVE", 18: "SHAPE_LOG"},
}


class SoundEffect:
    WAVEFORM_SINE = 0
    WAVEFORM_SAWTOOTH = 1
    WAVEFORM_TRIANGLE = 2
    WAVEFORM_SQUARE = 3
    WAVEFORM_NOISE = 4
    SHAPE_LINEAR = 1
    SHAPE_CURVE = 2
    SHAPE_LOG = 18
    FX_NONE = 0
    FX_VIBRATO = 1
    FX_TREMOLO = 2
    FX_WARBLE = 3

    def __init__(self, freq_start=500, freq_end=2500, duration=500, vol_start=255, vol_end=0, waveform=3, fx=0, shape=18):
        self._text = "0" * 30 + "0128" + "00" + "0001" + "0024" + "0" * 28
        self.freq_start = freq_start
        self.freq_end = freq_end
        self.duration = duration
        self.vol_start = vol_start
        self.vol_end = vol_end
        self.waveform = waveform
        self.fx = fx
        self.shape = shape

    def _get(self, name):
        at, digits = _PLACES[name]
        value = int(self._text[at : at + digits])
        return (value * 255 + 511) // 1023 if name.startswith("vol") else value

    def _set(self, name, value):
        at, digits = _PLACES[name]
        most = 255 if name.startswith("vol") else 10**digits - 1
        if not 0 <= value <= most:
            raise ValueError("maximum value is %d" % most)
        if name.startswith("vol"):
            value = (value * 1023 + 127) // 255
        self._text = self._text[:at] + "%0*d" % (digits, value) + self._text[at + digits :]

    @staticmethod
    def _from_string(text):
        effect = SoundEffect()
        effect._text = (text + "0" * 72)[:72]
        return effect

    def copy(self):
        return SoundEffect._from_string(self._text)

    def __repr__(self):
        return "SoundEffect(%s)" % ", ".join(str(self._get(name)) for name in
                                             ("freq_start", "freq_end", "duration", "vol_start", "vol_end", "waveform", "fx", "shape"))

    def __str__(self):
        said = []
        for name in ("freq_start", "freq_end", "duration", "vol_start", "vol_end", "waveform", "fx", "shape"):
            value = self._get(name)
            names = _NAMES.get(name, {})
            if name == "shape":
                value = names.get(value, value)
            elif names:
                value = names[value]
            said.append("%s=%s" % (name, value))
        return "SoundEffect(%s)" % ", ".join(said)


for _name in _PLACES:
    setattr(SoundEffect, _name, property(lambda self, name=_name: self._get(name), lambda self, value, name=_name: self._set(name, value)))


def is_playing():
    return _source is not None or _sound.pdm_queued() > 0


def _reroute():
    if is_playing():
        _sound.play_volume(_pins.volume / 255)
        _sound.play_on(*_places())


_pins.is_sounding.append(is_playing)
_pins.on_change.append(_reroute)


def _places():
    return (_pins.outputs() + [-1, -1])[:2]


def stop():
    global _source
    _source = None
    _timer.deinit()
    _sound.pdm_stop()


def _feed(_=None):
    """Fetch the next frames, so that the output does not run dry."""
    global _source
    while _source is not None and _sound.pdm_queued() < _AHEAD * 64:
        try:
            frame = next(_source)
        except StopIteration:
            _source = None
            _timer.deinit()
            return
        if not isinstance(frame, AudioFrame):
            stop()
            raise TypeError("not an AudioFrame")
        _sound.pdm_write(hexlify(struct.pack("<32h", *((n - 128) * 256 for n in frame._data))).decode())


def play(source, wait=True, pin=_pins.pin0, return_pin=None):
    global _source
    if return_pin is not None:
        raise ValueError("return_pin not supported")
    if is_playing():
        stop()
    _pins.select_sound_pin(pin, "audio")
    effects = None
    if isinstance(source, MicroBitSound):
        effects = SOUNDS[source._name]
    elif isinstance(source, SoundEffect):
        effects = source._text
    elif isinstance(source, (tuple, list)) and source and isinstance(source[0], SoundEffect):
        effects = ",".join(effect._text for effect in source)
    if effects is None:
        source = iter(source)
    _sound.play_volume(_pins.volume / 255)
    if effects is not None:
        _sound.play_effects(*_places(), effects)
    else:
        _sound.pdm_start(_places()[0], _RATE)
        _sound.play_on(*_places())
        _source = source
        _feed()
        if not wait:
            _timer.init(period=16, callback=_feed)
    if wait:
        try:
            while is_playing():
                time.sleep_ms(5)
                _feed()
        except BaseException:
            stop()
            raise
