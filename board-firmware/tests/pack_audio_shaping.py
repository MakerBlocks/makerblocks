# board: SPOTPEARS3AIDOG
# The audio-streams pack: volume, effects, mixing, and what a program can hear in a stream.
from streams_in_time import *

with open("tone.mp3", "wb") as f:
    f.write(MP3)
wav("long.wav", tone(300, 24000, 16000), 16000)

print("== volume, fade and effects")


def effect(make, freq=1000):
    wav("e.wav", tone(freq, 9600, 16000), 16000)
    streams.open_file(3, "e.wav")
    streams.plain(3)
    make()
    play(3)
    until_over(3)
    got = heard()[0]
    return loud(got[6400:]), max(got[1600:])


print("plain", effect(lambda: None))
print("volume 50", effect(lambda: streams.set_level(3, 50)))
print("too loud", effect(lambda: streams.set_level(3, 500), 100)[1])
print("bass +6 at 60 Hz", effect(lambda: streams.tone(3, 6, 0), 60)[0], "| at 1000", effect(lambda: streams.tone(3, 6, 0))[0])
print("treble -12 at 7000 Hz", effect(lambda: streams.tone(3, 0, -12), 7000)[0], "| at 1000", effect(lambda: streams.tone(3, 0, -12))[0])
print("keep below 500", effect(lambda: streams.keep_below(3, 500)), "above 500", effect(lambda: streams.keep_above(3, 500)), "between",
      effect(lambda: streams.keep_between(3, 500, 2000)))
print("robot", effect(lambda: streams.robot(3)))
print("limiter 20", effect(lambda: streams.limiter(3, 20))[1])
print("gate 95", effect(lambda: streams.gate(3, 95)), "gate 50", effect(lambda: streams.gate(3, 50)))
wav("click.wav", [16000] + [0] * 15999, 16000)
streams.open_file(3, "click.wav")
streams.plain(3)
streams.echo(3, 250, 50)
play(3)
until_over(3)
print("echoes", [(i, v) for i, v in enumerate(heard()[0]) if v])
streams.open_file(3, "long.wav")
streams.plain(3)
play(3)
pass_time(500000)
streams.set_level(3, 0, 1)
until_over(3)
got = heard()[0]
print("a fade", [loud(got[i:i + 1600]) for i in range(0, 24000, 3200)])

print("== a mix of 16000 Hz and stereo 22050 Hz")
wav("one.wav", tone(400, 16000, 16000, 5000), 16000)
streams.open_file(1, "one.wav")
streams.open_file(2, "tone.mp3")
streams.plain(1)
streams.mix(1, 2, 3)
streams.plain(3)
try:
    play(1)
except RuntimeError as e:
    print(e)
play(3)
pass_time(300000)
print("rate", I2S.last.rate, "| both", streams.loudness(3) > streams.loudness(1) > 50, streams.title(3))
until_over(3)
got, gaps = heard()
print("%.1f s" % (len(got) / 22050), "gaps", gaps, "| the second alone: rounds", [rounds(got[i:i + 3200]) * 22050 // 3200 for i in range(22050, 60000, 6400)])

print("== listening")
wav("note.wav", tone(440, 16000, 16000) + tone(880, 16000, 16000), 16000)
streams.open_file(1, "note.wav")
print(streams.pitch(1), streams.pitch_heard(1, 880))
found = []
for i in range(230):
    pass_time(10000)
    if i % 50 == 40:
        print("  pitch", streams.pitch(1), "bass, middle, treble", [streams.band(1, name) for name in ("bass", "middle", "treble")])
    if streams.pitch_heard(1, 880):
        found.append(i)
print("880 heard", len(found), "time", 100 <= found[0] <= 115)
quiet = [((i * 7919) % 200) - 100 for i in range(16000)]
clap = quiet[:]
for i in range(1200):
    clap[8000 + i] = int(((i * 7919) % 50000 - 25000) * (1 - i / 1200))
wav("clap.wav", clap, 16000)
streams.open_file(1, "clap.wav")
claps = 0
for i in range(120):
    pass_time(10000)
    claps += streams.clap(1)
print("claps", claps)

