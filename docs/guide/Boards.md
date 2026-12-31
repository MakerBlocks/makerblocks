<!-- The source of this page is docs/guide/Boards.md in MakerBlocks/makerblocks. -->
_[Edit this page](https://github.com/MakerBlocks/makerblocks/edit/main/docs/guide/Boards.md)_

# Boards

The ESP32 boards (the SpotPear boards, the ESP32-C3 SuperMini, the ESP32-C3 0.42" OLED, the ESP32-C6 boards, the
ESP32-S3 development boards, the XIAO ESP32-S3, the ESP32 DevKit, the T-Dongle S3, the T-Watch S3, the T-Watch 2020 V3, the eArm and the Waveshare 1.69 LCD) run the MakerBlocks firmware, a MicroPython made
for them; the editor installs and updates it from the connect dialog.
The block palette changes with the board: each one shows the categories of what it has.

**Settings > Board settings** has everything else about the board you chose:

- **General settings:** the board's own settings, such as Wi-Fi and the code for programming without the cable.
- **Board information:** what the connected board says about itself, and where to find it without the cable.
- **Firmware:** the version on the board and the editor's. Update the board, reflash it when it misbehaves, or choose
  another type of firmware if the board has more than one. A dot on Settings shows that there is an update.
- **Pack drivers:** whether the drivers of block packs go to the board compiled or as Python.
- **Bluetooth bridge:** whether you reach boards through one.
- **Program mode:** programs are uploaded to the board. None of the boards has another mode yet.

**Work in progress:** the device library marks the Waveshare 1.69 LCD, the T-Watch S3, the T-Watch 2020 V3, the eArm, the XIAO
ESP32-S3 and the ESP32 DevKit with these words. Nobody has tested MakerBlocks on these boards yet. You can
use their blocks and install their firmware, but both may contain mistakes, and you use them at your own risk. The editor says so when you choose one. Tell us if you tried one.

## C3 MiniTV (SpotPear C3-1.44)

The keychain with a square 1.44" screen.

- ESP32-C3, a 128 × 128 colour screen, two buttons (K1, K2), an LED.
- Five pins on its header: IO1, IO6, IO7, IO20, IO21 (digital, PWM; IO1 reads analog).
- Wi-Fi, Bluetooth, and ESP-NOW radio between boards.
- Blocks: Pins, Engines (I2C, UART, SPI, PWM, buzzer), Timers, Display, Sprites, Sound (a buzzer on a pin),
  Sensor (the buttons), Wireless, Network, Messages, JSON, QR code, Console.

## 1.28 BOX (SpotPear S3-1.28 LCD BOX)

A round box with a 1.28" touch screen.

- ESP32-S3 (16 MB flash, 8 MB PSRAM), a 240 × 240 round touch screen, a speaker and microphones, a micro-SD slot,
  a battery, one button, an LED.
- Seven pins: P14, P9, TX, RX, P13, P11, P10.
- Wi-Fi, Bluetooth, ESP-NOW.
- The micro-SD card has to be FAT32. Cards over 32 GB come as exFAT, which the board does not read: format them as FAT32
  first. The SD card blocks add lines to text files (a log of measurements, for example) and read them. Sound and
  picture files on the card start with `/sd/`, for example `/sd/hello.wav`. Use the block that finishes with the card
  before you take it out.
- Blocks: Pins, Engines, Display, Sprites, Animation, Touch (taps and gestures), Sensors, Sound, Sound files,
  Microphone, SD card, Power (battery), Board, Network, Messages, JSON, QR code, Pictures, Images, Timers,
  Console.

## 1.43 AMOLED (SpotPear S3-1.43 AMOLED)

A round 1.43" AMOLED touch screen.

- ESP32-S3, a 466 × 466 round AMOLED touch screen, a speaker and microphones, a battery, one button, an LED.
- No user pins.
- Wi-Fi, Bluetooth, ESP-NOW.
- Blocks: Display, Sprites, Animation, Touch, Sensors, Sound, Sound files, Microphone, Power, Board, Network,
  Messages, JSON, QR code, Pictures, Images, Timers, Console.

## AI Dog (SpotPear ESP32-S3 AI Dog)

A small robot dog with four legs and an OLED face. Its firmware was tried on one dog: its screen, sound, microphone and lights work,
and its legs pose and walk while the dog is held up. Nobody has let it walk on the floor yet, and dogs with a tail or a fan are
untested.

- ESP32-S3, a 128 × 64 one-colour OLED screen, four leg servos and a tail servo, a microphone, a speaker, a battery.
- A touch button, the BOOT button, four colour lights and a status LED.
- Dogs differ. The dog finds out which screen it has (1.3 or 0.96 inch); choose the screen in the General settings if the
  picture looks wrong, and its direction and the optional fan there too.
- No user pins.
- Wi-Fi, Bluetooth, ESP-NOW.
- The screen has one colour: drawings in a colour light its pixels, black and very dark colours leave them off,
  and costumes and backdrops are turned into black and white dots.
- Blocks: Display, Sprites, Animation, Legs (poses, walking, waving, the tail, each leg's angle), Lights, Sound,
  Sound files, Microphone, Power, Board (the touch button and the fan too), Network, Messages, JSON, QR code,
  Pictures, Images, Timers, Console.

## ESP32-C3 SuperMini (MakerGO ESP32-C3 SuperMini)

A thumb-sized ESP32-C3 board without a screen. Its firmware is in the editor, but it was made before anyone could
try it on the board: tell us how it goes.

- ESP32-C3 (4 MB flash), a blue LED (IO8), the BOOT button (IO9), a reset button.
- Thirteen pins: IO0 to IO10, IO20, IO21 (digital, PWM; IO0 to IO4 read analog). IO2, IO8 and IO9 decide how the
  board starts: nothing may hold them low, or press BOOT, while it resets.
- Wi-Fi, Bluetooth, ESP-NOW.
- A board that comes with CircuitPython or an Arduino program: choose the SuperMini in the device library and
  connect; the editor sees other software and offers to install the MakerBlocks firmware. If it cannot reach the
  board, hold BOOT, press and release RESET, release BOOT, and connect again.
- Blocks: Pins, Engines (I2C, UART, SPI, PWM, buzzer), Timers, LED, Sound (a buzzer on a pin), Sensor (the BOOT
  button), Wireless, Network, Messages, JSON, Console.

## ESP32-C3 0.42" OLED (ABrobot)

A thumb-sized purple ESP32-C3 board with a tiny screen between its two rows of pins.

- ESP32-C3 (4 MB flash), a 0.42" one-colour OLED screen of 72 × 40 pixels, a blue LED (IO8), the BOOT button (BO0 on the
  board, IO9), a reset button (RST).
- Thirteen pins: IO0 to IO10, IO20 (RX), IO21 (TX) (digital, PWM; IO0 to IO4 read analog). IO5 (SDA) and IO6 (SCL) are the
  screen's I2C bus: other I2C devices can share them as I2C #1, nothing else can use them. IO2, IO8 and IO9 decide how the
  board starts: nothing may hold them low, or press BOOT, while it resets.
- Wi-Fi, Bluetooth, ESP-NOW. Programs can go to the board over Wi-Fi; new firmware needs the USB cable.
- The screen has one colour: drawings in a colour light its pixels, black and very dark colours leave them off,
  and costumes and backdrops are turned into black and white dots. A line of text has room for about eight letters.
- If the picture is upside down for how you hold the board, turn it under Settings > Board settings > General settings.
- A new board runs the seller's own program: choose the board in the device library and connect; the editor sees other
  software and offers to install the MakerBlocks firmware. If it cannot reach the board, hold BO0, press and release RST,
  release BO0, and connect again.
- Blocks: Pins, Engines (I2C, UART, SPI, PWM, buzzer), Timers, Display, Sprites, Animation, LED, Sound (a buzzer on a pin),
  Sensor (the BOOT button), Wireless, Network, Messages, JSON, Console.

## ESP32-C6-DevKitC-1 (Espressif)

Espressif's own board for the ESP32-C6, without a screen. It has the same firmware as the nanoESP32-C6 below.

- ESP32-C6 with 8 MB of flash, an RGB LED (IO8), the BOOT button (IO9), a reset button.
- Nineteen pins: IO0 to IO7, IO10, IO11, IO15 and IO18 to IO23 for anything (digital, PWM; IO0 to IO6 read analog), and
  IO8 and IO9, which the LED and the button use. IO8 and IO9 decide how the board starts: nothing may hold them low,
  or press BOOT, while it resets.
- The pins marked TX and RX are the console, and 12 and 13 belong to the USB socket: programs cannot use them.
- Two USB-C sockets, and both work with the editor: **USB** goes to the chip itself, **UART** through a serial chip.
- One I2C bus, on any two pins; more I2C buses work in software, more slowly.
- Wi-Fi, Bluetooth, ESP-NOW. Programs and new firmware can go to the board without the cable.
- A new board runs Espressif's demo: choose the board in the device library and connect; the editor sees other
  software and offers to install the MakerBlocks firmware. If it cannot reach the board, hold BOOT, press and release
  RST, release BOOT, and connect again.
- Blocks: Pins, Engines (I2C, UART, SPI, PWM, buzzer), Timers, LED, Sound (a buzzer on a pin, or a loudspeaker
  with the extension "Speaker (I2S amplifier)"), Sensor (the BOOT button), Wireless, Network, Messages, JSON, Console.

## nanoESP32-C6 (MuseLab)

Much the same board as the ESP32-C6-DevKitC-1, by MuseLab: all of the above goes for it too, with these differences.

- The pins are in **another order**: IO2 and IO3 are in the other row, and so are 12 and 13. Follow the names printed on
  the board, and choose this board in the editor so that the wiring drawing is right.
- Its USB-C sockets are marked **ESP32C6** (the chip itself) and **CH343** (the serial chip).
- The firmware cannot tell the two boards apart. If the editor calls yours a DevKitC-1, choose the nanoESP32-C6 in the
  device library.
- Blocks: Pins, Engines (I2C, UART, SPI, PWM, buzzer), Timers, LED, Sound (a buzzer on a pin, or a loudspeaker
  with the extension "Speaker (I2S amplifier)"), Sensor (the BOOT button), Wireless, Network, Messages, JSON, Console.

## ESP32-S3-DevKitC-1 (Espressif)

Espressif's own board for the ESP32-S3, without a screen. It has the same firmware as the Freenove board below.

- ESP32-S3 with at least 8 MB of flash, an RGB LED, the BOOT button (IO0), a reset button. Many versions have 8 MB of extra
  memory (PSRAM); programs use it by themselves. The firmware uses 8 MB of the flash, also where there is more.
- **Look at the text on the module's metal cover.** If it says **N8R2**, choose the [ESP32-S3 N8R2](#esp32-s3-n8r2) in the device
  library: its firmware uses that module's extra memory. The versions N8, N8R8 and N16R8 belong here. The one with the
  **WROOM-2** module (N32R16V) does not work: it needs another firmware.
- **The RGB LED is on IO48 on version 1.0 of the board and on IO38 on version 1.1.** Choose yours under Settings > Board
  settings > General settings.
- Twenty-nine pins: IO0 to IO18, IO21, IO38 to IO42 and IO45 to IO48 (digital, PWM). IO1 to IO10 read analog, IO1 to IO14 feel a
  touch. IO0, IO3, IO45 and IO46 decide how the board starts: connect nothing there that holds them high or low while it
  resets.
- The pins marked TX and RX are the console, 19 and 20 belong to the USB socket, and 35, 36 and 37 to the extra memory:
  programs cannot use them.
- Two micro-USB sockets, and both work with the editor: **USB** goes to the chip itself, **UART** through a serial chip.
- Two I2C buses, on any pins; more I2C buses work in software, more slowly.
- Wi-Fi, Bluetooth, ESP-NOW. Programs and new firmware can go to the board without the cable.
- A new board runs Espressif's demo: choose the board in the device library and connect; the editor sees other
  software and offers to install the MakerBlocks firmware. If it cannot reach the board, hold BOOT, press and release
  RESET, release BOOT, and connect again.
- Blocks: Pins, Engines (I2C, UART, SPI, PWM, buzzer), Timers, LED, Sound (a buzzer on a pin, or a loudspeaker
  with the extension "Speaker (I2S amplifier)"), Sensor (the BOOT button), Wireless, Network, Messages, JSON, Console.

## Freenove ESP32-S3 WROOM Lite (FNK0099)

Freenove's version of the ESP32-S3-DevKitC-1: all of the above goes for it too, with these differences. The red board has
16 MB of flash, the black one 8 MB; both have the extra memory.

- The RGB LED is always on IO48, so there is nothing to choose. A blue LED lights when IO2 is high.
- The rows of pins have the same order but are shorter: one 3V3 and one GND. The reset pin is marked **EN**, its button
  **EN/RST**.
- Its sockets are USB-C, one to the chip itself and one through a serial chip. Either works.
- The firmware cannot tell the two boards apart. If the editor calls yours a DevKitC-1, choose the Freenove board in the
  device library.
- Blocks: Pins, Engines (I2C, UART, SPI, PWM, buzzer), Timers, LED, Sound (a buzzer on a pin, or a loudspeaker
  with the extension "Speaker (I2S amplifier)"), Sensor (the BOOT button), Wireless, Network, Messages, JSON, Console.

## YD-ESP32-S3 (sold as "ESP32-S3 N16R8")

VCC-GND's version of the ESP32-S3-DevKitC-1, which other makers copy; shops often sell it as "ESP32-S3 N16R8" with no
other name. You know it by the two pairs of solder pads marked **RGB** and **IN-OUT** and by the buttons next to the module.
All about the DevKitC-1 goes for it too, with these differences.

- The RGB LED is on IO48. It lights only when the two **RGB** pads are joined with a drop of solder: some boards come with
  that done, others do not. (A picture of the pins that some shops show has the LED at 47.)
- **The 5V pin only takes power in**, unlike Espressif's: a sensor or motor connected there gets nothing from USB. Joining the
  two **IN-OUT** pads with solder makes it give USB's 5 V; then never connect a supply of your own to it while USB is
  plugged in.
- Its sockets are USB-C. With the sockets towards you, the left one goes to the chip itself and the right one through a
  serial chip (CH343). Either works.
- Shops sell a board with a CP2102 serial chip and the buttons next to the sockets under the same name. That one is a copy of
  the DevKitC-1 v1.1: choose the ESP32-S3-DevKitC-1 and set its LED to IO38.
- Many of these boards come with another module than the shop says. If the text on its metal cover ends in **N8R2**, choose the
  [ESP32-S3 N8R2](#esp32-s3-n8r2) instead.
- The firmware cannot tell the boards apart. If the editor calls yours a DevKitC-1, choose the YD-ESP32-S3 in the device
  library.
- Blocks: Pins, Engines (I2C, UART, SPI, PWM, buzzer), Timers, LED, Sound (a buzzer on a pin, or a loudspeaker
  with the extension "Speaker (I2S amplifier)"), Sensor (the BOOT button), Wireless, Network, Messages, JSON, Console.

## ESP32-S3 N8R2

The ESP32-S3-DevKitC-1, the YD-ESP32-S3 and the many boards like them, when the text on the module's metal cover says **N8R2**
(letters may stand before it, as in P2N8R2). The number after the R is the extra memory: 2 MB here, 8 MB on a module that says R8.
The two kinds of memory need different firmware, and shops do not always send the kind they show. All about the ESP32-S3-DevKitC-1
goes for this one too, with these differences.

- 2 MB of extra memory (PSRAM), which programs use by themselves.
- Thirty-two pins: IO35, IO36 and IO37 are free as well.
- The RGB LED is on IO48 on most boards, and on IO38 on the ESP32-S3-DevKitC-1 version 1.1: choose it under Settings > Board
  settings > General settings. If neither lights it, look for two pads marked **RGB** and join them with a drop of solder.
- The 5V pin gives USB's 5 V, except on boards with two pads marked **IN-OUT**: there it only takes power in until the pads are
  joined with solder.
- With the other ESP32-S3 firmware the board works too, but without its extra memory and those three pins. A board whose module
  says R8 does not find its memory with this one: choose the board by its own name instead.
- Blocks: Pins, Engines (I2C, UART, SPI, PWM, buzzer), Timers, LED, Sound (a buzzer on a pin, or a loudspeaker
  with the extension "Speaker (I2S amplifier)"), Sensor (the BOOT button), Wireless, Network, Messages, JSON, Console.

## XIAO ESP32-S3 (Seeed Studio)

A board as small as a thumb, with the same firmware as the ESP32-S3-DevKitC-1. Two rows of seven pads, a USB-C socket and no
screen.

- ESP32-S3 with 8 MB of flash and 8 MB of extra memory (PSRAM), an orange LED, a BOOT button and a reset button.
- **Press the antenna that came with the board onto its little round socket** before you use Wi-Fi or Bluetooth: one side first,
  then the other. Without it the board does not reach far.
- Eleven pins, with the names on the board: D0 to D10 (digital, PWM). D0 to D5 and D8 to D10 read analog and feel a touch. D2
  decides how the board starts: connect nothing there that holds it high or low while it resets.
- I2C is on D4 (SDA) and D5 (SCL), as on Seeed's own add-on boards; it can go to any other pins.
- **D6 and D7 are free**, for a serial device as well (TX and RX). Only when the board is switched on or its reset button is
  pressed, the chip itself writes one short text on D6, for the first 30 thousandths of a second. When a program restarts the board
  there is no text. Do not connect something to D6 that must not move in that moment, such as a relay.
- The 3V3 pad gives up to 700 mA. The 5V pad gives USB's 5 V. The pads on the underside have no blocks.
- **Choose this board before you install the firmware.** The editor then writes on the board which one it is, and that is what keeps
  D6 and D7 free: with the firmware of an ESP32-S3-DevKitC-1 the two pins are the console.
- The firmware cannot tell the boards apart. If the editor calls yours a DevKitC-1, choose the XIAO ESP32-S3 in the device library.
- Only the plain board. The **Sense** has a second board on top with a camera, a microphone and a card slot. They have no blocks
  here, and the card slot shares D8, D9, D10 and the LED's pin. The **Plus** has more pins.
- Wi-Fi, Bluetooth, ESP-NOW. Programs and new firmware can go to the board without the cable.
- If the editor cannot reach the board, hold BOOT, press and release RESET, release BOOT, and connect again.
- Nobody has run this firmware on the board yet.
- Blocks: Pins, Engines (I2C, UART, SPI, PWM, buzzer), Timers, LED, Sound (a buzzer on a pin, or a loudspeaker
  with the extension "Speaker (I2S amplifier)"), Sensor (the BOOT button), Wireless, Network, Messages, JSON, Console.

## ESP32 DevKit (ESP32-WROOM-32E)

The most common ESP32 board: Espressif's ESP32-DevKitC V4 and the many boards like it, with 38 or 30 pins. It has the
original ESP32, not one of its successors.

- **Look at the text on the module's metal cover:** ESP32-WROOM-32E, or ESP32-WROOM-32UE with a socket for an antenna. The older
  ESP32-WROOM-32 and 32D have the same pins, but nobody has tried them. A **WROVER** module does not belong here.
- 4 MB of flash and no extra memory, so programs have less room than on the ESP32-S3 boards. The BOOT button (IO0) and a reset
  button (**EN**).
- **Not every board has an LED for your program.** Some have an RGB LED on IO16, many a blue one on IO2, and Espressif's own only one
  that shows the power. Choose yours under Settings > Board settings > General settings.
- Twenty-four pins: IO0, IO2, IO4, IO5, IO12 to IO19, IO21 to IO23, IO25 to IO27, IO32 to IO36 and IO39. Boards with 30 pins leave
  out some of them.
  - **IO34, IO35, IO36 (VP) and IO39 (VN) only read analog.** They cannot switch anything on and have no pull-up.
  - IO32 to IO36 and IO39 read analog; IO0, IO2, IO4, IO12 to IO15, IO27, IO32 and IO33 feel a touch.
  - IO0, IO2 and IO12 decide how the board starts. **The board does not start while something holds IO12 high.**
- TX and RX are the console. The six pins marked CLK, D0 to D3 and CMD (IO6 to IO11) belong to the flash: connect nothing there.
- I2C is on IO21 (SDA) and IO22 (SCL); it can go to any other pins.
- The USB socket goes through a serial chip (CP2102, CH340 or CH9102), which needs a driver on some computers.
- If the editor cannot start the installation, hold BOOT while it connects.
- Wi-Fi, Bluetooth, ESP-NOW. Programs can go to the board over Wi-Fi; new firmware, and programming over Bluetooth, are not
  possible without the cable.
- This firmware is tested on the Freenove board below, which has the same module. Nobody has run it on another ESP32 DevKit yet.
- It can also be a **Bluetooth adapter** that plays another board's sound on a Bluetooth speaker: [Bluetooth speakers](Bluetooth-speakers).
- Blocks: Pins, Engines (I2C, UART, SPI, PWM, buzzer), Timers, LED, Sound (a buzzer on a pin, or a loudspeaker
  with the extension "Speaker (I2S amplifier)"), Sensor (the BOOT button), Wireless, Network, Messages, JSON, Console.

## Freenove ESP32 WROOM (FNK0090)

Freenove's board with an ESP32-WROOM-32E module. It runs the firmware of the ESP32 DevKit above.

- The colour of the board says how much flash it has: black 4 MB, blue 8 MB, red 16 MB. The firmware uses 4 MB on all of them.
- **Do not mix it up with the ESP32-S3 WROOM Lite**, which has "ESP32-S3" on it and other pins.
- An RGB LED on IO16 for the LED blocks, a blue LED on IO2, the BOOT button (IO0) and a reset button (**EN**).
- Twenty-four pins: IO0, IO2, IO4, IO5, IO12 to IO19, IO21 to IO23, IO25 to IO27, IO32 to IO36 and IO39. There are three more
  3.3 V pins, two for 5 V and five extra GND pins at the USB end.
  - **IO34, IO35, IO36 (VP) and IO39 (VN) only read analog.** They cannot switch anything on and have no pull-up.
  - IO0, IO2 and IO12 decide how the board starts. **The board does not start while something holds IO12 high.**
- I2C is on IO21 (SDA) and IO22 (SCL); it can go to any other pins.
- The USB-C socket goes through a CH340 serial chip, which needs a driver on some computers.
- If the editor cannot start the installation, hold BOOT while it connects.
- Wi-Fi, Bluetooth, ESP-NOW. Programs can go to the board over Wi-Fi; new firmware, and programming over Bluetooth, are not
  possible without the cable.
- It can also be a **Bluetooth adapter** that plays another board's sound on a Bluetooth speaker: [Bluetooth speakers](Bluetooth-speakers).
- Blocks: Pins, Engines (I2C, UART, SPI, PWM, buzzer), Timers, LED, Sound (a buzzer on a pin, or a loudspeaker
  with the extension "Speaker (I2S amplifier)"), Sensor (the BOOT button), Wireless, Network, Messages, JSON, Console.

## Waveshare ESP32-S3-Touch-LCD-1.69

A small touch screen with round corners and a board on its back, in the shape of a watch.

- ESP32-S3 (16 MB flash, 8 MB PSRAM), a 1.69" 240 × 280 touch screen, a buzzer, a motion sensor, a clock chip, a socket for a
  lithium battery (it charges from USB) and one for the clock's own small battery.
- Three buttons: **RST** restarts the board, **BOOT** and **PWR** are for your program ("when button PWR click"). On the battery, PWR
  switches the board on; hold it for 3 seconds to switch it off. On USB power the board always runs.
- Eight pins on the row of holes along the edge: IO2, IO3, IO17, IO18, TX (IO43) and RX (IO44) (digital, PWM; IO2 and IO3 read
  analog and feel a touch), and SDA and SCL, which are for I2C only. IO3 decides how the board starts: connect nothing there that
  holds it high or low while it resets.
- SDA and SCL are the board's own I2C bus. Other I2C modules can share it as I2C #1 when their address is not 0x15, 0x51 or 0x6B.
- **Hold it upright, the row of holes at the bottom:** then "tilted to the left" and the other directions are as you see them.
- The clock runs on while the board is off, as long as a battery is connected. Set it with a block, or from the internet when the
  board is on your Wi-Fi.
- The first version of the board had its buzzer and power lines on pins the memory needs: with this firmware its buzzer stays
  silent, its PWR button does nothing, and on the battery it runs only while you hold PWR.
- Wi-Fi, Bluetooth, ESP-NOW. Programs and new firmware can go to the board without the cable.
- Nobody has run this firmware on the board yet.
- Blocks: Pins, Engines, Display, Sprites, Animation, Touch (taps and gestures), Sound (the buzzer), Motion sensor, Clock, Power
  (battery), Board, Network, Messages, JSON, QR code, Pictures, Images, Timers, Console.

## T-Watch S3 (LilyGO T-Watch S3)

A watch you can program.

- ESP32-S3 (16 MB flash, 8 MB PSRAM), a 1.54" 240 × 240 touch screen, a speaker, a vibration motor, a motion sensor, a clock chip
  and a battery that charges from its Micro-USB socket. There are no pins to connect anything to.
- One button, the **crown**: "when button click", "long press" and "double click" are for your program. A press switches the
  watch on; held for 6 seconds it switches the watch off.
- Where these pages say to hold BOOT for the update mode, hold the crown.
- To install the MakerBlocks firmware on a watch that the editor cannot reach, the watch has to wait in its start-up mode. Its
  BOOT button is inside, under the battery: hold the crown until the USB port goes away, hold BOOT, press the crown for a
  second, release BOOT, and connect again.
- "Tilted to the left" and the other directions are as you see them with the crown on the right.
- The clock runs on while the watch is off. Set it with a block, or from the internet when the watch is on your Wi-Fi.
- The battery is charged to 4.2 V, a little less full than with LilyGO's own software, which is easier on it.
- The microphone, the infrared LED and the LoRa radio have no blocks yet. Never let a program of your own send with the LoRa radio
  while its antenna is not connected.
- Wi-Fi, Bluetooth, ESP-NOW. Programs and new firmware can go to the watch without the cable.
- Nobody has run this firmware on the watch yet.
- Blocks: Display, Sprites, Animation, Touch (taps and gestures), Sound, Sound files, Motion sensor, Clock, Power (battery), Board
  (vibration, the crown), Network, Messages, JSON, QR code, Pictures, Images, Timers, Console.

## T-Watch 2020 V3 (LilyGO T-Watch 2020 V3)

The T-Watch S3's older sister, on the original ESP32.

- ESP32 (16 MB flash, 8 MB PSRAM), a 1.54" 240 × 240 touch screen, a speaker, a vibration motor, a motion sensor, a clock chip and
  a battery that charges from its Micro-USB socket. There are no pins to connect anything to.
- Only the **V3**: the V1 and the V2 have other parts and connect them to other pins, so this firmware does not run on them. Look
  at the box or the shop's page if you are not sure which one you have.
- One button, the **crown**: "when button click", "long press" and "double click" are for your program. A press switches the
  watch on; held for 6 seconds it switches the watch off.
- Where these pages say to hold BOOT for the update mode, hold the crown.
- The CP2104 serial chip needs a driver on some computers; Chrome and Edge show it as "CP2104 USB to UART Bridge Controller". It
  puts the watch into its start-up mode by itself, so installing the firmware needs no button.
- "Tilted to the left" and the other directions are as you see them with the crown on the right.
- The vibration motor is on or off; it has no strength.
- The clock runs on while the watch is off. Set it with a block, or from the internet when the watch is on your Wi-Fi.
- Pictures and animations are slower than on the T-Watch S3.
- The microphone and the infrared LED have no blocks yet.
- Wi-Fi, Bluetooth, ESP-NOW. Programs and new firmware can go to the watch without the cable.
- Nobody has run this firmware on the watch yet.
- Blocks: Display, Sprites, Animation, Touch (taps and gestures), Sound, Sound files, Motion sensor, Clock, Power (battery), Board
  (vibration, the crown), Network, Messages, JSON, QR code, Pictures, Images, Timers, Console.

## eArm (siyeenove eArm)

A robot arm to build yourself (siyeenove E1R0000), with two joysticks to steer it.

- ESP32-C3 (4 MB flash), four servos (the base, the rear arm, the forearm and the gripper), two joysticks, a buzzer, a holder for a
  18650 battery and a USB-C socket. No screen and no LED for programs.
- **The servos get their power from the battery, through the switch.** On the USB cable alone a program runs, but the arm does not
  move. Charge the battery first: with a weak one the board restarts when the servos start.
- **Keep your hands and other things out of its way.** Nothing moves when the board starts, but the arm's first move is quick,
  because it cannot know how it stands. Never turn a joint by hand while the switch is on.
- Angles go from 0 to 180 degrees. At 90 every joint is in the middle: the arm stands upright and the gripper is open. More turns the
  base to the left, lowers the rear arm and the forearm, and opens the gripper.
- Before you screw the arm together, its servos have to stand at 90: run a program with "move arm to base 90 rear arm 90 forearm 90
  gripper 90".
- The gripper lets go by itself 40 seconds after its last move. The maker advises this: its motor gets too hot when it holds
  something for longer. It can lift about 40 grams.
- "let the joysticks move the arm" in a loop steers the arm as the maker's own program does. The joysticks are also two buttons: push
  one in. For the update mode hold the left one pushed in, where these pages say BOOT.
- Two pins are free: IO18 and IO19, on the servo header beside 5 V, for example for two more servos or as I2C (SDA and SCL).
- Connect the board with its USB cable. The CH340 serial chip needs a driver on some computers; Chrome and Edge show it as "USB
  Serial".
- MakerBlocks replaces the maker's program, with its web page for a phone. The maker's own files bring it back
  ([siyeenove/E1R0000](https://github.com/siyeenove/E1R0000)).
- Wi-Fi, Bluetooth, ESP-NOW. Programs can go to the board over Wi-Fi; new firmware needs the cable.
- Nobody has run this firmware on the arm yet; which way "up or down" of the joysticks counts is not checked either.
- Blocks: Robot arm, Joysticks, Pins, Engines (I2C, UART, PWM, buzzer), Timers, Sound (the buzzer), Wireless, Network, Messages, JSON,
  Console.

## T-Dongle S3 (LilyGO T-Dongle S3)

A USB stick with a small screen. One firmware runs all versions: with a screen, without one, and the S3 Plus. Choose
yours under Settings > Board settings; blocks the version cannot run are marked.

- ESP32-S3 (16 MB flash; the S3 Plus has 8 MB of extra memory), a 0.96" 160 × 80 colour screen, a colour LED, the BOOT
  button, a micro-SD slot inside the USB plug.
- Two pins in the four-pin socket at the end (Qwiic / STEMMA QT, with 3.3 V and GND): IO43 (SDA) and IO44 (SCL). They
  work as I2C, as UART, or as two digital pins. They cannot read analog.
- Wi-Fi, Bluetooth, ESP-NOW.
- There is little memory without the Plus: large pictures and many sprites can run out of it.
- A new stick runs LilyGO's own program: choose the T-Dongle in the device library and connect; the editor sees other
  software and offers to install the MakerBlocks firmware. If it cannot reach the stick, hold the button while you plug
  it in, and connect again.
- The micro-SD card has to be FAT32, as in the 1.28 BOX.
- Work as a USB keyboard or mouse is not supported yet. Neither are the microphone and the infrared parts of the S3
  Plus, which nobody has tried yet.
- Blocks: Pins, Engines, Display, Sprites, Animation, Sound (a buzzer on a pin), SD card, Board (the LED and the
  button), Network, Messages, JSON, QR code, Pictures, Images, Timers, Console.

## ESP32-P4 WIFI6 DEV KIT (Waveshare ESP32-P4-WIFI6-DEV-KIT)

A fast ESP32-P4 board with connectors for a touch display and a camera. Its firmware runs on a real board with a camera, a loudspeaker
and an SD card. Nobody has tried a touch display on it yet.

- ESP32-P4, chip version 3 only for now (a board with a version 1 chip is refused with a message), 32 MB of PSRAM,
  16 MB of flash, the BOOT button, a reset button, a microSD slot, a speaker connector, a headphone jack and a
  microphone.
- Wi-Fi (2.4 GHz) and Bluetooth, on a second chip of the board (an ESP32-C6). There is no ESP-NOW. Programming over
  Bluetooth is off until you switch it on in the General settings. Programming this board without the cable has not been
  tried yet.
- Connect the USB socket marked USB TO UART.
- DISPLAY connector: Waveshare's 7-DSI-TOUCH-A or 10.1-DSI-TOUCH-A touch display. The touch blocks give every finger.
- CAMERA connector: a Raspberry Pi Camera Module 1, 2 or 3. The picture is an image, which the Images blocks take.
- Twenty-three pins on the 40-pin header (digital, PWM; IO20 to IO23 and IO53 read analog). IO7 and IO8 are the
  board's I2C bus, shared with the display, the camera and the audio chip; IO53 switches the speaker amplifier too, and
  IO45 the SD card's power (high turns the card off). IO32, IO33 and IO36 have a resistor to 3.3 V on the board, so they
  read high when nothing is connected. IO24, IO25 (the second USB-C socket) and IO54 (the reset line of the Wi-Fi chip)
  are the board's own.
- Files on the microSD card start with `/sd/`, for example `/sd/photo.bmp`.
- AI vision blocks find faces, hands with their gesture (one to five fingers, thumb up, thumb down, ok, call me) and QR
  codes in an image. They run on the board itself: no picture leaves it.
- Blocks: Pins, Engines, Display, Touch, Camera, Images, AI vision, Sprites, Animation, Sound, Sound files, Microphone, SD card,
  Sensor (the BOOT button), Network, Messages, JSON, QR code, Pictures, Timers, Console.

## BBC micro:bit (V1 and V2)

The pocket-sized board with 25 LEDs. It runs the micro:bit's own MicroPython. The editor connects to the board,
sees whether it is a V1 or a V2, and uploads your program.

- **A board without MicroPython**: the connect window says "This board does not run MicroPython" and offers
  **Install MicroPython**. The browser then shows a second list, of USB devices: choose the micro:bit (it may
  be listed as "BBC micro:bit CMSIS-DAP" or "DAPLink"). The install takes about half a minute, the board
  restarts, and the editor connects. This needs Chrome or Edge.
- **If that does not work**, the window gives you one file to download. Copy it onto the drive the board shows
  on your computer (`MICROBIT`), wait until the board restarts, and connect again. The same file suits V1 and
  V2.
- The MicroPython is the official one, unchanged: v1.1.1 for V1, v2.1.2 for V2. A board that already has
  another release of it is used as it is. Installing empties the board: the program on it is removed.

- The program is all the board can hold: about 20 KB, and no packs with drivers, sprites or sounds.
- The compass block asks you to tilt the board until the display is full the first time it runs.

- nRF52833 (V2) or nRF51822 (V1), a 5 × 5 LED display, two buttons (A, B), an accelerometer and a compass, radio
  between boards; V2 adds a microphone, a speaker and a touch logo.
- Pins P0 to P16, P19 and P20 on the edge connector. Some are used by the board itself (the LED display, the
  buttons, SPI, I2C), and not the same ones on V1 and V2: choose **V1** or **V2** in the bar above the code,
  and every pin menu says what each pin is used for on your board, for example "P3 (LED Col 3)".
- With V1 chosen, the blocks that need the microphone, the touch logo or the volume control are marked ✗.
- Blocks: Pins, Display, Sensor, Sound, Wireless, Console.

## Demo projects

Each board has demo projects, one per category, in the editor's source:
`openblocks/packages/makerblocks-boards/boards/<board>/demos/` (a `README.md` there says what each one shows).
