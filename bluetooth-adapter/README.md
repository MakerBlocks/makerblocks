# Bluetooth adapter

Firmware that turns a board with an ESP32 (the first one, `ESP32-WROOM-32E` and the like) into a Bluetooth adapter for another board.
Bluetooth speakers and headphones need classic Bluetooth, which the ESP32-S3, C3, C6 and P4 do not have. The other board sends its sound over
I2S and its commands over a UART; the adapter pairs, connects and plays.

In MakerBlocks: **Settings > Board settings > Firmware > Make it a Bluetooth adapter**. Connecting to an adapter offers the MakerBlocks firmware
again. Files on the board, and the speakers it is paired with, stay through both. The other board's blocks are the extensions
*Bluetooth sound* (`openblocks/packages/makerblocks-boards/packs/bluetooth-sound/`) and *Speaker*.

## Wires

| Adapter | Other board |
|---|---|
| IO32 (its TX) | the RX pin of "set up Bluetooth adapter" |
| IO33 (its RX) | the TX pin of "set up Bluetooth adapter" |
| IO25 | LRC of "set up speaker" |
| IO26 | BCLK of "set up speaker" |
| IO27 | DIN of "set up speaker" |
| GND | GND |

Each board has its own USB cable; 5V and 3V3 are not connected. The LED on IO2, where a board has one: a short flash every two seconds while
it waits, quick blinking while it searches or connects, on while something is connected.

## Commands

One a line at 115200 baud, over USB and over the wires alike; every answer goes to both.

| Command | What it does | Answers |
|---|---|---|
| `hello` | says what it is | `bluetooth-adapter 0.2 free 133988` |
| `find [seconds]`, `stop` | looks for speakers and headphones | `finding`, `found 1 speaker -50 <address> <name>`, `searched 1` |
| `connect [number, name, start of a name or address]` | connects; nothing: to the last one | `connecting …`, `paired …`, `connected …`, `ready`, `failed connect`, `unknown …`, `busy` |
| `disconnect` | | `disconnected` |
| `known`, `forget <who or all>` | the paired devices | `known <address> <name>`, `knows 1`, `forgotten` |
| `volume 0..100` | | `volume 50` |
| `state` | | `state ready volume 50 frames 43648`, then `connected …` and `ready` when it is |
| `play melody`, `play tune`, `play tone <Hz> <ms>`, `play off` | sound of its own | `playing …` |
| `wire`, `test <rate>` | the sound that comes in; a tone sent to itself over the same pins (0: off) | `wire <rate> R peak …` |

Buttons on the headphones come as `button play`, `pause`, `stop`, `next`, `previous`, `louder` or `quieter`. Ctrl-C over USB answers like `hello`:
that is how the editor tells an adapter from a board that says nothing.

The sound comes in at any rate from 8000 to 48000 Hz, 16 bits. The adapter follows the other board's clock and resamples to 44100 Hz (`main/stream.c`).

## Build

With ESP-IDF 6.1.1, in `board-firmware`: `make build-bluetooth-adapter`, then `make stage-bluetooth-adapter` puts it next to the boards'
own firmware for the editor. `make release-bluetooth-adapter DRY_RUN=1` checks what would be published. A change that must reach people needs a new
`VERSION` in `main/main.c`. `bash test/run.sh` tests the resampler on the computer.

It is written with the interfaces ESP-IDF offers (Bluedroid's A2DP source and AVRCP).
