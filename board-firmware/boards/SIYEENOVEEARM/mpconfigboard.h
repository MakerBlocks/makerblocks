// siyeenove eArm (E1R0000), a robot arm: ESP32-C3-MINI-1 (4 MB flash in the module), four servos, two joysticks, a buzzer, and a
// CH340 serial chip on the USB socket; no display. modules/makerblocks.py and modules/arm.py drive them.
//
// The version string is generated into makerblocks_version.h by `make version-SIYEENOVEEARM`. The editor compares the
// "(version X)" part of os.uname().machine with firmware.json to decide whether to offer a firmware update.
#if defined(__has_include)
#if __has_include("makerblocks_version.h")
#include "makerblocks_version.h"
#endif
#endif
#ifndef MAKERBLOCKS_FW_VERSION
#define MAKERBLOCKS_FW_VERSION "unversioned"
#endif

#define MAKERBLOCKS_BOARD_ID "siyeenove-earm"
#define MICROPY_HW_BOARD_NAME "siyeenove eArm (version " MAKERBLOCKS_FW_VERSION ")"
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

// The console is UART0 through the CH340. Not the chip's own USB: its two pins (IO18, IO19) are on the servo header.
#define MICROPY_HW_ESP_USB_SERIAL_JTAG      (0)
#define MICROPY_HW_ENABLE_UART_REPL         (1)

// Bootloader entry without EN/BOOT wires: machine.bootloader() sets the RTC force-download-boot flag and restarts, so the ROM waits
// for esptool on UART0 (the CH340's DTR and RTS do it as well).
#define MICROPY_ESP32_USE_BOOTLOADER_RTC    (1)
#define MICROPY_BOARD_ENTER_BOOTLOADER(nargs, args) machine_bootloader_rtc()

// The LVGL binding (built in as on the C3 MiniTV, see mpconfigboard.cmake) needs the scheduler and module __init__,
// and no sys.settrace.
#define MICROPY_ENABLE_SCHEDULER            (1)
#define MICROPY_MODULE_BUILTIN_INIT         (1)
#define MICROPY_PY_SYS_SETTRACE             (0)
