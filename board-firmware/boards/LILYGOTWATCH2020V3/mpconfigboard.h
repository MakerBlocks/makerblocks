// LilyGO T-Watch 2020 V3: the original ESP32 (ESP32-D0WDQ6) with 16 MB flash and 8 MB PSRAM (4 MB mapped), a 240x240 ST7789V screen
// with an FT6336 touch panel, an AXP202 power chip with the crown on it, a BMA423 motion sensor, a PCF8563 clock chip, a
// vibration motor, a MAX98357A speaker amplifier, a PDM microphone and an infrared LED (the last two without blocks yet).
#if defined(__has_include)
#if __has_include("makerblocks_version.h")
#include "makerblocks_version.h"
#endif
#endif
#ifndef MAKERBLOCKS_FW_VERSION
#define MAKERBLOCKS_FW_VERSION "unversioned"
#endif

#define MAKERBLOCKS_BOARD_ID "lilygo-t-watch-2020-v3"
#define MICROPY_HW_BOARD_NAME "LilyGO T-Watch 2020 V3 (version " MAKERBLOCKS_FW_VERSION ")"
// The MakerBlocks ESP ABI of the native-module runtime (board-firmware/cmodules/makerblocks_codal, its function-table.txt):
// os.uname().machine ends in "(MakerBlocks ESP ABI 1)", which tells the editor it may build MakeCode C++ for the board.
#define MAKERBLOCKS_ESP_ABI 1
#define MICROPY_HW_MCU_NAME "ESP32 (MakerBlocks ESP ABI 1)"
#define MICROPY_PORT_NATIVE_RELOC makerblocks_native_reloc
#define MICROPY_PORT_NATIVE_RELOC_FIRST_OP (125)
#define MICROPY_PORT_SOFT_RESET_HOOK makerblocks_codal_soft_reset

// The console is UART0 through the CP2104, whose DTR and RTS put the chip into download mode; it has no USB of its own.
#define MICROPY_HW_ENABLE_UART_REPL         (1)

#define MICROPY_PY_MACHINE_I2S              (1)

// Default I2C bus: the watch's own (power chip 0x35, motion sensor 0x19, clock 0x51).
#define MICROPY_HW_I2C0_SCL                 (22)
#define MICROPY_HW_I2C0_SDA                 (21)

// The LVGL binding needs the scheduler and module __init__ (lv_micropython set these in its mpconfigport.h;
// the first two are already on at the ESP32 port's feature level) and no sys.settrace.
#define MICROPY_ENABLE_SCHEDULER            (1)
#define MICROPY_MODULE_BUILTIN_INIT         (1)
#define MICROPY_PY_SYS_SETTRACE             (0)
