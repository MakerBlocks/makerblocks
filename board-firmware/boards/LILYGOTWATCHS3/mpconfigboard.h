// LilyGO T-Watch S3: ESP32-S3R8 (8 MB octal PSRAM) with 16 MB flash, a 240x240 ST7789V screen with an FT6336 touch panel, an AXP2101
// power chip with the crown on it, a BMA423 motion sensor, a PCF8563 clock chip, a DRV2605 vibration motor, a MAX98357A speaker
// amplifier, a PDM microphone, an infrared LED and an SX1262 LoRa radio (the last three without blocks yet).
#if defined(__has_include)
#if __has_include("makerblocks_version.h")
#include "makerblocks_version.h"
#endif
#endif
#ifndef MAKERBLOCKS_FW_VERSION
#define MAKERBLOCKS_FW_VERSION "unversioned"
#endif

#define MAKERBLOCKS_BOARD_ID "lilygo-t-watch-s3"
#define MICROPY_HW_BOARD_NAME "LilyGO T-Watch S3 (version " MAKERBLOCKS_FW_VERSION ")"
// The MakerBlocks ESP ABI of the native-module runtime (board-firmware/cmodules/makerblocks_codal, its function-table.txt):
// os.uname().machine ends in "(MakerBlocks ESP ABI 1)", which tells the editor it may build MakeCode C++ for the board.
#define MAKERBLOCKS_ESP_ABI 1
#define MICROPY_HW_MCU_NAME "ESP32S3 (MakerBlocks ESP ABI 1)"
#define MICROPY_PORT_NATIVE_RELOC makerblocks_native_reloc
#define MICROPY_PORT_NATIVE_RELOC_FIRST_OP (125)
#define MICROPY_PORT_SOFT_RESET_HOOK makerblocks_codal_soft_reset

// Console on the USB-Serial-JTAG peripheral (USB VID 303A PID 1001), as on the other S3 boards. Not on UART0 too: its pins go to
// other parts of the watch (GPIO44 is the microphone's clock).
#define MICROPY_HW_ENABLE_USBDEV            (0)
#define MICROPY_HW_USB_CDC                  (0)
#define MICROPY_HW_ESP_USB_SERIAL_JTAG      (1)
#define MICROPY_HW_ENABLE_UART_REPL         (0)

#define MICROPY_PY_MACHINE_I2S              (1)

// Default I2C bus: the watch's own (power chip 0x34, motion sensor 0x19, clock 0x51, vibration 0x5A).
#define MICROPY_HW_I2C0_SCL                 (11)
#define MICROPY_HW_I2C0_SDA                 (10)

// machine.bootloader(): RTC force-download-boot flag + restart (see the C3 board for the rationale).
#define MICROPY_ESP32_USE_BOOTLOADER_RTC    (1)
#define MICROPY_BOARD_ENTER_BOOTLOADER(nargs, args) machine_bootloader_rtc()

// The LVGL binding needs the scheduler and module __init__ (lv_micropython set these in its mpconfigport.h;
// the first two are already on at the ESP32 port's feature level) and no sys.settrace.
#define MICROPY_ENABLE_SCHEDULER            (1)
#define MICROPY_MODULE_BUILTIN_INIT         (1)
#define MICROPY_PY_SYS_SETTRACE             (0)
