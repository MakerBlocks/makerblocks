# Bluetooth speakers and headsets

The **Bluetooth sound** extension plays music, notes and the sounds of your project on a Bluetooth speaker or headset.

## Why it takes a second board

Bluetooth speakers use classic Bluetooth. The newer chips (ESP32-S3, C3, C6 and P4) only have Bluetooth Low Energy, so they cannot reach a
speaker. The first ESP32 can. A board with an **ESP32-WROOM** therefore becomes a **Bluetooth adapter**: your board sends it the sound over
wires, and the adapter sends it on by radio.

These boards can be the adapter: [Freenove ESP32 WROOM and ESP32-WROOM-32E DevKit](Boards).

## Make the adapter

1. Connect the ESP32-WROOM board with its USB cable and choose it in the editor.
2. Open **Settings**, then **Board settings**, then **Firmware**, and click **Make it a Bluetooth adapter**. It takes less than a minute.
3. The editor shows the six wires. The board's files stay on it.

The adapter runs no programs of its own. To program it again, connect it: the editor says that it is an adapter and offers the MakerBlocks
firmware.

## Connect the two boards

| Adapter | Your board: the pin you choose in "set up Bluetooth adapter" |
|---|---|
| IO32 | RX |
| IO33 | TX |
| IO25 | LRC |
| IO26 | BCLK |
| IO27 | DIN |
| GND | GND |

- Each board gets its power from **its own USB cable** or power supply. Do not connect the 5V or 3V3 pins of the two boards.
- Keep the wires short, about 20 cm at most.
- In the Wiring tab the adapter is the part **Bluetooth adapter** under *Lights and sound*. The block **set up Bluetooth adapter** places and
  wires it by itself.

These boards have the pins for it: the ESP32-S3 development boards, XIAO ESP32-S3, the ESP32-C6 boards, and a second ESP32-WROOM.

## A first program

1. Add the extension **Bluetooth sound**.
2. Under **when board starts**: **set up Bluetooth adapter #1 …** with your pins.
3. **search for Bluetooth speakers and headsets**. Switch your speaker to pairing mode first; the search takes about ten seconds.
4. **connect to Bluetooth device** with **name of Bluetooth device 1** in it, or write the beginning of your speaker's name.
5. **play tone** or any other Sound block. The Audio streams extension plays internet radio and MP3 files on it, too.

The adapter remembers the speaker. From then on **connect to the last Bluetooth device again** is enough, without a search.

The example `radio-on-bluetooth.sb3` in the
[examples](https://github.com/MakerBlocks/makerblocks/tree/main/docs/examples/simulator) does all this, and it also runs in the Simulation tab, with a
speaker and a headset that only exist there.

## The blue light

| Light | The adapter |
|---|---|
| a short flash every two seconds | waits |
| blinks quickly | searches or connects |
| stays on | is connected |

## When it does not work

- **"the Bluetooth adapter does not answer":** check the adapter's power, the GND wire, and that RX goes to IO32 and TX to IO33.
- **The speaker is not found:** it has to be in pairing mode, and not connected to a phone. Most speakers blink quickly then.
- **It worked before, and now it does not connect:** many speakers switch themselves off after a while. Wake it up and start the program again.
- **It is connected but silent:** check LRC, BCLK and DIN. Turn up **set volume of the Bluetooth device**, and the speaker itself.
- **Only one of the two:** a program can use the adapter or an amplifier on the board's own pins (Speaker extension), not both at once.

## What it cannot do yet

- The microphone of a headset does not work.
- One speaker at a time.
- The sound arrives a moment late, as with every Bluetooth speaker. That is no problem for music, but you notice it in a game.
- The buttons of a headset (**when play or pause is pressed on the Bluetooth device**) are not tested with many models. Many speakers have no
  such buttons.
