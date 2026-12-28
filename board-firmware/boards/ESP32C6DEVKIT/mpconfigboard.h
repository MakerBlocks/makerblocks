// Espressif's ESP32-C6-DevKitC-1 and MuseLab's nanoESP32-C6: one image for both. Each has an ESP32-C6-WROOM-1 module with
// 8 MB flash, a WS2812 LED on GPIO8, the BOOT button on GPIO9 and two USB-C sockets, the chip's own USB (GPIO12, GPIO13) and
// a serial chip on UART0 (GPIO16, GPIO17; CP2102N on the DevKitC-1, CH343P on the nano). They differ in the order of the
// header pins, which the firmware does not see. Pins: both boards' schematics.
//
// The version string is generated into makerblocks_version.h by `make version-ESP32C6DEVKIT` (from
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

#define MAKERBLOCKS_BOARD_ID "esp32-c6-devkitc-1"
#define MICROPY_HW_BOARD_NAME "ESP32-C6-DevKitC-1 / nanoESP32-C6 (version " MAKERBLOCKS_FW_VERSION ")"
// The MakerBlocks ESP ABI of the native-module runtime (board-firmware/cmodules/makerblocks_codal, its function-table.txt):
// os.uname().machine ends in "(MakerBlocks ESP ABI 1)", which tells the editor it may build MakeCode C++ for the board.
#define MAKERBLOCKS_ESP_ABI 1
#define MICROPY_HW_MCU_NAME "ESP32C6 (MakerBlocks ESP ABI 1)"
#define MICROPY_PORT_NATIVE_RELOC makerblocks_native_reloc
#define MICROPY_PORT_NATIVE_RELOC_FIRST_OP (125)
#define MICROPY_PORT_SOFT_RESET_HOOK makerblocks_codal_soft_reset

// Both USB-C sockets are the console: the chip's own USB (USB-Serial-JTAG) and UART0 through the serial chip.
#define MICROPY_HW_ENABLE_UART_REPL         (1)

// No PSRAM. Memory the MicroPython heap leaves alone when it first grows (patches/0009), for Wi-Fi and a secure connection;
// later it leaves 16 KB for the code of a native module. `avail` is gc.c's: the largest free piece at that moment.
#define MICROPY_GC_SPLIT_HEAP_RESERVE       (avail > 64 * 1024 ? 64 * 1024 : 16 * 1024)

#define MICROPY_HW_ENABLE_SDCARD            (0)
#define MICROPY_PY_MACHINE_I2S              (1)

// machine.bootloader(): board_init.c (MicroPython's own machine_bootloader_rtc() does not know this chip).
void makerblocks_board_bootloader(void) __attribute__((noreturn));
#define MICROPY_ESP32_USE_BOOTLOADER_RTC    (0)
#define MICROPY_BOARD_ENTER_BOOTLOADER(nargs, args) makerblocks_board_bootloader()
