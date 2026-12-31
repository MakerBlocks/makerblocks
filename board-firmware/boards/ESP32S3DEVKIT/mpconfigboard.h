// Espressif's ESP32-S3-DevKitC-1, Freenove's ESP32-S3 WROOM Lite (FNK0099) and VCC-GND's YD-ESP32-S3: one image for all. Each
// has an ESP32-S3-WROOM-1 module, the BOOT button on GPIO0, a WS2812 LED (GPIO48; GPIO38 on the DevKitC-1 v1.1: a board
// setting, led.py) and two USB sockets, the chip's own USB (GPIO19, GPIO20) and a serial chip on UART0 (GPIO43, GPIO44;
// CP2102N on the DevKitC-1, CH343 on the others). The module has 8 MB flash (N8, N8R8) or 16 MB (N16R8), of which the image
// uses 8, and mostly 8 MB octal PSRAM, which is used where it is found. (A module with 2 MB quad PSRAM, N8R2, runs this image
// too, without its PSRAM; boards/ESP32S3DEVKITR2 is the image that uses it.) Pins: Espressif's and VCC-GND's schematics and
// Freenove's pinout.
//
// Seeed Studio's XIAO ESP32S3 (8 MB flash, 8 MB octal PSRAM; one USB socket, the chip's own) runs it as well: its GPIO43 and GPIO44
// are ordinary pins, which a program for it takes back from the console (makerblocks.use_board()).
//
// Not for the DevKitC-1 with the ESP32-S3-WROOM-2 module (N32R16V): its flash is octal and needs an image of its own.
//
// The version string is generated into makerblocks_version.h by `make version-ESP32S3DEVKIT` (from
// `git rev-parse --short=10 HEAD` of this repository). The editor compares the "(version X)"
// part of os.uname().machine with firmware.json to decide whether to offer a firmware update.
#ifndef MAKERBLOCKS_FW_VERSION
#if defined(__has_include)
#if __has_include("makerblocks_version.h")
#include "makerblocks_version.h"
#endif
#endif
#endif
#ifndef MAKERBLOCKS_FW_VERSION
#define MAKERBLOCKS_FW_VERSION "unversioned"
#endif

// The image for the modules with 2 MB of quad PSRAM (boards/ESP32S3DEVKITR2) includes this file after its own id and name.
#ifndef MAKERBLOCKS_BOARD_ID
#define MAKERBLOCKS_BOARD_ID "esp32-s3-devkitc-1"
#endif
#ifndef MICROPY_HW_BOARD_NAME
#define MICROPY_HW_BOARD_NAME "ESP32-S3-DevKitC-1 / Freenove ESP32-S3 WROOM Lite (version " MAKERBLOCKS_FW_VERSION ")"
#endif
// The MakerBlocks ESP ABI of the native-module runtime (board-firmware/cmodules/makerblocks_codal, its function-table.txt):
// os.uname().machine ends in "(MakerBlocks ESP ABI 1)", which tells the editor it may build MakeCode C++ for the board.
#define MAKERBLOCKS_ESP_ABI 1
#define MICROPY_HW_MCU_NAME "ESP32S3 (MakerBlocks ESP ABI 1)"
#define MICROPY_PORT_NATIVE_RELOC makerblocks_native_reloc
#define MICROPY_PORT_NATIVE_RELOC_FIRST_OP (125)
#define MICROPY_PORT_SOFT_RESET_HOOK makerblocks_codal_soft_reset

// Both USB sockets are the console: the chip's own USB (USB-Serial-JTAG) and UART0 through the serial chip.
#define MICROPY_HW_ENABLE_USBDEV            (0)
#define MICROPY_HW_USB_CDC                  (0)
#define MICROPY_HW_ESP_USB_SERIAL_JTAG      (1)
#define MICROPY_HW_ENABLE_UART_REPL         (1)

// board_init.c: the flash back at full speed when there is no PSRAM.
void makerblocks_board_startup(void);
#define MICROPY_BOARD_STARTUP               makerblocks_board_startup

// Memory the MicroPython heap leaves alone when it first grows (patches/0009), for Wi-Fi and a secure connection on a module
// without PSRAM; later it leaves 16 KB for the code of a native module. `avail` is gc.c's: the largest free piece at that
// moment.
#define MICROPY_GC_SPLIT_HEAP_RESERVE       (avail > 64 * 1024 ? 64 * 1024 : 16 * 1024)

#define MICROPY_HW_ENABLE_SDCARD            (0)
#define MICROPY_PY_MACHINE_I2S              (1)

// machine.bootloader(): RTC force-download-boot flag + restart (see the C3 board for the rationale).
#define MICROPY_ESP32_USE_BOOTLOADER_RTC    (1)
#define MICROPY_BOARD_ENTER_BOOTLOADER(nargs, args) machine_bootloader_rtc()
