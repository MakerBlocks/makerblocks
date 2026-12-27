// Waveshare ESP32-P4-WIFI6-DEV-KIT with ESP32-P4 silicon v3.x (ESP32-P4NRW32X: 32 MB PSRAM in the package; 16 MB
// flash). Pins: Waveshare's esp32_p4_platform board support package, the board's schematic and its pinout picture.
// Wi-Fi and Bluetooth: the on-board ESP32-C6 (cmodules/makerblocks_c6), with the firmware the board comes with.
//
// The version string is generated into makerblocks_version.h by `make version-WAVESHAREP4WIFI6` (from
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

#define MAKERBLOCKS_BOARD_ID "waveshare-esp32-p4-wifi6-dev-kit"
#define MICROPY_HW_BOARD_NAME "Waveshare ESP32-P4-WIFI6-DEV-KIT (version " MAKERBLOCKS_FW_VERSION ")"
// The MakerBlocks ESP ABI of the native-module runtime: os.uname().machine ends in "(MakerBlocks ESP ABI 1001)", which
// tells the editor it may build MakeCode C++ for the board. 1001 is function table 1 with hardware float calls
// (cmodules/makerblocks_codal/makerblocks_abi.h).
#define MICROPY_HW_MCU_NAME "ESP32P4 (MakerBlocks ESP ABI 1001)"
#define MAKERBLOCKS_ESP_ABI 1001
#define MICROPY_PORT_NATIVE_RELOC makerblocks_native_reloc
#define MICROPY_PORT_NATIVE_RELOC_FIRST_OP (125)
// Closes the camera, then makerblocks_codal_soft_reset().
#define MICROPY_PORT_SOFT_RESET_HOOK makerblocks_camera_soft_reset

// On the ESP32-C6 through esp_hosted, which has no ESP-NOW.
#define MICROPY_PY_NETWORK_WLAN             (1)
#define MICROPY_PY_BLUETOOTH                (1)
#define MICROPY_PY_ESPNOW                   (0)
// Connects the C6 first and raises OSError when it does not answer.
#define MICROPY_PORT_BLUETOOTH_START_HOOK makerblocks_c6_before_bluetooth

// The console is UART0 (GPIO37/38), wired to the "USB TO UART" Type-C socket.
#define MICROPY_HW_ENABLE_UART_REPL         (1)
#define USB_SERIAL_JTAG_PACKET_SZ_BYTES     (64)

// The microSD slot: SDMMC slot 0, 4 bits wide, powered by the chip's LDO channel 4.
#define MICROPY_PY_MACHINE_SDCARD           (1)
#define MICROPY_HW_SDMMC_LDO_CHAN_ID        (4)
#define MICROPY_HW_SDMMC_DEFAULT_SLOT       (0)
#define MICROPY_HW_SDMMC_DEFAULT_WIDTH      (4)

#define MICROPY_PY_MACHINE_I2S              (1)

// The LVGL binding needs the scheduler and module __init__, and no sys.settrace.
#define MICROPY_ENABLE_SCHEDULER            (1)
#define MICROPY_MODULE_BUILTIN_INIT         (1)
#define MICROPY_PY_SYS_SETTRACE             (0)
