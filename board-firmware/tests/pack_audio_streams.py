# board: SPOTPEARS3AIDOG
# The audio-streams pack: files, the web (a server that is slow, sends titles between the sound and breaks off), the sounds of the
# project in between, folders, and sound piece by piece.
from streams_in_time import *

print("== a WAV file")
long = [(i % 30000) + 1 for i in range(44100)]
wav("long.wav", long, 44100)
print(streams.open_file(1, "long.wav"), streams.length(1))
play(1)
t = until_over(1, late=60)
got, gaps = heard()
print("all heard", got == long, "gaps", gaps, "| waited", I2S.last.waited, "| took %.1f s" % (t / 1000), "| at", streams.position(1), "of", streams.length(1))
print("again", streams.ended(1), streams.playing(1))

print("== MP3")
with open("tone.mp3", "wb") as f:
    f.write(MP3)
streams.open_file(1, "tone.mp3")
play(1)
pass_time(500000)
print(streams.title(1), "|", streams.length(1), "s |", streams.playing(1), streams.loudness(1), "loud")
until_over(1)
got, gaps = heard()
print("rate", I2S.last.rate, "gaps", gaps, "| %.1f s" % (len(got) / 22050), "| rounds in a second", rounds(got[5000:27050]), "| level", loud(got[5000:27050]))
whole = got
streams.open_file(1, "tone.mp3")
play(1)
pass_time(300000)
streams.jump(1, 2)
until_over(1)
print("jumped to 2 s, ended at", streams.position(1))
engines.set_volume(50)
streams.open_file(1, "tone.mp3")
play(1)
until_over(1)
print("at volume 50: level", loud(heard()[0][5000:27050]))
engines.set_volume(100)

print("== nothing to play")
print(streams.open_file(2, "none.mp3"))
with open("page.html", "w") as f:
    f.write("<html>" + "no sound here " * 400)
print(streams.open_file(2, "page.html"))

print("== the web")
Socket.answers = [(100, b"HTTP/1.0 302 Found\r\nLocation: /b.mp3\r\n\r\n"), (20, b"HTTP/1.0 200 OK\r\nContent-Type: audio/mpeg\r\nContent-Length: %d\r\n\r\n" % len(MP3) + MP3[:7000]),
                  (20, b"HTTP/1.1 206 Partial\r\nContent-Type: audio/mpeg\r\nContent-Length: %d\r\n\r\n" % (len(MP3) - 7000) + MP3[7000:])]
streams.open_web(1, "http://test/a.mp3")
play(1)
until_over(1)
got, gaps = heard()
print("the same sound", got == whole, "gaps", gaps)
for asked in Socket.asked:
    print("  ", asked)

EVERY = 1000
radio = b""
for i, at in enumerate(range(0, len(MP3), EVERY)):
    note = b"StreamTitle='Song %d';" % (i // 4) if i % 4 == 0 else b""
    note += bytes(-len(note) % 16)
    radio += MP3[at:at + EVERY] + (bytes((len(note) // 16,)) + note if len(MP3[at:at + EVERY]) == EVERY else b"")
Socket.asked = []
Socket.answers = [(50, b"HTTP/1.0 200 OK\r\nContent-Type: audio/x-mpegurl\r\n\r\n#EXTM3U\r\n#EXTINF:-1,Radio\r\nhttp://radio/live\r\n"),
                  (4.2, b"ICY 200 OK\r\nicy-name: Radio Test\r\nicy-metaint: %d\r\n\r\n" % EVERY + radio), (0.001, b"HTTP/1.0 200 OK\r\n\r\n")]
streams.open_web(1, "test/list.m3u")
play(1)
seen = []
for _ in range(1000):
    pass_time(5000)
    if streams.title(1) not in seen:
        seen.append(streams.title(1))
print(seen, "| connecting again", streams.playing(1), len(Socket.asked))
got, gaps = heard()
print("the same sound but for what still waits", got == whole[:len(got)], "%.1f s" % (len(got) / 22050), "gaps", gaps)
streams.stop(1)
# it comes slower than it is played: after each break there is twice as much in hand, if the board has memory for it
streams._large = lambda: True
Socket.answers = [(2.5, b"HTTP/1.0 200 OK\r\nContent-Type: audio/mpeg\r\n\r\n" + MP3 * 14)]
streams.open_web(1, "test/slow.mp3")
play(1)
stream = streams._get(1)
waits = []
begin = None
I2S.last.heard.clear()
for i in range(12000):
    pass_time(5000)
    I2S.last.heard.clear()
    if stream.buffering and begin is None:
        begin = i
    elif not stream.buffering and begin is not None:
        waits.append((i - begin) / 200)
        begin = None
    if streams.position(1) > 19:
        break
print("waits of", " ".join("%.1f" % w for w in waits), "s")
streams._large = lambda: False
streams.stop(1)
Socket.answers = [(50, b"HTTP/1.0 404 Not Found\r\n\r\n")]
streams.open_web(1, "test/none.mp3")
play(1)
until_over(1)

print("== a sound of the project comes first")
wav("long.wav", tone(300, 24000, 16000), 16000)
wav("beep.wav", [5000] * 4000, 8000)
sound.SOUND_DIR = "."
streams.open_file(1, "long.wav")
play(1)
pass_time(500000)
sound.sound_play("beep.wav")
print("rate", I2S.last.rate)
pass_time(400000)
print("rate", I2S.last.rate, streams.playing(1))
pass_time(800000)
print("rate", I2S.last.rate, streams.playing(1))
until_over(1)

print("== another at the same rate, after one that stopped with nothing left to play")
streams.open_file(1, "tone.mp3")
play(1)
pass_time(500000)
streams.pause(1)
pass_time(1000000)
streams.stop(1)
streams.open_file(1, "tone.mp3")
play(1)
pass_time(2000000)
print("%.1f s played in 2" % streams.position(1))
streams.stop(1)

print("== recording")
import os

streams.open_file(1, "tone.mp3")
streams.record(1, "copy.wav")
until_over(1)
streams.open_file(1, "copy.wav")
print(streams.length(1), "s")
play(1)
until_over(1)
again = heard()[0]
print("nearly the same sound", len(again) - len(whole), loud([a - b for a, b in zip(again, whole)]) < loud(whole) // 40)
streams.open = lambda path, mode: open(path.replace("/sd/", ""), mode)  # on a card
streams.open_file(1, "tone.mp3")
streams.record(1, "/sd/plain.wav")
until_over(1)
streams.open_file(1, "/sd/plain.wav")
play(1)
until_over(1)
print("the same sound", heard()[0] == whole, os.stat("plain.wav")[6] // os.stat("copy.wav")[6])
del streams.open

print("== a folder")

os.mkdir("songs")
for i, freq in enumerate((300, 600, 900)):
    wav("songs/%d.wav" % i, tone(freq, 8000, 16000), 16000)
with open("songs/readme.txt", "w") as f:
    f.write("no sound")
print(streams.open_folder(1, "songs"))
play(1)
order = []
while not streams.ended(1):
    pass_time(5000)
    if streams.title(1) not in order:
        order.append(streams.title(1))
got, gaps = heard()
print(order, "%.1f s" % (len(got) / 16000), "gaps", gaps, [rounds(got[i:i + 7000]) * 16000 // 7000 for i in (0, 8000, 16000)])
streams.open_folder(1, "songs")
streams.next_song(1)
print(streams.title(1))
streams.next_song(1, -1)
streams.next_song(1, -1)
print(streams.title(1), streams.open_folder(1, "nothing"))
streams.stop(1)

print("== piece by piece")
streams.open_file(1, "tone.mp3")
total = []
while True:
    piece = streams.next_piece(1)
    if not len(piece):
        break
    total.extend(piece.sound)
print("the same sound", total == whole, piece, "|", streams.piece_loudness(streams.Piece(array("h", total), 22050, 1)))
total = []
I2S.last.heard.clear()
for at in list(range(0, len(MP3), 700)) + [len(MP3)]:
    piece = streams.decode(MP3[at:at + 700])
    total.extend(piece.sound)
    streams.play_piece(piece)
print("decoded from bytes", total == whole, "%.1f s" % (len(total) / 22050), "waits", I2S.last.waited)
pass_time(500000)
got, gaps = heard()
print("played", got == total, "gaps", gaps)
