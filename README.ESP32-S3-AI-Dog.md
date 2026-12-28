# ESP32-S3 AI Dog — pins, chips, open questions (WORK IN PROGRESS)

> **Work in progress.** Our firmware runs on one real dog since 2026-12-28: screen, speaker, microphone, battery reading,
> Wi-Fi and Bluetooth are checked there, and its legs have posed and walked in the air, which its owner found right. The wiring below is that of a firmware that
> works on a real dog (see Sources); what is still a guess is marked *TO VERIFY*.

The MakerBlocks **ESP32-S3 AI Dog**: a small four-legged robot with an OLED face, a speaker and a battery, sold with
the XiaoZhi voice-assistant firmware. This file is the wiring reference for the editor board
`spotpear-s3-ai-dog` (device id `spotpears3aidog`, manifest `"status": "wip"`) and the MicroPython port
`board-firmware/boards/SPOTPEARS3AIDOG`. No schematic is available.

**Sources.** The pin list supplied at the bench (2026-12-17), and the firmware its owner built and runs on the dog
(`ZZPET-BOT_v1.2.8.bin`, a XiaoZhi 1.9.2 for a board called `zzpet-s3`). Its machine code was read with Espressif's
`objdump` (2026-12-22): the pins, settings and angles each driver is given. None of its code is copied.

## 1. The board

| Part | What it is | Known / to verify |
|---|---|---|
| MCU | ESP32-S3 with **16 MB flash and octal PSRAM** (N16R8), native USB (USB-Serial-JTAG `303a:1001`) | read from a dog: revision 0.2, flash chip JEDEC `1c7018`, which does not take the QIO mode: DIO, as in the dog's own firmware |
| Display | a **128×64 monochrome OLED** on I2C, SDA IO41, SCL IO42, address 0x3C, 400 kHz: either a **1.3 inch SH1106** or a **0.96 inch SSD1306** | known; `oled.py` finds out which: the SH1106 is checked (status byte 0x28 or 0x08; its picture needs segment remap A0 and COM scan C0 to stand upright), *TO VERIFY* with an SSD1306; the board setting *Screen* overrules it |
| Legs | **four servos** at 4.2 V (straight from the battery), 50 Hz PWM, 500–2500 µs for 0–180°: front left IO17, front right IO13, back left IO18, back right IO14, the right-hand ones mirrored | known; *TO VERIFY*: how the poses look, a leg's free range |
| Tail | a fifth servo on IO12; nothing tells whether it is fitted | known |
| Audio out | **NS4168** mono class-D amplifier with an I2S input, no codec and no MCLK: IO7 = SDATA, IO15 = BCLK, IO16 = LRCLK, left slot | checked: the microphone hears its tones. A small speaker: 500 Hz comes out mostly as its overtones, 300 Hz hardly |
| Microphone | an **I2S microphone** on its own port: BCLK IO5, LRCLK IO4, data IO6, 32-bit left slots | checked. After a pause its zero line first swings over the whole range, so the driver drops the first 250 ms; the speaker above volume 10 is more than it can take |
| Lights | **WS2812** on IO8 (the lamp, a chain of up to four; the dog's own firmware has a setting for how many), one on IO48 (the status LED) | both checked. The status LED sits inside the body: easy to miss |
| Fan | optional: PWM on IO9 (PCB 1.2) or IO19 (PCB 1.0 and 1.1, also USB D-) | known; the board setting *Fan*; *TO VERIFY*: whether USB survives on PCB 1.0/1.1 |
| Battery | Li-ion cell, 3.0–4.2 V; VBAT through a 100 kΩ / 100 kΩ divider with 100 nF to IO2 (ADC1 channel 1), so the pin sees VBAT/2 | reads 3.80 V on a dog on USB, 3.72 V while it plays loudly; *TO VERIFY*: against a multimeter |
| Charging | the owner's firmware makes IO1 an input with a pull-up but never reads it | *TO VERIFY*: whether a charge-status line is there |
| Buttons | **BOOT** on GPIO0 (active low, strapping pin); a **touch button** on IO10 (high while touched) | known; the dog seen has no touch button |
| USB | Type-C: power, charging, firmware, REPL | |

## 2. GPIO map

| GPIO | Signal | Direction | Peripheral | Notes |
|---|---|---|---|---|
| 0 | BOOT | in | GPIO, `Pin(0, IN, PULL_UP)` | active low; strapping pin; held at boot: `main.py` is not run (recovery) |
| 4 | microphone LRCLK | out | I2S1 WS | |
| 5 | microphone BCLK | out | I2S1 BCLK | |
| 6 | microphone data | in | I2S1 data in | 32-bit slots, left |
| 2 | VBAT/2 | in (analog) | ADC1 channel 1, `ADC(Pin(2), atten=ADC.ATTN_11DB)` | `read_uv() * 2` is VBAT |
| 7 | I2S SDATA | out | I2S0 data out | NS4168 SDATA |
| 8 | lamp: 4 × WS2812 | out | `neopixel` | |
| 9 | fan on PCB 1.2 | out | PWM 25 kHz | only with the board setting |
| 10 | touch button | in | `Pin(10, IN, PULL_DOWN)` | high while touched |
| 12 | servo tail | out | PWM 50 Hz | |
| 13 | servo front right (leg 2) | out | PWM 50 Hz | mirrored |
| 14 | servo back right (leg 4) | out | PWM 50 Hz | mirrored |
| 15 | I2S BCLK | out | I2S0 BCLK | NS4168 BCLK |
| 16 | I2S LRCLK | out | I2S0 WS | NS4168 LRCLK (it also picks the channel: left on low) |
| 17 | servo front left (leg 1) | out | PWM 50 Hz | |
| 18 | servo back left (leg 3) | out | PWM 50 Hz | |
| 19, 20 | USB D-, D+ | — | USB | 19 is also the fan of PCB 1.0 and 1.1 |
| 41 | OLED SDA | i/o | I2C0 | |
| 42 | OLED SCL | out | I2C0, 400 kHz | |
| 48 | status LED: WS2812 | out | `neopixel` | |

Other GPIOs: unknown. The editor board lists **no pins** (no Pins or Engines blocks) until it is known which
GPIOs, if any, reach a connector.

## 3. What the software does with it

**Display: LVGL rendered in colour, thresholded to 1 bit.** `oled.py` keeps the LVGL display the other boards
have, so `makerblocks_draw` (text, shapes, the 16×16 grid) and `makerblocks_sprites` work unchanged. LVGL renders the
whole 128×64 frame in RGB565 into one 16 KB draw buffer; the flush callback turns the area it is given into the
OLED's page layout (8 rows per byte, `MONO_VLSB`, a 1 KB frame) with a viper function and sends only the pages and
columns that changed. A pixel is lit when any of red, green or blue is at half or more (`0x8410` in RGB565), so
pure red, green and blue all show; black and dark greys stay off. Rejected: LVGL's own 1-bit format
(`LV_COLOR_FORMAT_I1`, compiled in) thresholds on luminance at a compile-time 127, which loses pure red and blue,
and it wants areas rounded to 8 pixels and writes rows, not pages; MicroPython's `framebuf` palette blit cannot take a
65536-entry palette (the width is 16 bits). The editor dithers sprite costumes and backdrops to black and white
(Floyd-Steinberg, `display.monochrome` in the manifest) before uploading them.

**Which screen.** `oled.detect()` asks for the status byte: the SH1106's data sheet has its three lowest bits always 0,
the SSD1306's calls them reserved and they read 3 to 7 (Meshtastic's firmware tells the two apart by them). Without a
clear answer it is the SH1106. The **board settings** `dog-screen` (overrules the detection) and `dog-flip` are stored on
the board at every upload (`makerblocks_settings`, NVS) and read when the screen is set up. The SH1106 has 132 columns,
so its picture starts at column 2. Brightness maps to the contrast register.

**Legs: `dog.py`.** Leg angles are the leg's, not the servo's: 90 is straight down, more swings the foot forward. A
left-hand servo has the foot forward at 0°, the right-hand ones are mounted mirrored, so `MIRROR` flips the left ones;
`TRIM` corrects each leg by a few degrees (the **trim** block sets it at run time, ±30). A servo is powered by its
first move and holds until **relax**; nothing moves at import or at boot. Poses: stand (all 90), sit (back legs 160),
lie down (front 180, back 0), bow (front 160). A walking step is eight moves in which one diagonal pair follows the
other a quarter of the cycle behind (`GAIT`, 45° either side); turning reverses one side; the dog stands after each
walk. The servo angles of forward and backward are those of the owner's firmware (`tests/dog_legs.py` compares them).

**Tail, lights, fan, touch button.** `dog.py` drives the tail as servo 5 (`wag_tail`, `set_tail`), `lamp.py` the four
lights, `led.py` the status LED, `fan.py` the fan on the pin of the board setting `dog-fan` (none: no pin is touched
and the block stops with a message), `touch_button()` tells touches, taps, long presses and double taps.

**Microphone: `mic.py`.** I2S1, so it runs beside the speaker; 32-bit samples become 16-bit ones, 16 times amplified
and clipped, with what is slower than about 20 Hz taken out: the zero line starts far off, which would read as noise. Loudness and recording work as on the BOX, but in mono.

**Sound: NS4168 through `machine.I2S`.** Mono 16-bit at 16 kHz on I2S0 (BCLK 15, WS 16, SD 7), no MCLK. Tones,
notes, sound files (WAV and IMA ADPCM) and the volume work as on the BOX ("speaker #1"); the volume scales the
samples, since the amplifier has no volume control of its own.

**Battery**: `battery.py`, VBAT = 2 × the pin, 3.0 V empty, 4.2 V full. **Buttons**: BOOT, `get_button(1)`; the touch button, `touch_button()`.

**Blocks** (the BOX's, minus the touch screen and pins): Display (with the 16×16 image centred as a 64×64
square, text, shapes, brightness), Sprites, Animation, **Legs** (pose, walk N steps, wave a paw, set / move a leg,
leg angle, tail, relax, trim), **Lights**, Sound, Sound files, Microphone, Power (battery, sleep, restart), Board (button, name, info, free
memory, BLE connected?), Timers, Console. Native MakeCode C++ extensions are not offered for the dog yet (the
editor builds them against a header bundle that comes with a firmware release).

## 4. What CI, releases and the site do with it

- **Editor**: the board is bundled and selectable, with a "Work in progress" label and a note on its card (seven
  languages). Its manifest has no `firmware` block: the connect dialog offers no Flash button, and a dog without
  MakerBlocks firmware gets "This editor has no firmware for this board yet." instead of a Reflash button.
- **Firmware**: `make build-SPOTPEARS3AIDOG` builds it; `make test-board` runs `tests/dog_*.py`; `make check-api`
  checks its committed `api.json`. `make stage-SPOTPEARS3AIDOG` and `make release-SPOTPEARS3AIDOG` refuse it
  (`WIP_BOARDS` in `board-firmware/Makefile`; `ALLOW_WIP=1` overrides on the day it is brought up).
- **Site**: `site_firmware.py` skips a manifest without `firmware.release`, so the test site and the release
  deploy download no images for it.

Build of 2026-12-18 (MicroPython master `483a622c`, ESP-IDF 6.1.1): app image 2,709,392 bytes, 1,484,912 bytes
free in the 4 MB OTA slot; partition table as the BOX (two 4 MB OTA slots, 2 MB assets, the rest a LittleFS VFS).

## 5. Open questions

1. **Servos**: what range does a leg have before it hits the body, and how does it walk on the floor? (Held up, poses
   and gait look right; all four legs moving took the battery from 3.78 to 3.70 V, with no restart.)
2. **Power and charging**: a power switch, a charge-status line (IO1?), an NS4168 shutdown line?
3. **USB**: native, and does it survive the fan on PCB 1.0 and 1.1?
4. **Loudness** of the speaker and the microphone, and the battery reading against a multimeter.

## 6. When the dog arrives: checklist

Do these in order. Keep the dog lifted off the table (legs in the air) for anything that can move a servo.

1. **Back up the whole flash first**, before anything else touches it: the XiaoZhi firmware must be kept and can
   only be restored from this copy.
   `esptool.py --chip esp32s3 --port /dev/ttyACMx read_flash 0 ALL aidog-xiaozhi-full.bin` (and `flash_id` for
   the flash size). Store it with the other board backups, not in `/tmp`.
2. **Read the backup** (as data, never run it): it should say `zzpet-s3` and show the settings its owner chose (the
   NVS namespace `zzpet`: `display_type` 0 is the SH1106, 1 the SSD1306; `screen_flip`; `pcb_version`).
3. **Identity**: the XiaoZhi boot log on the serial port (chip, flash, PSRAM).
4. **I2C scan** from a MicroPython REPL (our image: `make -C board-firmware deploy-SPOTPEARS3AIDOG PORT=...`, only
   after the backup of step 1; it does not move a servo at boot): `SoftI2C(sda=Pin(41), scl=Pin(42)).scan()` finds 0x3C.
5. **Screen**: `import makerblocks, oled; oled.detect(makerblocks.i2c())` names it (1.3 inch: `sh1106`,
   0.96 inch: `ssd1306`); then draw a 1-pixel frame round it
   (`from makerblocks import *; init_display(); draw_rectangle_outline(0, 0, 128, 64, 0xffffff)`): all four edges show
   and text is the right way up. Shifted by 2 columns: the wrong screen, set *Screen* by hand. Upside down: *Screen direction*, and `TURNED`
   in `oled.py` if it is so on every dog with that screen.
6. **Servos, one at a time, small range, dog lifted**: `import dog; dog.set_angle(1, 90)` then 80 and 100 only;
   check it holds still at 90 (a continuous servo would keep turning: stop with `dog.relax()` at once). If the
   ESP32 resets when a servo starts, the servos brown out the supply: note it before going further. More must swing
   the foot forward on every leg; then widen slowly to find `ANGLE_MIN`/`ANGLE_MAX`, set `TRIM` so 90 is
   straight down, tune `POSES` and the gait. Watch the battery voltage while all four move.
7. **Battery**: compare `battery_voltage()` with a multimeter on the cell at two charge levels; adjust `DIVIDER`
   in `battery.py` if they differ by more than a few percent.
8. **Sound**: `play_tone(440, 500)` at volume 30 first; check the channel (mono left) and loudness.
9. **Microphone, lights, touch button, fan**: `mic_level()` in silence and while talking; `set_lamp(0x200000)`;
   `touch_button()` with and without a finger; the fan last, on the right board version.
10. **Release**: when the above is done, take `SPOTPEARS3AIDOG` out of `WIP_BOARDS`, build, `make
    stage-SPOTPEARS3AIDOG` (it writes the manifest's `firmware` block), remove `"status": "wip"` from the
    manifest, run the hardware tests (`board-firmware/hw-tests/`) and release.
