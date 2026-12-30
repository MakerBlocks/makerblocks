set(IDF_TARGET esp32s3)

set(SDKCONFIG_DEFAULTS
    boards/sdkconfig.base
    boards/sdkconfig.ble
    boards/sdkconfig.240mhz
    # Quad PSRAM; CONFIG_SPIRAM_IGNORE_NOTFOUND, in the same file, lets the image start on a module without
    boards/sdkconfig.spiram_quad
    # the flash, the partitions and the rest are the other image's
    boards/ESP32S3DEVKIT/sdkconfig.board
)

set(MICROPY_SOURCE_BOARD ${MICROPY_BOARD_DIR}/board_init.c)
set(CMAKE_PROJECT_INCLUDE ${MICROPY_BOARD_DIR}/../ESP32S3DEVKIT/bootloader.cmake) # our part of the bootloader
set(MICROPY_FROZEN_MANIFEST ${MICROPY_BOARD_DIR}/manifest.py)

# No LVGL: the board has no screen.
# MICROPY_BOARD_DIR is the symlink under ports/esp32/boards, so resolve it before walking up.
get_filename_component(MAKERBLOCKS_BOARD_REAL_DIR ${MICROPY_BOARD_DIR} REALPATH)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_stdin/micropython.cmake)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_pdm/micropython.cmake)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_adpcm/micropython.cmake)
# MakeCode extensions' C++ as native modules: the CODAL-shaped runtime and its function table (MakerBlocks ESP ABI).
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_codal/micropython.cmake)
