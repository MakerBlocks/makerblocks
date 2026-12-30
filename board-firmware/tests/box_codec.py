# board: SPOTPEARS3LCD128BOX
# The loudspeaker behind the ES8311 (makerblocks_codec.py) in real time: "start sound" plays while the program goes on, the
# microphones, which have the same I2S, wait for the sound's end, a held tone stops for them, and the chip has the volume.
import i2s_in_time
from i2s_in_time import Clock, I2S, ms, pass_time, wav

import machine
import makerblocks as mb
import makerblocks_i2s
import makerblocks_sound as sound

i2s_in_time.done()
sound.SOUND_DIR = "."
values = [(i % 30000) + 1 for i in range(32000)]
wav("two.wav", values, 16000)


def heard():
    return [I2S.last.heard[i] for i in sorted(I2S.last.heard)]


t = ms()
mb.sound_play("two")
speaker = I2S.last
print("start sound: back after %d ms" % (ms() - t), "| waited in write()", speaker.waited, "| amplifier", machine.Pin.levels[46])
rounds = 0
while mb.sound_playing():
    pass_time(1000)
    rounds += 1
print("the program went round", rounds, "times; all heard", heard() == values)

t = ms()
mb.sound_play("two")
print("again on the same output", I2S.last is speaker, "back after %d ms" % (ms() - t))
pass_time(300000)
t = ms()
level = mb.mic_level()
print("the microphone waited %d ms for the sound's end" % (ms() - t - 200 - 64), "| all heard", len(speaker.heard) == 64000,
      "| speaker off", not speaker.alive, "| microphone on", I2S.last.mode == I2S.RX, "| playing", mb.sound_playing(), "timers", len(Clock.timers))
t = ms()
mb.mic_level()
print("then it listens at once", ms() - t < 100)

microphone = I2S.last
mb.tone_start(440)
pass_time(1000000)
tone = I2S.last
at = sorted(tone.heard)
print("a held tone: microphone off", not microphone.alive, "| heard after %d ms" % (at[0] / 16))
print("  without a gap", at[-1] - at[0] + 1 == len(at), "| full size, the chip has the volume", max(tone.heard.values()))
mb.set_volume(40)
pass_time(300000)
print("  volume 40: the samples stay", max(tone.heard[i] for i in sorted(tone.heard)[-1000:]), "| the chip", mb._volume)
mb.mic_level()
print("  the microphone ends it", not tone.alive, "timers", len(Clock.timers))

t = ms()
for _ in range(4):
    mb.play_tone(500, 250)
at = sorted(I2S.last.heard)
print("4 tones of 250 ms: %d ms" % (ms() - t), "| without a gap", at[-1] - at[0] + 1 == 16000)
mb.play_tone(500, 250, 8000)
print("another rate", I2S.last.rate, len(I2S.last.heard), "samples")
t = ms()
print("play_wav", mb.play_wav("two.wav"), "bytes, %d ms for 2000" % (ms() - t), heard() == values)
for percent, mute in ((40, 0), (0, 0), (40, 1)):
    mb.set_volume(percent)
    mb.set_speaker_mute(mute)
    mb.sound_play("two", True)
    print("a sound at volume %d%s: samples up to" % (percent, ", muted" if mute else ""), max(heard()[-16000:]), "| the chip", mb._volume)
mb.set_speaker_mute(0)
mb.set_volume(100)
mb.sound_play("two")
mb.audio_off()
print("audio_off", not I2S.last.alive, "playing", mb.sound_playing(), "timers", len(Clock.timers), "amplifier", machine.Pin.levels[46])
