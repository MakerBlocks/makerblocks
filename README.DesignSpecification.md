# MakerBlocks: design specification

What each part of MakerBlocks has to do, how it is built in outline, why it was decided that way, what was turned down, and
what it cannot do. It covers the decisions of 2026-12-24 to 2027-01-01, and earlier ones where those build on them.

It is written for people who work on MakerBlocks. Where a design document already goes into depth, this one gives the
decisions and links to it. When a decision changes, change it here in the same commit as the code.

**State** of each part:

- **Released in vX.Y.Z:** in the live editor since that version.
- **Built, not released:** the code exists, no release has it yet.
- **Agreed, not built:** decided only.

## Contents

1. [Rules for every part](#1-rules-for-every-part)
2. [Boards](#2-boards)
3. [Firmware on the board](#3-firmware-on-the-board)
4. [Connecting, and the access code](#4-connecting-and-the-access-code)
5. [Sound](#5-sound)
6. [Audio streams](#6-audio-streams)
7. [Board link](#7-board-link)
8. [Files and SD cards](#8-files-and-sd-cards)
9. [Bluetooth adapter](#9-bluetooth-adapter)
10. [LED strips on the first ESP32](#10-led-strips-on-the-first-esp32)
11. [E-paper](#11-e-paper)
12. [Wiring: parts and setup blocks](#12-wiring-parts-and-setup-blocks)
13. [Simulation: how it is built](#13-simulation-how-it-is-built)
14. [Simulation: the world](#14-simulation-the-world)
15. [Simulation: camera, sound and the web](#15-simulation-camera-sound-and-the-web)
16. [Block styles](#16-block-styles)
17. [Releases](#17-releases)
18. [Input in the simulation](#18-input-in-the-simulation)
19. [Text, numbers and colours in a program](#19-text-numbers-and-colours-in-a-program)
20. [Colour screens as parts](#20-colour-screens-as-parts)
21. [Distance grids](#21-distance-grids)
22. [Open points](#22-open-points)

## 1. Rules for every part

These hold everywhere, so the chapters do not repeat them.

| Rule | Why |
|---|---|
| Every text a person sees exists in seven languages: English, German, Spanish, Japanese, Korean, simplified and traditional Chinese. | The editor follows the language of the person. |
| Shared code before one version per board. A driver, a block or a simulated button exists once. | Fixes reach every board, and things behave alike. |
| What a board cannot do is said before the upload, on the block. | An error on the board is hard for a child to read. |
| What nobody has tried on real hardware is said openly, in the editor or in the documents. | People decide for themselves whether to risk it. |
| A picture of a product is used only with a licence that allows it. Otherwise we draw our own. | The project is public. |
| Webcam pictures and microphone sound of the simulation stay in the browser and are never saved in a project. | Privacy. |
| Code from other projects is used only under a licence that allows it, with its notices. Without a licence, only facts are taken. | The same. |

## 2. Boards

### Which boards there are

The editor has 23 boards (v1.5.2). 22 of them share 16 firmware images; the BBC micro:bit has a MicroPython of its own.

| Image | Boards | Firmware since |
|---|---|---|
| ESP32-S3 with octal PSRAM | ESP32-S3-DevKitC-1, Freenove ESP32-S3 WROOM Lite, YD-ESP32-S3, XIAO ESP32-S3 | v1.4.0; XIAO v1.5.0 |
| ESP32-S3 with an N8R2 module | ESP32-S3 N8R2 | v1.4.0 |
| ESP32-C6 | ESP32-C6-DevKitC-1, nanoESP32-C6 | v1.4.0 |
| ESP32-WROOM-32E | ESP32 DevKit, Freenove ESP32 WROOM (FNK0090) | v1.5.0 |
| C3 MiniTV | SpotPear C3-1.44, and the "Example Blink" board that shows how to add one | before |
| One image each | 1.28 LCD BOX, 1.43 AMOLED, C3 SuperMini | before |
| One image each | AI Dog, ESP32-P4-WIFI6-DEV-KIT, T-Dongle S3, C3 with a 0.42" OLED, Waveshare 1.69 touch LCD, T-Watch S3, T-Watch 2020 V3, siyeenove eArm | v1.4.0 |

### One image for several boards (decided 2026-12-30)

**Specification.** Boards with the same chip and the same kind of memory run the same image, also when their pins differ. No pin of
the wrong board may be driven while the board starts.

**The problem.** The image cannot see which board it is on. The DevKitC-1 has its serial console on GPIO43 and GPIO44. On the XIAO
ESP32-S3 the same two pins are D6 and D7 on the header, where a person may have wired something. If the program only
corrected this later, the pins would do the wrong thing first.

**How it is built.**

- The flash holds a **board record** of 44 bytes at `0xF000`: the magic `MBBOARD1`, 32 bits of flags, and the board's id in 32 bytes.
  Bit 0 of the flags says that the console's pins belong to the person. The address is the partition `phy_init`, which ESP-IDF does not
  use in our configuration.
- The editor writes the record as one more image when it installs the firmware. Updates without the cable leave it alone.
- Our **bootloader** reads it first and takes the two pins off the console before anything else runs.
- A program for the XIAO writes the record if it is missing, but not while a serial chip seems to hold GPIO44: then the board is
  probably not a XIAO.

**Limits.** The chip itself prints about 230 characters on GPIO43 in the first 30 ms after power-on, before any firmware runs. After
a restart by the program nothing is printed.

**Turned down:** an image per board (more to build, test and release for no gain), and choosing the pins in the program only (they
would be wrong during the start).

**When a separate image is needed.** ESP-IDF fixes the kind of PSRAM when an image is built. A module with 2 MB of quad PSRAM (N8R2)
therefore has its own image: with the other one it would run without that memory. In the editor it is a board of its own, and
the guide explains how to tell the modules apart.

**State:** released in v1.5.0. The record was written and read back on an ESP32-S3 N8R2. It has not run on a real XIAO. More:
[board-firmware/README.md](board-firmware/README.md), "One image, several boards".

### Boards nobody has tested (decided 2026-12-30)

**Specification.** A board whose firmware has never run on the real thing is offered with everything it has, and with a clear warning.

- The board's manifest says `"status": "wip"`. There is no other status.
- Its card in the device library says **Work in progress**.
- Choosing or connecting it shows once: nobody has tested it yet, blocks and firmware may contain mistakes, and they are used at the
  person's own risk. The same is said before its firmware is installed.
- The mark goes when the board has passed the hardware tests.

**Why.** Before this, such boards were hidden until somebody had one. People who own one can now try it and report back.

**Marked today:** ESP32 DevKit (ESP32-WROOM-32E), XIAO ESP32-S3, T-Watch S3, T-Watch 2020 V3, eArm, Waveshare 1.69.

**State:** released in v1.4.0. More:
[boards package README](openblocks/packages/makerblocks-boards/README.md), "Work-in-progress boards".

### Decisions about single boards

| Board | Decision | Reason |
|---|---|---|
| T-Dongle S3 | One image for the versions with a screen, without one, and the S3 Plus; the version is chosen in the editor. | Same chip. The firmware runs without the screen. |
| T-Dongle S3 | Use as a USB keyboard or mouse was put off. | Not needed for the first version. |
| ESP32-C6 boards | One image, two entries. | Only the order of the header pins differs. |
| ESP32-P4 | Only chips of revision 3. | Older ones have another memory layout and need an image of their own. |
| ESP32-P4 | Wi-Fi and Bluetooth go through the ESP32-C6 on the board, with the firmware it came with. Our installer never writes to that chip. | A failed update of the C6 could only be repaired with a serial adapter. |
| ESP32-P4 | No ESP-NOW blocks. | The C6's firmware link has no call for it. |
| C3 with 0.42" OLED | No QR code block. | A readable code needs more pixels than 72 × 40. |
| eArm | Nothing moves when the board starts. The gripper lets go 40 seconds after its last move. | The maker warns that the gripper's motor overheats when it holds longer. |
| ESP32-WROOM-32E | The LED is a board setting: RGB on IO16, an ordinary one on IO2, or none. | Boards with this module differ. |

## 3. Firmware on the board

### Slots

A board with two app slots takes new firmware without a cable, and goes back to the old one if the new one does not start. That needs
flash for two images.

| Boards | Slots | New firmware without the cable |
|---|---|---|
| C3 MiniTV (16 MB flash) | two of 4 MB, 8 MB for files | over Wi-Fi |
| All ESP32-S3 boards, the C6 boards, T-Watch 2020 V3 | two of 3 or 4 MB | yes |
| ESP32-WROOM-32E, C3 with 0.42" OLED, eArm (4 MB used) | one of 3 MB, 960 KB for files | no |
| ESP32-P4 | one of 8 MB | no |
| C3 SuperMini (4 MB) | depends on the firmware type | depends on the type |

The firmware API numbers grow: new functions raise the minor number, and nothing may disappear without a new major number. The
editor compares the board's number with what each block needs.

### Firmware types (decided 2026-12-22)

The SuperMini's 4 MB cannot hold everything, so the person chooses what it is for.

| | Standard | Wireless updates |
|---|---|---|
| Slots | one of 3 MB | two of 1.81 MB |
| Files | 960 KB | 320 KB |
| LVGL (screens) | yes | no |
| New firmware | by cable | also over Wi-Fi, with a way back |

- The board tells the editor which type it runs. Blocks the type cannot run are marked and not uploaded.
- **Change firmware version** in the settings changes the type. It needs the cable, because the memory is divided differently, and it
  erases the files. The editor says both first.

**State:** the choice is released; only *Standard* has published firmware. *Wireless updates* is built, but its two slots were never tried on a
SuperMini, and only about 43 KB is left in each.

A type can also be another firmware altogether: see [the Bluetooth adapter](#9-bluetooth-adapter).

### Three fixes that set rules

| Fix | Rule from it | State |
|---|---|---|
| Native modules failed to load on the C3 when MicroPython's heap had taken the last large block. The heap now leaves 16 KB on boards without PSRAM. | A program that takes more than about 112 KB before it starts the screen fails. Start the screen first. | v1.3.1 |
| A board could not be reached over Wi-Fi while its program never waited. A timer now lets the network callbacks run every 100 ms. | The editor must reach a board whatever its program does. | v1.3.2 |
| `machine.PWM.deinit()` left the pin joined to its PWM channel, so a released servo moved with the next one. | Letting go of a pin means that nothing drives it. | v1.4.0 |

The patches are listed in [board-firmware/README.md](board-firmware/README.md).

## 4. Connecting, and the access code

### One button and one panel (decided 2026-12-27)

**Specification.** One button in the menu bar shows the board and how it is connected. A click always opens the same panel with four
cards of one size: *Select offline board*, *Bluetooth*, *Wi-Fi*, *USB cable*. *Disconnect* and *Cancel* are below them.

- Nothing connects by itself.
- Without a chosen board every way works too: the board that answers is selected.
- A card that cannot be used is grey and says why.
- A failure comes back to this panel with its reason. Over USB, a board that does not answer or runs other software can be reflashed
  from there.
- *Board settings* has the rest: general settings, board information, firmware, pack drivers, Bluetooth bridge, program mode.

**Why.** There were two buttons side by side, and the connection dialog began differently each time.

**Turned down:** *Remember this* for the way of connecting. It hid the choice from people who later wanted another way.

**State:** released in v1.4.0. More: [docs/design-connect-flow.md](docs/design-connect-flow.md), decisions 40 to 46.

### Programming without the cable

Board settings hold the network and whether Wi-Fi and Bluetooth programming are on. They are settings of the board, not of the
project, and are written at once with *Save to board*.

- The network can be changed over the cable or Bluetooth only, not over the network itself: a wrong password would lose the board.
- The board is found as `makerblocks-xxxx.local`. A web page cannot search a network, so the editor lists the boards this browser has met, and
  takes a typed name or address.
- C3 boards have memory for one radio at a time. A program that uses Bluetooth restarts the board without Wi-Fi.

**State:** released in v1.3.0. The guide's page is [docs/guide/Without-the-cable.md](docs/guide/Without-the-cable.md).

### The access code

**Specification.** The code keeps others from programming a board over Wi-Fi or Bluetooth.

- Six letters and digits, none of which is easily taken for another. Capitals do not matter.
- The person can switch it off, or have a new one made. The setting says what *No code* means: anyone near can program the board.
- The code itself never crosses the network. Over Wi-Fi the board refuses everybody for a minute after five wrong tries.

**The board never shows its code because somebody asks for it remotely (decided 2026-12-27).** There is no such command, no block, and no
button in the editor for a board that is not known yet.

- *Why:* anybody in Bluetooth range could make the code appear on the screen and read it, so it would protect nothing.
- *Turned down:* showing the code on the board's screen when an unknown editor connects, and a *Show the code* button.
- *Where the code can be found:* over the USB cable; in the settings of an editor that knows the board; and on the screen in update mode, which
  needs a hand on the board.

New features must keep to this, including ones that let a program or a tool talk to the board.

## 5. Sound

### One driver for I2S loudspeakers (decided 2026-12-31)

**Specification.** Every loudspeaker behind an I2S amplifier uses the same driver, whether it is built into the board or wired to it.

| Module | For |
|---|---|
| `makerblocks_i2s.py`, `I2sOutput` | Amplifiers without settings: AI Dog, both watches, and any board with free pins through the pack *Speaker (I2S amplifier)* |
| `makerblocks_codec.py`, `CodecOutput` | The same driver behind an ES8311 audio chip: BOX, AMOLED, ESP32-P4 |

- **Writing never waits.** *Start sound* returns at once and the sound plays while the program goes on. On the BOX the call took 2 seconds
  before and takes about 60 ms now.
- The pack carries a copy of the firmware's file. A test compares the two, so they cannot drift apart.
- A new board with a plain amplifier uses `I2sOutput`. It overrides one method if the amplifier needs more.

**Why.** Two drivers had been written for the same task, one for the dog and one for the watches.

**Limits.** On the BOX, the AMOLED and the P4 the speaker and the microphones share one connection: only one works at a time. A block that
listens waits until a started sound is over. After a pause the first sound at 16 kHz comes a quarter of a second late, because the
buffers begin with silence.

### Volume (decided 2026-12-31)

**Specification.** The volume a person sets counts once, and means the same on every board.

- **Once:** where the chip turns the sound down (`own_volume`), the samples are left alone. Before, both did, and sounds were much quieter than
  tones.
- **The same everywhere:** all outputs follow one curve, in which half the volume sounds about half as loud (-10 dB).
- **Blocks:** *set volume*, *change volume by* and *volume*. The volume is a person's choice in the program. Nothing lowers it behind
  their back.

**For authors.** The blocks read `makerblocks_engines._volume`, so that they also work with older firmware. Do not rename it.

### Microphones (decided 2026-12-27)

A recording has the microphone on both sides. The ES8311 used to put the board's own output on the right side, so recordings were silent there and the
loudness block read about 30 % too low.

**State:** microphones released in v1.4.0, the driver and the volume in v1.5.0. Run on the AI Dog, the BOX and the P4, not on the
AMOLED or the watches.

## 6. Audio streams

**Specification (decided 2026-12-31).** Sound that keeps flowing while the program goes on, in blocks that can be combined freely. A stream has
a number, 1 to 4.

| From | Through | To |
|---|---|---|
| web address (MP3 or WAV, also a playlist), file, songs of a folder, microphone, another board, two mixed streams | volume with a fade, bass and treble, filters, echo, robot voice, limiter, noise gate | the loudspeaker or any other sound output, a WAV file, another board, devices in the network |

Around it are blocks to pause, jump and change the song, and to react: loudness, loudest pitch, level of a band, claps. For people who want to
build it themselves, *next piece of stream* gives the sound in pieces.

**How it is built.**

- A driver in Python (`streams.py`) moves everything on every 20 ms from a timer. Nothing in it may wait for long.
- Decoding MP3 (minimp3, CC0) and the arithmetic on samples are native `.mpy` modules that come with the pack
  ([board-firmware/natmods](board-firmware/natmods)). So the pack needs no new firmware, and boards that do not use it lose no memory.
- Decoding 128 kbit/s in stereo takes about 14 % of an ESP32-S3.
- Boards with PSRAM have larger network buffers there. Without them a station far away broke off twice in 25 seconds.

**Decisions.**

| Question | Decision | Reason |
|---|---|---|
| MP3 in the firmware or in the pack? | In the pack | Any board can get it without an update. |
| Sharing a stream in the network | Off until a block starts it. The address has a secret part that is new each time. | Nobody should listen to a microphone unnoticed. |
| Recording to the board's own memory | Compressed, with a warning in the guide | The memory is slow; full quality needs an SD card. |
| AAC stations | Paused | The decoder needs more fast memory than the BOX has free, and publishing it raises patent questions. |

**Limits.** Not on ESP32-C3 boards, the T-Dongle S3 and the Waveshare 1.69, which cannot play such sound. The C6 plays WAV only. BOX, AMOLED and P4 cannot play and listen at the same time.

**State:** released in v1.5.0. More: [docs/guide/Audio-streams.md](docs/guide/Audio-streams.md).

## 7. Board link

**Specification (decided 2026-12-31).** Messages between boards. A message has a name and a value, and the other board has a block that starts when
it arrives. Sound goes the same way.

| | By wire | By radio |
|---|---|---|
| Uses | UART: TX, RX and GND | ESP-NOW, without a Wi-Fi network |
| Message | up to about 1,000 letters | up to about 200 letters |
| Setup | the pins | a group number |
| Boards | those with free pins | every ESP32 board except the P4 |

- **Why UART and not I2C or I2S:** both sides may speak at any time, neither is the master, and it needs two signal wires. I2S is for sound
  only, and is what the [Bluetooth adapter](#9-bluetooth-adapter) uses for it.
- **Frames:** start bytes, length, kind, number, sender, content, checksum. A damaged one is thrown away.
- **Received or not:** a message is sent again until every board heard lately has confirmed it, for about 0.6 seconds, and taken once.
- **Every block sees every message.** What arrived is kept, and each *when* block has its own place in it. The last 16 are kept.
- **Finding each other:** a board in a Wi-Fi network is bound to the network's channel. Another board searches the channels until it hears
  it.
- **Password:** with one, messages are encrypted (AES) and others cannot make valid ones. A recorded message can still be sent again, so the
  guide warns against opening a real door with it.
- **Other devices:** blocks that react to a line of text or a packet of bytes on a UART, for example from a GPS module.

**State:** released in v1.5.0. The simulation has no second board. More:
[docs/guide/Boards-talking-to-each-other.md](docs/guide/Boards-talking-to-each-other.md).

## 8. Files and SD cards

**Specification.** Two levels of blocks. For short texts: *text in file*, *write text*, *add line*. For large or other files: open a file with a
number, read and write in pieces, close it. Plus folders, names, sizes and deleting.

- `/sd/…` is the card, everything else the board's own memory.
- The slot is looked at each time, so a card may be put in or changed while the program runs. *Finish with the SD card* comes before taking it out.
- Boards with free pins can have a card module on SPI, with a setup block that follows the wiring.
- **Protected:** `main.py`, `boot.py`, `lib` and `assets` cannot be changed with the blocks. The file with the Wi-Fi password cannot be read.

**Decided:** only FAT32. Cards over 32 GB usually come as exFAT, which the firmware does not read; the guide says how to deal with it. The P4 reads its card over one
data line, because four failed with some contents.

**State:** card blocks for the BOX and the P4 released in v1.4.0, the pack *Files and folders* in v1.5.0. Taking a card out while a program
writes was not tested. More: [docs/guide/Files-and-SD-cards.md](docs/guide/Files-and-SD-cards.md).

## 9. Bluetooth adapter

### Why a second board

Bluetooth loudspeakers and headsets use classic Bluetooth (A2DP). Of the chips we support only the first ESP32 has it. The S3, C3, C6 and
P4 have Bluetooth Low Energy only, and no software can change that.

**Specification (decided 2026-12-31).** A board with an ESP32-WROOM module is either a normal board to program, or an adapter that gives another
board Bluetooth sound. The person changes between the two in the editor.

### Its own firmware

- Written for this project with the interfaces ESP-IDF offers (Bluedroid's A2DP source and AVRCP), in [bluetooth-adapter/](bluetooth-adapter).
- *Turned down:* taking over code from an existing radio and Bluetooth project, which has no licence. Only facts about the chips were used.
- *Turned down:* putting Bluetooth sound into the ordinary firmware. It would take memory from every program on a board that has little.

### Installing it

*Board settings > Firmware > Make it a Bluetooth adapter*. The editor then shows the six wires. An adapter that is connected is recognised, and the editor
offers the MakerBlocks firmware again. Files on the board and its pairings survive both.

### Wires

All six are on one side of the adapter board, to leave room on a breadboard.

| Adapter | Other board | For |
|---|---|---|
| IO32 | RX | answers |
| IO33 | TX | commands |
| IO25 | LRC | sound |
| IO26 | BCLK | sound |
| IO27 | DIN | sound |
| GND | GND | |

The five pins on the other side are chosen in the setup block. Each board has its own USB power; 5V and 3V3 are not joined.

### How it works

- **Commands** are lines of text at 115200 baud, over the wires and over USB alike: `find`, `connect`, `disconnect`, `known`, `forget`,
  `volume`, `state` and others. Text was chosen so that a person can try it in a terminal. The whole list is in
  [bluetooth-adapter/README.md](bluetooth-adapter/README.md).
- **Sound** arrives over I2S at any rate from 8 to 48 kHz. The adapter follows the other board's clock and converts to 44.1 kHz.
- **For the other board the adapter is an amplifier.** It uses the shared I2S driver, so all Sound blocks and audio streams play through it
  without change.
- **The light** (IO2): a short flash every two seconds while it waits, quick blinking while it searches or connects, on while connected.
- **Blocks:** one setup block, then search, connect, connect to the last one again, disconnect, forget, volume, and events for the headset's
  buttons.

### Limits

- One loudspeaker at a time. The sound arrives a moment late, as always with Bluetooth.
- The microphone of a headset does not work.
- Many loudspeakers fall asleep by themselves. Connecting then fails after several tries, and somebody has to wake them.
- Headset buttons, and internet radio over Bluetooth, were not tried on real hardware.

**State:** released in v1.5.2 (adapter firmware 0.2). Notes and an MP3 file were played through it with a real loudspeaker. Ideas that are not decided: game controllers, a
phone as the source, headset microphones, a serial link.

## 10. LED strips on the first ESP32

**Specification.** `machine.bitstream`, which the NeoPixel blocks use, sends every bit right, whatever the program did before.

**The fault.** On the first ESP32 strips from 5 LEDs up showed wrong colours. The signal's memory was refilled by an interrupt that had 40 µs. After
other code it came later.

**The fix.** The signal takes four memory blocks (160 µs) where they are free, and one as before where they are not. It is a patch for this
chip only. The S3 was measured and was right already.

**For testing.** A test must send its frames after ordinary program code. The old one sent them one after the other, and so never saw the
fault.

**State:** released in v1.5.2 with firmware 34764a1e80 for the ESP32-WROOM boards. The C3 and C6 were not measured.

## 11. E-paper

**Specification (decided 2026-12-27 and 2026-12-28).** Panels on Waveshare's e-Paper Driver HAT (Rev 2.2 and 2.3) with blocks to draw, and with help for the
wiring, which is easy to get wrong.

- **One call shows the picture.** Drawing changes a picture in memory. `show()` powers the panel, sends the picture, waits for the refresh and
  puts the panel to sleep, every time.
  *Why:* a panel left awake keeps its high voltage on, which damages it. A program cannot forget this step.
- **31 panels** in one driver, as lines of data. The command sequences are from Waveshare's own Python drivers (MIT licence, notice in the file).
- **Settings on the block:** revision of the HAT, panel, SPI bus and pins. The part on the Wiring tab follows, also when the revision is changed.
- **Warnings where they are needed:** the part shows "Before you connect it" for the chosen panel, such as which way its switch goes. The checks find an open PWR
  pin and 5 V on VCC. These cautions are a general feature of parts ([docs/design-wiring.md](docs/design-wiring.md), "Cautions").

**Limits.** The picture of a large panel needs memory: C3 boards manage up to about 4.2". A colour panel takes around half a minute to
refresh. Letters from size 32 up are enlarged ones of size 16 or 24 and look jagged.

**State:** released in v1.4.0. Only the 5.65" (F) panel with a HAT Rev 2.3 was tried for real. The simulation has all 31.

## 12. Wiring: parts and setup blocks

**Specification (decided 2026-12-21, extended since).** The program and the wiring diagram never contradict each other.

| Change | What follows |
|---|---|
| A setup block is placed | Its part appears on the diagram, wired |
| A setup block is changed | The part's number, address, bus and pins change |
| A setup block is removed | The part and its wires go. Parts wired to it stay, with loose wires |
| A part is placed, changed or removed | The same for its setup block |
| A setup block is under no hat, or a part has none | The blocks that use the part are greyed out, and the part is faded |
| Upload with greyed blocks | The editor asks first |

- **Devices have numbers.** *set up servo 1 on pin IO7*, then *servo 1 to 90 degrees*. Rewiring changes one block.
- A greyed block writes nothing; a greyed value is `0`, a greyed condition `False`.
- **A motor driver has no such link,** because one driver works two motors and a part belongs to one setup block.
- Since v1.5.2 a driver that needs another driver brings it along.

**Breadboards (2026-12-29).** A part goes into the holes when all its legs meet free ones, and every leg then counts as wired. A seat is made by the person,
never guessed: a part that lies over the holes in an older project stays unconnected.

**Changing the board of a project.** Blocks and wires move where the new board has exactly the same; the rest is marked and can be undone as a whole. More:
[docs/design-board-switch.md](docs/design-board-switch.md). Since v1.5.1 the Simulation tab follows as well when the new board has no pads to wire to.

**State:** released since v1.2.0, breadboards in v1.4.0. More: [docs/design-wiring.md](docs/design-wiring.md).

## 13. Simulation: how it is built

[docs/design-simulation.md](docs/design-simulation.md) says in detail what is simulated and how. This chapter has the decisions behind it.

### Purpose (decided 2026-12-28)

1. Learning without a board, and checking a program before the upload. Both count the same.
2. A 3D world, in which every sensor and display can also be used as a flat control.
3. A computer without 3D graphics can still use the flat view.

### The hardware is simulated, not the blocks

The program is the Python that *Upload* would send. It runs in MicroPython, built for the browser, with the firmware's own modules. Pretend pins,
buses and chips answer it.

- **Why:** blocks, typed Python and imported MakeCode extensions all work the same way, and a fault in our firmware shows here, too.
- **Turned down:** a separate interpreter for the blocks. It would give other results than the board.
- One web worker per run, so *Stop* always works. The simulated clock can pause, slow down or run fast.

### Three layers (decided 2026-12-29)

| Layer | What it is | Example |
|---|---|---|
| Looks | only how something is drawn | the case of a chip |
| Components | a look with a behaviour | a side button, a screen, an LED |
| Boards and parts | components in their places, with their connections | the C3 MiniTV |

- **A board is made of shared components.** Whatever has the same button has the same press.
- **A module file has data, never code.** It names one of the built-in behaviours.
- **Models are our own drawings.** Photos serve as a reference only and are not in the project. Each file says where its sizes come from.
- **Detail:** what a person can see, press or plug into, and the main chips. Not every resistor.
- The simple shape stays for physics, sensors and the flat view, so a detailed look costs them nothing.

### Circuits

A small solver finds the steady voltages and currents. Transistors, relays and diodes are switches, and logic chips act on their inputs.

**Turned down: SPICE.** It is slow beside PWM, and can fail without a reason that a child can use. Filters, smoothing and
amplifiers with feedback are therefore shown but marked as not simulated.

### Imported extensions and unknown parts (decided 2026-12-29)

- After an import the editor asks which part the extension works. It offers the three closest parts that are simulated, or a **plain block** that
  accepts everything and answers 0. Only a part with the same chip can be trusted, and the choice says which kind each is.
- The C++ of an extension is built in the browser and runs on the simulated pins. A block whose C++ may not work there says so, with the reason.
- Real imports are not tested one by one. Of 195 surveyed extensions 133 build for the simulation.

**State:** released in v1.4.0. Nothing has been compared with real boards in a systematic way. Ranges, strengths and speeds come from data sheets or are
estimates, and each file says which.

## 14. Simulation: the world

### Physics (decided 2026-12-29)

**Specification.** Things have weight and grip. They can be pushed, carried, dropped, and tip over. A servo gives only the strength it has.

- MuJoCo 4.2.0 does the physics (Apache-2.0). *Turned down:* Rapier, whose joints sagged in the trial with a robot arm.
- This replaced an earlier decision to use measured movement only. Where a real robot was measured, the measurement is right and the physics is corrected.
- Physics and program share one clock. On a slow computer the simulated time slows down, and the tab says by how much.
- *Run* starts from what was built, and *Back to the start* returns to it.

### Building

- Beams, plates, wheels, hinges and more snap together at their holes. A gripper sits on a servo.
- Ready-made objects are drawn for this project. Own models (`.glb`, `.gltf`, `.stl`) can be up to 6 MB. They are saved in the project, so whoever gives the project
  away gives them away too.

### Handles (decided 2026-12-31)

| Handle | Does |
|---|---|
| Three round arrows | turn: in steps of 45° over the inner ring, 15° over the outer one, 1° outside. With Shift always 45° |
| Cone on top | lifts. The key D puts the thing down |
| Squares | change the size, for shapes of the world only |
| The thing itself | moves. With Shift along one side only |

- **Only shapes of the world can be resized.** A board or a servo has the size it has.
- Escape ends a drag and changes nothing. Each drag is one step to undo.

### Line tiles and courses (decided 2026-12-31)

**Specification.** Square tiles of 30 cm that snap together to a route, for line followers, roads and mazes.

- **Pieces:** straight, curves, right angles, branches, crossing, roundabout, wave, zigzag, gap, colour field, start, finish, dead end, ramp and bridge.
- **A click continues the line** from the selected tile. A dragged tile snaps to the nearest one. A whole route moves and turns together.
- **Look,** for one tile or the whole route: line, road, walls, or walls with a line. All colours are free, and a button swaps line and ground.
- **Courses:** ring, figure eight with a bridge, a challenge, random ones, a random maze. A button puts the robot on the start.
- **During a run:** time, laps, and how often the robot left the line.
- **On paper:** all tiles in real size on A4 or Letter.
- **Ramps rise by 14°.** At 18° a light car tipped over.
- The mats stay beside the tiles, for pictures, shades of grey and older projects.

### Pictures and videos (decided 2026-12-31)

A framed picture can stand in the world for the simulated camera. It shows one of our pictures, an own one, or an own video. The project keeps at
most five videos of up to 6 MB each. Only cameras see the content; to a colour sensor the picture has the colour of its frame.

**State:** physics, building and models released in v1.4.0; handles, tiles and pictures in v1.5.0.

## 15. Simulation: camera, sound and the web

### Camera

The camera of the simulated board sees the 3D world, a picture, a video, or the computer's camera. The person chooses.

- The computer's camera is on only while a program runs, and a sign shows it.
- QR codes are really read. **Faces and hands are not recognised:** the person puts a frame where one is. The card says so, so that nobody takes it for
  recognition.

### Sound

Buzzers and loudspeakers are heard, at normal speed only. The computer's microphone follows the same rules as its camera. The
Bluetooth adapter is simulated with a loudspeaker and a headset that only exist there.

### The web (decided 2026-12-31 and 2027-01-01)

**Specification.** The simulated board is always in a Wi-Fi network. Web blocks and radio stations really work, as far as a browser lets a page
read the site. Where it does not, the person sees which site was blocked and why.

**The limit.** A browser lets a page read another site only when that site allows it (CORS). Most ordinary websites do not. A real board has no such rule.

**The note.** A browser does not tell a page the reason. So the simulator asks a second time without wanting to read the answer. If that comes back, the
site is there and refuses.

| Reason shown | How it is known |
|---|---|
| The site does not allow other web pages to read it | the second request got an answer |
| No secure answer (https) | the editor came over https, and nothing answered there |
| It is in your own network | from the name or address |
| The computer is offline | from the browser |
| The connection is not for a web page | the program opened a TCP or UDP connection |
| Nothing was sent | the program wanted to send data. The simulation only gets pages |
| Nothing answers | the second request failed, too |

Each site and reason is said once, four at most, with a link to a page of the guide that names services that work. The console has the same in a line. No
cookies go along with a request.

**Turned down (2027-01-01):** programs that need these are tried on a real board.

- the computer's clock in place of a time server;
- a panel to visit the simulated board as another device would;
- messages between several simulated boards;
- a relay server, or a real board that fetches pages for the simulated one.

**State:** web access released in v1.5.0, the notes are built and not released. More:
[docs/guide/The-web-in-the-simulation.md](docs/guide/The-web-in-the-simulation.md).

## 16. Block styles

**Specification.** Changing the board, the project or the wiring any number of times does not slow the editor down.

**The fault.** scratch-blocks' `setTheme` adds a `…_selected` style to every block style, also to those that end in `_selected` already. We call
it once per category, so the number of styles grew with every refresh: from about 2,100 to 20,500 in twelve project changes, and loading went from 0.9 to 3.1
seconds.

**The fix.** Styles that end in `_selected_selected` are removed before each `setTheme`. Nothing uses them. The number stays at 170, and
the colours are the same.

**State:** released in v1.5.2.

## 17. Releases

| What | Name | Rule |
|---|---|---|
| Firmware | `fw-<board>-<api>-<version>` | The version is the first ten characters of the commit it was built from |
| Editor | `vX.Y.Z` | The tag is the version the editor shows |
| Guide | the wiki of the site repository | Made from `docs/guide` at each editor release |

- **Order.** Firmware goes out first, then a pull request points the boards at it, then the editor's tag. The site copies the images from the
  releases, so its deployment fails when one is missing.
- **Merge commits only.** Squashing would make new commits, and the version of an image would name one that is not on `main`.
- **Nothing is published on a failed check.** The release repeats every check. A test known to be unreliable may be repeated once.
- **Two sites.** Every merge to `main` changes the test site. The live site changes with a release only.
- **Every C++ compiler** that a release names is placed on the site by reading the release, not from a list kept by hand (2026-12-30). An older
  release can so be deployed again.
- **Hardware.** The pull request of a firmware release says which boards ran this exact image, which an earlier one, and which none.

More: [README.CONTRIBUTING.md](README.CONTRIBUTING.md), [docs/release-checklist.md](docs/release-checklist.md).

**Agreed, not built (2026-12-31):** faster checks. The browser tests run in parallel parts, and a release does not repeat the checks when
exactly the same files have just passed.

## 18. Input in the simulation

**State:** decided and built 2027-01-01. The guide's page is
[docs/guide/Keys-and-gestures-in-the-simulation.md](docs/guide/Keys-and-gestures-in-the-simulation.md).

### Why

A mouse presses one thing at a time, so K1 and K2 of the C3 MiniTV could not be pressed together. Swiping with a mouse on a small simulated screen
works, but is fiddly. Before:

| Way | Two buttons at once? |
|---|---|
| Two fingers, flat view | yes |
| Mouse | no |
| Space bar on one, mouse on the other | no: the click lets go of the first |
| 3D view | no: it followed one press at a time |

### Keys for buttons

- **Assigning.** The card of each button has a small label with its key. A click on it says "Press a key…", and the next key is taken. Escape cancels, and *No
  key* takes the key away.
- **From the start** the devices with a single button have the keys 1 to 9, in their order. K1 is 1 and K2 is 2. Keypads, joysticks and gestures have no key
  until the person chooses one: a keypad would use up all digits.
- **A key that is already assigned** is not taken over silently. The card says what it does ("1 already presses K1") and offers:

  | Choice | Result |
  |---|---|
  | Move it here | the other button has no key any more |
  | Use it for both | the key presses both, for example K1 and K2 together |
  | Cancel | nothing changes |

- **Allowed** are letters, digits and punctuation marks. Everything else is refused, with the reason:

  | Keys | Used for |
  |---|---|
  | Tab, Enter, space, Escape | moving through the page and working its controls |
  | anything with Ctrl, Alt or Cmd | the browser and the editor |
  | arrows, +, -, = | turning and zooming the 3D view |

- **When they work:** while a program runs and the Simulation tab is open, in the flat view and in 3D. Never while the person types in a field, and not
  while building. The letter D, which puts a thing down while building, can therefore be a key.
- **Nothing gets stuck:** all buttons are let go when the window or the tab is left, and when the program stops.
- **Saved in the project,** by the place of the key on the keyboard and not by its letter. An input method for Japanese, Korean or Chinese does not get in the
  way. A new key is no step to undo and does not reset the running world.

### Gestures on touch screens

The card of a touch screen has a list of gestures and a **Do it** button. A visible dot makes the movement on the screen, in simulated time, and the
simulated touch chip recognises it as it would a finger's. So the program gets it by the usual way. A gesture can have a key, too.

| Boards | Gestures |
|---|---|
| 1.28 BOX, 1.43 AMOLED, Waveshare 1.69, both watches | swipe up, down, left and right; tap; double tap; long press |
| ESP32-P4 with a large display | the same movements. Its touch chip reports fingers, not gestures, so the program has to work them out |

**A gesture hat runs once per gesture, on real boards as well.** The chip reports a gesture for about 50 ms (250 ms on the watches), and a fast program
looks many times in that time: one swipe started the block again and again. The generated program now remembers what it has seen. What one hat reads is
kept for the hat it is meant for.

### Two fingers, and finding a button in 3D

- Two fingers on a touch screen of the computer press two buttons, in 3D as in the flat view.
- A click on the name of a part below the 3D view opens its card and turns the board until the part is seen well, by the smallest turn that does it. K1 and
  K2 are on the far side of the MiniTV at first; the two buttons in front are BOOT and RESET.

### K1, K2 and K1+K2

**The fault, on real boards as well.** The firmware reports each press once: `get_button(1)` gives it to the first that asks. The hat *when button K1+K2
pressed* asked for both, one after the other, and so took the press away from *when button K1 pressed*. In a test with all three hats K1 was noticed
2 times out of 6, and K1+K2 never. K1+K2 alone could start when K2 was pressed and K1 much later.

**Specification.**

- **Every hat sees each press.** The program asks once and starts all hats that wait for the same thing.
- **K1+K2 starts once when both are down,** however far apart they were pressed. It starts again only after they were not both down for 50 ms.
- **K1 and K2 on their own start as well** when both are pressed. Two fingers never land at the same moment, so a board cannot know that a second
  press will follow.
- It works with the firmware people have: only the generated program changed.

**Limits.** K1+K2 is missed when both are pressed and let go while another block's script is busy. The *button … pressed?* block still takes a press
away from others that ask for it, so `K1 pressed? and K2 pressed?` is not a way to ask for both.

**Tried** in the simulation only, not on a real board yet.

### A press while the program starts

The simulator loads for a second or two before the program runs, and a press in that time was lost. It is now kept until the program first looks at that
button or screen, and then given on at the pace it was made. This holds for the first three seconds of the program, and the program has ten to look: on a
slow computer it looks late. A real board has no such wait.

### Turned down and put off

| Idea | Decision |
|---|---|
| A *Hold* switch on each button | Not built: a key per button does the same, and is quicker |
| An extra K1+K2 button | Not built: it suits one board, and no other pair of buttons |
| Pinch in and out | Later, and for the P4 only: the other boards report one finger. The simulation carries one finger so far |
| *When pinched* block for the P4 | Later |
| A list of movements for the micro:bit, such as shake and tilt | Later. A shake button and sliders for tilting exist |

## 19. Text, numbers and colours in a program

**State:** decided and built 2027-01-01. It changes only the Python made from the blocks, so it works with the firmware people have.

### The rule

What a person types **stays as they typed it until something calculates or compares with it**, as on the stage.

| Typed into a variable | Kept as | joined to "Agent " | length | + 1 | = 7? |
|---|---|---|---|---|---|
| `007` | the text `007` | `Agent 007` | 3 | 8 | yes |
| `1.50` | the text `1.50` | `Agent 1.50` | 4 | 2.5 | no |
| `5` | the number 5 | `Agent 5` | 1 | 6 | no |

Before, everything that looked like a number became one: `007` was 7, and *length of* or *letter … of* stopped the program with an error.

### How the program is made

- **A number that reads the same as text or as number** (`5`, `-0.5`, `11100111`) is a number from the start, because nothing gets lost. So most programs
  look as before: `score = score + 1`.
- **Other digits** (`007`, `1.50`, very long numbers) stay text.
- **Reading a text as a number** is added only where a variable, list or argument may hold such a text and a block needs a number. A small helper
  goes into the program for it: `to_number(code) + 1`.
- **Comparing** follows the stage: as numbers if both are numbers, else as texts. A PIN joined out of single digits therefore equals the number `1234`, and
  `007` equals 7. Whoever needs to tell these two apart compares the length as well.
- **A word** counts as 0 in a sum, as on the stage.
- **Lists** follow the same rule, and so does looking for something in them.

### Colours

- A colour typed into a variable (`#ff0000`) is read as a colour where something is drawn. Before, the program stopped with an error.
- *r g b to hex* works with variables. Before, a part that was not typed counted as 0, without any message: red from a variable gave black.

### Blocks of the stage in a board's program

A project may have scripts for the stage and for the board. The board's program leaves out what only the stage has and says so in a comment in its place and in the
block's tooltip, in the person's language. Before, one *when flag clicked* replaced the whole program by a line of English.

A hat is left out with its script. A single block does nothing, and a value is 0 or *false*. The upload is not stopped: the rest of the program is
fine.


## 20. Colour screens as parts

**Specification (2027-01-02).** A screen with an ST7789 wired to a development board: text, lines and shapes in any colour. Made for the long 2.25" one
(76×284), and for the usual sizes from 1.14" to 2.8".

- **No new firmware.** The driver is a file that goes along with the program. Most of these boards have no LVGL.
- **Drawing changes a picture in memory; what changed is sent 20 ms later.** *Why:* clearing and writing again does not flicker, and no block is
  needed to show the picture. It can happen in the middle of another block, so the screen needs an SPI bus of its own; the part says so.
- **One byte for each pixel, which chooses one of 256 colours.** A new colour takes the next free place. Where memory is short, 16 colours with half the memory.
  *Why:* two bytes for each pixel, as the screen wants them, are 150 KB for 240×320, which no board without extra memory has in one piece.
- **The colours and the level that lights the screen are settings** of the setup block and of the part. *Why:* the 2.25" glass is sold on several boards. The data
  sheet of one says that a high BL lights it, and owners of another found that a low one does. The same goes for red and blue.
- **The speed of the SPI bus** is raised to 40 MHz while the screen is sent and put back after it.

**Limits.** No pictures and no sprites on such a screen. Large letters are enlarged ones, as on [e-paper](#11-e-paper).

| On an ESP32-S3, measured | 76×284 | 240×320 |
|---|---|---|
| The whole picture | 22 ms | 73 ms |
| A square of 20×20 pixels | 5 ms | 5 ms |
| Clear, write nine letters, send | 39 ms | 89 ms |

**One drawing module for the screens that are parts** (`shared/makerblocks_picture.py`, 2027-01-02). It has the letters, lines and shapes, and
for quick screens the record of what changed. E-paper and the ST7789 are built on it. A new screen needs only its commands and its colour format.

- **What stays apart:** *show* on e-paper, where the program decides when to wait for the slow refresh, and the screens built into boards,
  which draw with LVGL.
- **Not on it yet:** the SSD1306 OLED, whose blocks have a drawing layer of their own (`makerblocks_screens`), which also serves drivers that are
  imported from elsewhere. So it still has no circle, no letter sizes and no *turn*.
- **Drivers with data in their comments go to the board as Python.** *Why:* compiled ones lose it. Up to v1.5.4 this made every upload of the
  e-paper blocks fail on a real board with "no e-paper panel".

**State:** released in v1.6.0. The driver ran on a real ESP32-S3, but nobody has tried a real screen yet: how the 2.25" one lies in its controller's memory, its
colours and its backlight are from what owners report.

## 21. Distance grids

**Specification (2027-01-02).** Sensors that measure the distance in 8×8 or 4×4 directions at once: ST's VL53L5CX, VL53L7CX and VL53L8CX. What shops call
"VL53L5X V2" is a board with a VL53L5CX; ST has no chip of that name.

- **Blocks for questions, not for 64 numbers:** the nearest distance in a part of the picture, in which column and row it is, whether something is nearer
  than so many centimetres, and a *when* block for it. The distance in one direction is there too.
  *Why:* a robot wants to know "something on the left?", and a loop over 64 values is slow and hard to read.
- **400 cm means nothing there**, as with the ultrasonic sensor, so "nearer than" works in every case.
- **The chip is chosen in the setup block.** *Why:* a VL53L5CX and a VL53L7CX give the same answer when asked what they are, but need different programs.
- **The chip's program goes to the board as a file of its own** (86 KB), only with programs that use that chip. The board passes it on at each start, which
  takes about 3 seconds. The chip forgets it without power.
- **A block for a board that is turned.** *Why:* makers solder the chip in different directions, and nothing on the bus tells which.

**State:** the chip gets ST's own program, byte for byte, and the start writes the same values to the same places as ST's driver does. The blocks' driver
ran on a real ESP32-S3 against a pretend chip. Nobody has tried a real sensor yet.

## 22. Open points

- **Touch without a start block.** On the BOX, the AMOLED, the Waveshare 1.69 and the watches the touch chip starts with the screen. A program without *when
  board starts* or a drawing block never notices a touch. `touch_get()` should start the screen itself, as on the P4. This needs new firmware for five boards.
- **How long a gesture is reported** was measured once, for one swipe on the BOX. Whether the chip forgets it with the first reading is not known.
- A block that says whether a button **is held down**, beside the one that reports a press: an idea, not decided.
- **Values that a board's blocks give** (from the radio, a serial line, a file) are not known to be text or number, so they are not read as a number by
  themselves.
- The AMOLED's firmware and the YD-ESP32-S3 were never tried on the real board, but carry no *Work in progress* mark. By the rule in
  [chapter 2](#boards-nobody-has-tested-decided-2026-12-30) they should.
- The simulation was never compared with real boards. The AI Dog's steps and weight are the first thing to measure.
- Internet radio over the Bluetooth adapter, and the example projects, have to run on real boards.
- After a change to a larger board, things in the 3D view can cover each other. The view should show everything by itself (agreed, not
  built).
- One setup block for a whole motor driver: undecided.
