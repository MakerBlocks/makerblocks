# board: SPOTPEARS3LCD128BOX
# record_wav records into memory and writes the file at the end (TODO 117, measured on the BOX 2026-12-13): a flash
# write of a 4 KB chunk (64 ms of sound) took 92 ms, so writing as the sound came let the input overflow and the
# recording had gaps. (The tone feed's tearing waits for the C audio feed, TODO 119.)
import machine
import makerblocks as sp

events = []
class FakeFile:
    def __init__(self, path, mode):
        self.data = bytearray()
    def __enter__(self):
        return self
    def __exit__(self, *a):
        pass
    def write(self, b):
        events.append(("write", len(b), machine.I2S.instances[-1].reads))
        self.data += bytes(b)
        return len(b)
    def seek(self, *a):
        pass
files = []
def fake_open(path, mode="r"):
    f = FakeFile(path, mode)
    files.append(f)
    return f
sp.open = fake_open
n = sp.record_wav("/rec.wav", 1000)
del sp.open
rx = machine.I2S.instances[-1]
data_writes = [e for e in events if e[1] > 44]
print("record_wav: all reads before the data is written", bool(data_writes) and all(e[2] == rx.reads for e in data_writes),
      "| bytes", n == 16000 * 4, "| file = header + data", len(files[-1].data) == 44 + n)

# A quiet recording is made louder: up to _REC_PEAK, by at most _REC_MAX_GAIN, and never quieter (TODO 118).
import struct


def loudest(peak):
    machine.I2S.rx_pattern = struct.pack("<4h", peak, 0, -peak, 0)
    sp.record_wav("rec.wav", 10)
    with open("rec.wav", "rb") as f:
        sp.wav_info(f)
        data = struct.unpack("<160h", f.read(320))
    return max(data), min(data)


for peak in (0, 100, 1196, 2000, 30000):
    print("recorded at", peak, "-> file", loudest(peak))

# play_wav also plays the files the editor stores a project's sounds as: mono IMA ADPCM (TODO 124).
import makerblocks_adpcm

wave = [0, 4000, 8000, 4000, 0, -4000, -8000, -4000] * 150
with open("hello.wav", "wb") as f:
    f.write(makerblocks_adpcm.encode_wav(wave, 16000))
size = sp.play_wav("hello.wav")
tx = machine.I2S.instances[-1]
pcm = b"".join(tx.written)
print("play_wav ADPCM: bytes read", size, "mono", tx.format == machine.I2S.MONO, "rate", tx.rate, "samples", len(pcm) // 2,
      "loudest", max(struct.unpack("<1200h", pcm[:2400])) > 6000)

# The microphone's first 200 ms after it is switched on are dropped; an input that already runs loses nothing.
sp.audio_off()
sp._i2s_in(16000)
rx = machine.I2S.instances[-1]
first = rx.reads
sp._i2s_in(16000)
print("settling: 2048-byte reads", first, "for 200 ms", first * 2048 >= 16000 * 4 // 5, "| again", rx.reads - first)
