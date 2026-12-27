// The ESP32-S3 development boards whose module has 2 MB of quad PSRAM (N8R2, N16R2): the ESP32-S3-DevKitC-1-N8R2 and the many
// boards made like it. Everything is as on ESP32S3DEVKIT, except the kind of PSRAM, which ESP-IDF fixes when the image is
// built (mpconfigboard.cmake), and GPIO35, 36 and 37: octal PSRAM needs them, quad PSRAM leaves them free.
//
// Run on a board with an N8R2 module and a CH343 serial chip.
#if defined(__has_include)
#if __has_include("makerblocks_version.h")
#include "makerblocks_version.h"
#endif
#endif
#ifndef MAKERBLOCKS_FW_VERSION
#define MAKERBLOCKS_FW_VERSION "unversioned"
#endif

#define MAKERBLOCKS_BOARD_ID "esp32-s3-n8r2"
#define MICROPY_HW_BOARD_NAME "ESP32-S3 N8R2 board (version " MAKERBLOCKS_FW_VERSION ")"

#include "../ESP32S3DEVKIT/mpconfigboard.h"
