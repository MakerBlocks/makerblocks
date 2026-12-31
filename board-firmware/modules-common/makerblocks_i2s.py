# makerblocks_i2s: a speaker behind an I2S amplifier without settings of its own (MAX98357A, NS4168), as a sound output
# for makerblocks_engines: tones, the project's sounds and WAV files. The volume is worked into the samples. The AI Dog
# and the watches have it in their firmware; the pack drv-i2s-speaker brings the same file to boards with header pins.
#
# write() never waits: it takes what machine.I2S has room for, so a sound plays on while the program does something else.
# machine.I2S does not say how much that is, so it is worked out from the time the samples take. (Its irq mode is not
# used: irq(None) can leave a lock taken, and the next deinit() then hangs the board.)
import machine
import time
from array import array

import makerblocks_adpcm
import makerblocks_engines

_gain = getattr(makerblocks_engines, "gain", int)  # an older firmware has none, and its sounds of the project neither
TONE_RATE = 16000
TICK_MS = 20
BUFFER = 8192  # bytes, a quarter of a second at 16 kHz
TONE_BUFFER = 4096  # for a held tone: what is first heard comes after a buffer of silence
PIECE = 256  # samples in one buffer of machine.I2S


def tone_samples(freq_hz, rate=TONE_RATE, amplitude=30000, min_samples=1024):
    """Whole periods of a 16-bit tone, at least min_samples long: a square wave with ramps for edges, which a small
    speaker plays louder than a sine."""
    period = max(2, rate // max(1, freq_hz))
    n = period * max(1, (min_samples + period - 1) // period)
    half = period // 2
    ramp = max(1, period // 16)
    buf = array("h", bytearray(n * 2))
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
        buf[i] = v
    return buf


# The original ESP32 sends the samples of one channel in the order 1 0 3 2. As machine code: there are up to 48000 a second.
_SWAP = """
import micropython

@micropython.viper
def swap(buf: ptr32, pairs: int):
    for i in range(pairs):
        v = buf[i]
        buf[i] = (v << 16) | ((v >> 16) & 0xFFFF)
"""


def _swapper():
    """What puts samples of one channel into the order the chip sends them in; None where that is their own."""
    try:
        import esp32
    except ImportError:
        return None
    if not hasattr(esp32, "raw_temperature"):  # which only the original ESP32 has
        return None
    names = {}
    exec(_SWAP, names)
    return names["swap"]


class I2sOutput:
    sampled = True

    def __init__(self, sck, ws, sd, i2s_id=0, loudest=20000):
        self._pins = (sck, ws, sd)
        self._id = i2s_id
        self._loudest = loudest  # of a tone, of 32767
        self._swap = _swapper()
        self._i2s = None
        self._format = None  # (rate, channels)
        self._size = 0  # bytes of its buffers
        self._holds = 0  # samples (of each channel) that fit into the buffers
        self._over = 0  # when (ticks_us) all that was written has been heard
        self.volume = 100
        self._tone = None
        self._tone_pos = 0
        self._tone_timer = None

    def _make(self, rate, channels, buffer):
        """The machine.I2S to write to; a board whose amplifier needs more than that has its own."""
        I2S = machine.I2S
        sck, ws, sd = self._pins
        return I2S(self._id, sck=machine.Pin(sck), ws=machine.Pin(ws), sd=machine.Pin(sd), mode=I2S.TX, bits=16,
                   format=I2S.STEREO if channels == 2 else I2S.MONO, rate=rate, ibuf=buffer)

    def _open(self, rate, channels, buffer=BUFFER):
        if self._i2s is not None and (self._format != (rate, channels) or buffer > self._size and not self._ahead()):
            self.release()
        if self._i2s is None:
            try:
                self._i2s = self._make(rate, channels, buffer)
            except OSError:  # no memory for so much
                if buffer <= BUFFER:
                    raise
                buffer = BUFFER
                self._i2s = self._make(rate, channels, buffer)
            self._size = buffer
            self._format = (rate, channels)
            self._holds = max(2, buffer // (PIECE * 2 * channels)) * PIECE
            # it starts with its buffers full of silence
            self._over = time.ticks_add(time.ticks_us(), self._holds * 1000000 // rate)
        return self

    def release(self):
        """Off at once: what is still to be heard is dropped, and the amplifier, without a clock, is silent."""
        if self._i2s is not None:
            self._i2s.deinit()
            self._i2s = None
            self._format = None

    def _ahead(self):
        """How many samples are still to be heard."""
        if self._i2s is None:
            return 0
        left = time.ticks_diff(self._over, time.ticks_us())
        ahead = left // 100 * self._format[0] // 10000
        # more than fits: the clock has gone round since the last sound
        return ahead if 0 < ahead <= self._holds + 2 * PIECE else 0

    def start(self, rate, channels=1, ms=0):
        """Run at this rate; a new rate or number of channels restarts it. ms: how much sound the buffers should hold, for a
        program that cannot write so often."""
        self.tone_stop()
        rate, channels = int(rate), int(channels)
        return self._open(rate, channels, max(BUFFER, rate * 2 * channels * int(ms) // 1000))

    def write(self, buf):
        """Take as many of the 16-bit samples as there is room for, whose volume is right already; returns the bytes."""
        if self._i2s is None:
            return 0
        view = memoryview(buf)
        size = view.itemsize
        rate, channels = self._format
        frame = 2 * channels
        ahead = self._ahead()
        n = min(len(view) * size // frame, self._holds - 2 * PIECE - ahead)
        pairs = self._swap is not None and channels == 1
        if pairs and n > 1:
            n &= ~1
        if n <= 0:
            return 0
        part = view[: n * frame // size]
        if pairs:
            part = bytearray(part) if n > 1 else bytearray(part) + b"\0\0"
            self._swap(part, len(part) // 4)
        self._i2s.write(part)
        if not ahead:
            self._over = time.ticks_add(time.ticks_us(), PIECE * 1000000 // rate)
        self._over = time.ticks_add(self._over, n * 1000000 // rate)
        return n * frame

    def queued(self):
        """The bytes still to be heard."""
        return self._ahead() * 2 * self._format[1] if self._i2s is not None else 0

    def _write_all(self, buf):
        view = memoryview(buf)
        while len(view):
            n = self.write(view)
            view = view[n:]
            if not n:
                time.sleep_ms(5)

    def _wait(self, ms=0):
        """Until no more than so many milliseconds are still to be heard."""
        while self._i2s is not None and self._ahead() > self._format[0] * ms // 1000:
            time.sleep_ms(5)

    def stop(self):
        """Silent at once."""
        self.tone_stop()
        if self._ahead():
            self.release()

    def deinit(self):
        self.tone_stop()
        self.release()

    def set_volume(self, percent):
        self.volume = max(0, min(100, int(percent)))
        if self._tone is not None:  # a tone that goes on changes with it
            self._tone = memoryview(bytes(self._samples(self._freq)))

    def _samples(self, freq, rate=TONE_RATE):
        return tone_samples(freq, rate, self._loudest * _gain(self.volume) // 100)

    def tone(self, freq, ms, rate=TONE_RATE):
        """A tone for ms milliseconds; returns just before its end, so that the next one follows without a gap."""
        self.tone_stop()
        self._open(rate, 1)
        buf = memoryview(bytes(self._samples(int(freq), rate)))
        left = rate * int(ms) // 1000 * 2
        while left > 0:
            part = buf[: min(left, len(buf))]
            self._write_all(part)
            left -= len(part)
        self._wait(2 * TICK_MS)

    def tone_start(self, freq):
        """A tone that goes on until tone_stop()."""
        freq = int(freq)
        self.tone_stop()
        if freq <= 0:
            return
        self._freq = freq
        self._open(TONE_RATE, 1, TONE_BUFFER)
        self._tone = memoryview(bytes(self._samples(freq)))
        self._tone_pos = 0
        self._feed(None)
        self._tone_timer = machine.Timer(-1)
        self._tone_timer.init(mode=machine.Timer.PERIODIC, period=TICK_MS, callback=self._feed)

    def _feed(self, _):
        while self._tone is not None:
            n = self.write(self._tone[self._tone_pos:])
            if not n:
                return
            self._tone_pos = (self._tone_pos + n) % len(self._tone)

    def tone_stop(self):
        if self._tone_timer is not None:
            self._tone_timer.deinit()
            self._tone_timer = None
        if self._tone is not None:
            self._tone = None
            self.release()

    def play_wav(self, path):
        """Play a WAV file to its end: 16-bit PCM, or the mono IMA ADPCM the editor keeps a project's sounds as."""
        with open(path, "rb") as f:
            channels, rate, bits, offset, size = wav_info(f)
            if bits == 4:
                import makerblocks_sound

                size = makerblocks_sound.play_adpcm(path, self.start, _gain(self.volume))
            elif bits != 16 or channels not in (1, 2):
                raise ValueError("play_wav: only 16-bit mono/stereo PCM (got %d-bit, %d ch)" % (bits, channels))
            else:
                self.start(rate, channels)
                f.seek(offset)
                buf = memoryview(bytearray(4096))
                left = size
                while left > 0:
                    n = f.readinto(buf[: min(left, 4096)])
                    if not n:
                        break
                    if self.volume != 100:
                        makerblocks_adpcm.scale(buf[:n], _gain(self.volume))
                    self._write_all(buf[: n & ~(2 * channels - 1)])
                    left -= n
        self._wait()
        return size


def setup(n, din, bclk, lrc, kind="speaker"):
    """Speaker #n: an amplifier on three header pins, as an output of the Sound blocks. The Bluetooth sound pack has an
    adapter there, another kind of output."""
    n = int(n)
    name = makerblocks_engines._label
    for other, i, _ in makerblocks_engines.engines():
        if other in ("pdm", "speaker", "bluetooth") and (other, i) != (kind, n):
            raise RuntimeError("%s: %s has the sound hardware; use one of the two" % (name(kind, n), name(other, i)))
    pins = [makerblocks_engines.pin_gpio(pin) for pin in (din, bclk, lrc)]
    makerblocks_engines.disable(kind, n)
    makerblocks_engines._claim(tuple(zip(pins, ("DIN", "BCLK", "LRC"))), kind, n)
    return makerblocks_engines.register_sound_output(kind, n, I2sOutput(pins[1], pins[2], pins[0]))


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
