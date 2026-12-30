# board: ESP32S3DEVKIT
# The audio-streams pack: the microphone, its recording in a file, and what a board says whose chip can only play or listen.
from streams_in_time import *


class Mic:
    """Its samples come in time: 32 bits, one channel, a tone and a constant offset; or 16 bits, two channels."""

    def __init__(self, wide):
        self.wide, self.at, self.since = wide, 0, ms()

    def readinto(self, buf):
        n = len(buf) // 4
        there = int((ms() - self.since) * 16) - self.at
        if there < n:
            Clock.us += (n - there) * 62
        values = [int(3000 * sin(2 * pi * 500 * i / 16000)) + 2000 for i in range(self.at, self.at + n)]
        self.at += n
        buf[:] = bytes(array("i", [v << 12 for v in values]) if self.wide else array("h", [v for v in values for _ in (0, 1)]))
        return len(buf)


print("== a microphone of its own")
mic = Mic(True)
sys.modules["i2s_mic"] = type("i2s_mic", (), {"_i2s": mic})
print(streams.open_microphone(1))
streams.record(1, "said.wav")
pass_time(2000000)
print("%.1f s" % streams.position(1), "level", streams.loudness(1))
streams.stop(1)
streams.open_file(2, "said.wav")
play(2)
until_over(2)
got, gaps = heard()
print("%.1f s" % (len(got) / 16000), "rounds in a second", rounds(got[8000:24000]), "level", loud(got[8000:24000]), "middle", abs(sum(got[8000:24000]) // 16000) < 20)

print("== none, and one on the speaker's chip")
del sys.modules["i2s_mic"]
import makerblocks

print(streams.open_microphone(1))
makerblocks._i2s_rx = None


def listen(rate):
    makerblocks._i2s_rx = Mic(False)


makerblocks._i2s_in = listen
print(streams.open_microphone(1), streams.open_file(2, "said.wav"))
streams.mix(1, 2, 3)
for n in (1, 3):
    try:
        streams.play(n)
    except RuntimeError as e:
        print(e)
streams.stop(3)
streams.open_microphone(1)
streams.loudness(1)
pass_time(1000000)
print("%.1f s" % streams.position(1), "level", streams.loudness(1))
streams.stop(1)
