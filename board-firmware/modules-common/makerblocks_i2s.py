# makerblocks_i2s: a speaker behind an I2S amplifier without settings of its own (MAX98357A), as a sound output for
# makerblocks_engines: tones, the project's sounds and WAV files. The volume is worked into the samples.
#
# Like the LCD BOX's codec output, without the codec. A tone that goes on is fed by a timer, not by I2S's irq mode.
import machine
from array import array

import makerblocks_adpcm


def tone_samples(freq_hz, rate, amplitude, min_samples=1024):
    """Whole periods of a 16-bit stereo tone, at least min_samples frames long: a square wave with ramps for edges, which a
    small speaker plays louder than a sine."""
    period = max(2, rate // max(1, freq_hz))
    n = period * max(1, (min_samples + period - 1) // period)
    half = period // 2
    ramp = max(1, period // 16)
    buf = array("h", bytearray(n * 4))
    for i in range(n):
        k = i % period
        if k < ramp:
            v = -amplitude + 2 * amplitude * k // ramp
        elif k < half:
            v = amplitude
        elif k < half + ramp:
            v = amplitude - 2 * amplitude * (k - half) // ramp
        else:
            v = -amplitude
        buf[2 * i] = v
        buf[2 * i + 1] = v
    return buf


class I2sOutput:
    sampled = True
    TONE_RATE = 16000
    TONE_AMPLITUDE = 20000
    TONE_TICK_MS = 20
    TONE_SLICE_BYTES = 1600  # 25 ms of 16 kHz stereo: a little more than a tick, so the output never runs dry
    QUIET = 1024  # bytes of silence after a sound, or the amplifier repeats its end

    def __init__(self, sck, ws, sd, i2s_id=0):
        self._pins = (sck, ws, sd)
        self._id = i2s_id
        self._i2s = None
        self._format = None  # (rate, channels)
        self.volume = 100
        self._tone = None
        self._tone_pos = 0
        self._tone_timer = None

    def start(self, rate, channels=1):
        """Run at this rate; a new rate or number of channels restarts it."""
        self.tone_stop()
        return self._open(int(rate), int(channels))

    def _open(self, rate, channels):
        if self._i2s is not None and self._format != (rate, channels):
            self._release()
        if self._i2s is None:
            I2S = machine.I2S
            sck, ws, sd = self._pins
            self._i2s = I2S(self._id, sck=machine.Pin(sck), ws=machine.Pin(ws), sd=machine.Pin(sd), mode=I2S.TX, bits=16,
                            format=I2S.STEREO if channels == 2 else I2S.MONO, rate=rate, ibuf=8192)
            self._format = (rate, channels)
        return self

    def _release(self):
        if self._i2s is not None:
            self._i2s.deinit()
            self._i2s = None
            self._format = None

    def write(self, buf):
        """16-bit samples whose volume is right already."""
        return self._i2s.write(buf) if self._i2s is not None else 0

    def stop(self):
        self.tone_stop()
        self._release()

    def set_volume(self, percent):
        self.volume = max(0, min(100, int(percent)))
        if self._tone is not None:  # a tone that goes on changes at once
            self.tone_start(self._freq)

    def _samples(self, freq):
        return tone_samples(freq, self.TONE_RATE, self.TONE_AMPLITUDE * self.volume // 100)

    def tone(self, freq, ms):
        """A tone for ms milliseconds; returns when it is over."""
        freq, ms = int(freq), int(ms)
        self.tone_stop()
        out = self._open(self.TONE_RATE, 2)
        buf = memoryview(bytes(self._samples(freq)))
        left = self.TONE_RATE * ms // 1000 * 4
        while left > 0:
            left -= out.write(buf[:min(left, len(buf))])
        out.write(bytes(self.QUIET))

    def tone_start(self, freq):
        freq = int(freq)
        self.tone_stop()
        if freq <= 0:
            return
        self._freq = freq
        self._open(self.TONE_RATE, 2)
        self._tone = memoryview(bytes(self._samples(freq)))
        self._tone_pos = 0
        self._feed(None)
        self._feed(None)  # two slices waiting before the first tick
        self._tone_timer = machine.Timer(-1)
        self._tone_timer.init(mode=machine.Timer.PERIODIC, period=self.TONE_TICK_MS, callback=self._feed)

    def _feed(self, _):
        tone = self._tone
        if tone is None or self._i2s is None:
            return
        left = self.TONE_SLICE_BYTES
        while left > 0:
            n = min(left, len(tone) - self._tone_pos)
            self._i2s.write(tone[self._tone_pos:self._tone_pos + n])
            self._tone_pos = (self._tone_pos + n) % len(tone)
            left -= n

    def tone_stop(self):
        if self._tone_timer is not None:
            self._tone_timer.deinit()
            self._tone_timer = None
        if self._tone is not None:
            self._tone = None
            self._release()

    def play_wav(self, path):
        """Play a WAV file to its end: 16-bit PCM, or the mono IMA ADPCM the editor keeps a project's sounds as."""
        with open(path, "rb") as f:
            channels, rate, bits, offset, size = wav_info(f)
            if bits == 4:
                import makerblocks_sound

                return makerblocks_sound.play_adpcm(path, self.start, self.volume)
            if bits != 16 or channels not in (1, 2):
                raise ValueError("play_wav: only 16-bit mono/stereo PCM (got %d-bit, %d ch)" % (bits, channels))
            self.start(rate, channels)
            f.seek(offset)
            mv = memoryview(bytearray(4096))
            left = size
            while left > 0:
                n = f.readinto(mv[:min(left, 4096)])
                if not n:
                    break
                part = mv[:n]
                if self.volume != 100:
                    makerblocks_adpcm.scale(part, self.volume)
                self.write(part)
                left -= n
            self.write(bytes(self.QUIET))
        return size


def wav_info(f):
    """(channels, rate, bits, data_offset, data_size) from an open RIFF/WAVE file."""
    import struct

    riff = f.read(12)
    if len(riff) < 12 or riff[0:4] != b"RIFF" or riff[8:12] != b"WAVE":
        raise ValueError("not a WAV file")
    channels = rate = bits = None
    while True:
        hdr = f.read(8)
        if len(hdr) < 8:
            raise ValueError("WAV without data chunk")
        cid, size = struct.unpack("<4sI", hdr)
        if cid == b"fmt ":
            fmt = f.read(size)
            _, channels, rate, _, _, bits = struct.unpack("<HHIIHH", fmt[:16])
            if size & 1:
                f.read(1)
        elif cid == b"data":
            if channels is None:
                raise ValueError("WAV data before fmt")
            return channels, rate, bits, f.tell(), size
        else:
            f.seek(size + (size & 1), 1)
