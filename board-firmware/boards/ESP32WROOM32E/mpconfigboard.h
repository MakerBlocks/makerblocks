// The 38-pin development boards with an ESP32-WROOM-32E module (the original ESP32, 4 MB flash or more, no PSRAM): Espressif's
// ESP32-DevKitC V4 and the boards made like it. The BOOT button is on GPIO0; the LED differs from board to board (led.py). The USB
// socket goes to a serial chip on UART0 (GPIO1, GPIO3). Pins: Espressif's datasheet of the module and user guide of the DevKitC.
//
// The version string is generated into makerblocks_version.h by `make version-ESP32WROOM32E`. The editor compares the
// "(version X)" part of os.uname().machine with firmware.json to decide whether to offer a firmware update.
#if defined(__has_include)
#if __has_include("makerblocks_version.h")
#include "makerblocks_version.h"
#endif
#endif
#ifndef MAKERBLOCKS_FW_VERSION
#define MAKERBLOCKS_FW_VERSION "unversioned"
#endif

#define MAKERBLOCKS_BOARD_ID "esp32-wroom-32e"
#define MICROPY_HW_BOARD_NAME "ESP32-WROOM-32E board (version " MAKERBLOCKS_FW_VERSION ")"
// The MakerBlocks ESP ABI of the native-module runtime (board-firmware/cmodules/makerblocks_codal, its function-table.txt):
// os.uname().machine ends in "(MakerBlocks ESP ABI 1)", which tells the editor it may build MakeCode C++ for the board.
#define MAKERBLOCKS_ESP_ABI 1
#define MICROPY_HW_MCU_NAME "ESP32 (MakerBlocks ESP ABI 1)"
#define MICROPY_PORT_NATIVE_RELOC makerblocks_native_reloc
#define MICROPY_PORT_NATIVE_RELOC_FIRST_OP (125)
#define MICROPY_PORT_SOFT_RESET_HOOK makerblocks_codal_soft_reset

// The console is UART0 through the serial chip, whose DTR and RTS put the chip into download mode; it has no USB of its own.
#define MICROPY_HW_ENABLE_UART_REPL         (1)

// Memory the MicroPython heap leaves alone when it first grows (patches/0009), for Wi-Fi and a secure connection; later it leaves
// 16 KB for the code of a native module. `avail` is gc.c's: the largest free piece at that moment.
#define MICROPY_GC_SPLIT_HEAP_RESERVE       (avail > 64 * 1024 ? 64 * 1024 : 16 * 1024)

#define MICROPY_HW_ENABLE_SDCARD            (0)
#define MICROPY_PY_MACHINE_I2S              (1)
