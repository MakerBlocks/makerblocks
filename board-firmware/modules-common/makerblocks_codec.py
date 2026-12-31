# makerblocks_codec: the loudspeaker behind an audio chip (the ES8311 of the LCD 1.28 BOX, the AMOLED 1.43 and the ESP32-P4 board)
# as a sound output. What plays, and when, is makerblocks_i2s; what such a chip needs beside it is here: a master clock, its
# registers for the sample rate and the volume, and the I2S controller, which the microphones use too, one of the two at a time.
import machine
import sys
import time

import makerblocks_i2s


class CodecOutput(makerblocks_i2s.I2sOutput):
    own_volume = True  # the chip turns the sound down, so makerblocks_sound leaves the samples as they are

    def __init__(self, sck, ws, sd, mck, i2s_id, codec, set_volume, microphone_off):
        """codec(rate) sets the chip up for a sample rate, set_volume(percent) is its volume, microphone_off() frees the I2S."""
        super().__init__(sck, ws, sd, i2s_id, loudest=30000)
        self._mck = mck
        self._codec = codec
        self._set_volume = set_volume
        self._microphone_off = microphone_off

    def _make(self, rate, channels, buffer):
        self._microphone_off()
        I2S = machine.I2S
        sck, ws, sd = self._pins
        return I2S(self._id, sck=machine.Pin(sck), ws=machine.Pin(ws), sd=machine.Pin(sd), mck=machine.Pin(self._mck), mode=I2S.TX,
                   bits=16, format=I2S.STEREO if channels == 2 else I2S.MONO, rate=rate, ibuf=buffer)

    def _open(self, rate, channels, buffer=makerblocks_i2s.BUFFER):
        super()._open(rate, channels, buffer)
        self._codec(rate)
        return self

    def set_volume(self, percent):
        """In the chip: the samples keep their full size (volume stays 100)."""
        self._set_volume(percent)

    def make_way(self):
        """For the microphone: what was started plays to its end, a held tone stops, and the I2S is free."""
        sound = sys.modules.get("makerblocks_sound")
        if sound is not None and sound._cur is not None and sound._cur["out"] is self:
            while sound.sound_playing():
                time.sleep_ms(5)
        if self._tone is None:
            self._wait()
        self.deinit()
