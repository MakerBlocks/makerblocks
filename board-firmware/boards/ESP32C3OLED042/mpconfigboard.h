// The ESP32-C3 board with a 0.42" OLED, sold as "ESP32-C3 0.42 OLED" (ABrobot and others): ESP32-C3FH4 (4 MB flash in the
// package), an SSD1306-type screen of 72x40 on I2C (SDA GPIO5, SCL GPIO6), a blue LED on GPIO8 and the BOOT button on
// GPIO9. The pins come from the board's schematic (github.com/zhuhai-esp/ESP32-C3-ABrobot-OLED); modules/makerblocks.py
// and modules/oled.py drive them.
//
// The version string is generated into makerblocks_version.h by `make version-ESP32C3OLED042` (from
// `git rev-parse --short=10 HEAD` of this repository). The editor compares the "(version X)"
// part of os.uname().machine with firmware.json to decide whether to offer a firmware update.
#if defined(__has_include)
#if __has_include("makerblocks_version.h")
#include "makerblocks_version.h"
#endif
#endif
#ifndef MAKERBLOCKS_FW_VERSION
#define MAKERBLOCKS_FW_VERSION "unversioned"
#endif

#define MAKERBLOCKS_BOARD_ID "esp32-c3-oled-042"
#define MICROPY_HW_BOARD_NAME "ESP32-C3 OLED 0.42 (version " MAKERBLOCKS_FW_VERSION ")"
// The MakerBlocks ESP ABI of the native-module runtime (board-firmware/cmodules/makerblocks_codal, its function-table.txt):
// os.uname().machine ends in "(MakerBlocks ESP ABI 1)", which tells the editor it may build MakeCode C++ for the board.
#define MAKERBLOCKS_ESP_ABI 1
#define MICROPY_HW_MCU_NAME "ESP32C3 (MakerBlocks ESP ABI 1)"
#define MICROPY_PORT_NATIVE_RELOC makerblocks_native_reloc
#define MICROPY_PORT_NATIVE_RELOC_FIRST_OP (125)
#define MICROPY_PORT_SOFT_RESET_HOOK makerblocks_codal_soft_reset
// No PSRAM: the MicroPython heap leaves this much of the system heap for native modules' code when it grows
// (patches/0009-*). The largest module of the hardware tests, sen55, takes 10 KB in one piece.
#define MICROPY_GC_SPLIT_HEAP_RESERVE       (16 * 1024)

#define MICROPY_HW_ENABLE_SDCARD            (0)
#define MICROPY_PY_MACHINE_I2S              (0)

// Bootloader entry without EN/BOOT wires: machine.bootloader() sets the RTC force-download-boot
// flag and restarts, so the ROM waits for esptool on USB-Serial-JTAG (as on the C3 MiniTV).
#define MICROPY_ESP32_USE_BOOTLOADER_RTC    (1)
#define MICROPY_BOARD_ENTER_BOOTLOADER(nargs, args) machine_bootloader_rtc()

// The LVGL binding needs the scheduler and module __init__,
// and no sys.settrace.
#define MICROPY_ENABLE_SCHEDULER            (1)
#define MICROPY_MODULE_BUILTIN_INIT         (1)
#define MICROPY_PY_SYS_SETTRACE             (0)
