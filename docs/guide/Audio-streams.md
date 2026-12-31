# Audio streams

The **Audio streams** pack plays sound that keeps flowing while your program goes on: a radio station from the internet, an
MP3 file, the microphone, or the voice from another board. A stream has a number, #1 to #4. You open it, change it if you
like, and send it somewhere.

| From | Through | To |
|---|---|---|
| web address, file, folder, microphone, another board, two mixed streams | volume, bass and treble, filters, echo, robot voice, limiter | the speaker, a file, another board, other devices in the network |

The boards need a speaker for playing: one of their own (1.28 BOX, 1.43 AMOLED, ESP32-P4, AI Dog, watches) or an amplifier
from the **Speaker (I2S amplifier)** pack. [Bluetooth speakers](Bluetooth-speakers) work too, with a second board.
Boards with an ESP32-C3 cannot use this pack.

## Internet radio

1. Connect the board to Wi-Fi.
2. **open stream #1 from web address …**, with the address of the station's stream. It often ends in `.mp3`, `.m3u` or `.pls`;
   the station's web page or a radio directory shows it. MP3 stations work, AAC stations do not.
3. **play stream #1**.

**title of stream #1** is what is playing, when the station sends it. When the connection breaks, the board connects again by
itself; if that fails several times, the stream ends.

## An MP3 player

**open stream #1 from the songs in folder `/sd` shuffled again and again** plays a whole folder of MP3 and WAV files.
**go to the next song**, **pause**, **go on** and **jump to 30 seconds** are the buttons of the player.
The ESP32-C6 boards play WAV files only.

## Changing the sound

The blocks in **Audio effects** belong to one stream and work until you remove them.

- **keep only sound between 300 and 3400 Hz** sounds like a telephone.
- **never let stream #1 get louder than 70 %** protects ears and small speakers.
- **mute stream #1 while its loudness is under 30** hides the noise between two sentences.
- **mix streams #1 and #2 into stream #3**, then play #3. Fade the music down with **set volume of stream #1 to 20 % in 1
  seconds** while somebody speaks in stream #2.

## Reacting to sound

Open a stream from the microphone; it need not be played. Then use **when a clap is heard**, **when stream #1 gets louder
than 70**, or **when a pitch of 440 Hz is heard**. **level of the bass** is good for lights that dance to the music. Loudness
and levels go from 0 to 100.

On the BOX, the AMOLED and the ESP32-P4 the microphone and the speaker share one chip, so they cannot play the microphone or
listen while music plays.

## A walkie-talkie

Link two boards with the **Board link** pack. On the one that speaks: **open stream #1 from the microphone**, then **send
stream #1 over board link #1 in packets of 20 ms**. On the other: **open stream #1 from board link #1** and **play stream
#1**. Short packets have less delay, long ones need less of the radio. A few lost packets are not heard.

## Recording and sharing

- **record stream #1 to file `/sd/recording.wav`** writes a WAV file until the stream ends or you stop it. On an SD card it
  has full quality. The board's own memory is slow: there the file is compressed, and small gaps are possible.
- **share stream #1 in the network** lets a phone or computer in the same network listen. Open **address of the shared
  stream** in its browser. The address has a secret code that changes each time, and nobody can listen before your program
  uses this block. Ask people before you share a microphone.

## Piece by piece

For your own experiments, **next piece of stream #1** gives a short piece of sound. Measure it with **loudness of piece**,
then **play piece** or **add piece to sound file**. **sound from the bytes … of an MP3 or WAV file** makes pieces of bytes
that your program read itself, for example with **read 1024 bytes from file #1** of the
[Files and folders](Files-and-SD-cards) pack. An MP3 player by hand:

1. **open file #1 `/sd/song.mp3` to read**
2. **repeat until at the end of file #1?**: **play piece (sound from the bytes (read 1024 bytes from file #1))**
3. **close file #1**

## Examples

Three projects for the ESP32-S3-DevKitC-1 are in
[docs/examples/simulator](https://github.com/MakerBlocks/makerblocks/tree/main/docs/examples/simulator): `listen-to-the-radio.sb3`,
`music-lights.sb3` and `walkie-talkie.sb3`. Download one and open it with **File > Load from your computer**. The Simulation tab runs
them without a board.
