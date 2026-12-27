// LilyGO T-Dongle S3: a USB stick with an ESP32-S3 (16 MB flash), a 160x80 ST7735 screen, an APA102 LED, a micro-SD
// slot in the USB plug and the BOOT button. One image for three versions: with the screen, without it, and the T-Dongle
// S3 Plus, which has 8 MB octal PSRAM besides (sdkconfig: the PSRAM is used where it is found). The first two are the
// same to the chip, which cannot see whether a screen is there (no line comes back from it).
#if defined(__has_include)
#if __has_include("makerblocks_version.h")
#include "makerblocks_version.h"
#endif
#endif
#ifndef MAKERBLOCKS_FW_VERSION
#define MAKERBLOCKS_FW_VERSION "unversioned"
#endif

#define MAKERBLOCKS_BOARD_ID "lilygo-t-dongle-s3"
#define MICROPY_HW_BOARD_NAME "LilyGO T-Dongle S3 (version " MAKERBLOCKS_FW_VERSION ")"
// The MakerBlocks ESP ABI of the native-module runtime (board-firmware/cmodules/makerblocks_codal, its function-table.txt):
// os.uname().machine ends in "(MakerBlocks ESP ABI 1)", which tells the editor it may build MakeCode C++ for the board.
#define MAKERBLOCKS_ESP_ABI 1
#define MICROPY_HW_MCU_NAME "ESP32S3 (MakerBlocks ESP ABI 1)"
#define MICROPY_PORT_NATIVE_RELOC makerblocks_native_reloc
#define MICROPY_PORT_NATIVE_RELOC_FIRST_OP (125)
#define MICROPY_PORT_SOFT_RESET_HOOK makerblocks_codal_soft_reset

// Console on the USB-Serial-JTAG peripheral (USB VID 303A PID 1001), as on the other S3 boards, and not on UART0 too: its
// pins are the QWIIC socket's (43, 44), and what a sensor there sends would be typed into the REPL.
#define MICROPY_HW_ENABLE_USBDEV            (0)
#define MICROPY_HW_USB_CDC                  (0)
#define MICROPY_HW_ESP_USB_SERIAL_JTAG      (1)
#define MICROPY_HW_ENABLE_UART_REPL         (0)

// board_init.c: the flash back at full speed when there is no PSRAM.
void makerblocks_board_startup(void);
#define MICROPY_BOARD_STARTUP               makerblocks_board_startup

// Memory the MicroPython heap leaves alone when it first grows (patches/0009): Wi-Fi takes 72 KB when a program switches it
// on, and a secure connection 24 KB more (measured 2026-12-27, with Bluetooth on and no PSRAM: a program with a screen took
// all but 4 KB before, and Wi-Fi could not start). When it grows into those 64 KB it leaves 16 KB, as on the C3 boards, for the
// code of a native module. `avail` is gc.c's: the largest free piece at that moment.
#define MICROPY_GC_SPLIT_HEAP_RESERVE       (avail > 64 * 1024 ? 64 * 1024 : 16 * 1024)

// micro-SD on SDMMC slot 1 (4 bits: CLK 12, CMD 16, D0 14, D1 17, D2 21, D3 18), mounted at /sd by _boot.py.
#define MICROPY_HW_ENABLE_SDCARD            (1)
#define MICROPY_PY_MACHINE_I2S              (1)

// Default I2C bus: the QWIIC socket, wired as LilyGO's own I2C example uses it (SDA 43, SCL 44).
#define MICROPY_HW_I2C0_SCL                 (44)
#define MICROPY_HW_I2C0_SDA                 (43)

// machine.bootloader(): RTC force-download-boot flag + restart (see the C3 board for the rationale).
#define MICROPY_ESP32_USE_BOOTLOADER_RTC    (1)
#define MICROPY_BOARD_ENTER_BOOTLOADER(nargs, args) machine_bootloader_rtc()

// The LVGL binding needs the scheduler and module __init__ (lv_micropython set these in its mpconfigport.h;
// the first two are already on at the ESP32 port's feature level) and no sys.settrace.
#define MICROPY_ENABLE_SCHEDULER            (1)
#define MICROPY_MODULE_BUILTIN_INIT         (1)
#define MICROPY_PY_SYS_SETTRACE             (0)
