set(IDF_TARGET esp32s3)

set(SDKCONFIG_DEFAULTS
    boards/sdkconfig.base
    boards/sdkconfig.ble
    boards/sdkconfig.240mhz
    # PSRAM where there is one (the S3 Plus): CONFIG_SPIRAM_IGNORE_NOTFOUND, in the first of the two, lets the image
    # start on the versions without
    boards/sdkconfig.spiram_quad
    boards/sdkconfig.spiram_oct
    boards/LILYGOTDONGLES3/sdkconfig.board
)

set(MICROPY_SOURCE_BOARD ${MICROPY_BOARD_DIR}/board_init.c)

set(MICROPY_FROZEN_MANIFEST ${MICROPY_BOARD_DIR}/manifest.py)

# LVGL renders native-endian RGB565; the ST7735 wants big-endian words, gc9a01.Display.flush() swaps in C.
set(LV_CFLAGS -DLV_COLOR_DEPTH=16)

# The SPI panel driver (esp_lcd_panel_io_spi) is the LCD BOX's gc9a01, with the ST7735's own set-up commands
# (modules/lcd160.py). MICROPY_BOARD_DIR is the symlink under ports/esp32/boards: resolve it first.
get_filename_component(MAKERBLOCKS_BOARD_REAL_DIR ${MICROPY_BOARD_DIR} REALPATH)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/gc9a01/micropython.cmake)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_fonts/micropython.cmake)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_image/micropython.cmake)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_stdin/micropython.cmake)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_pdm/micropython.cmake)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_adpcm/micropython.cmake)
# MakeCode extensions' C++ as native modules: the CODAL-shaped runtime and its function table (MakerBlocks ESP ABI).
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_codal/micropython.cmake)

# The LVGL binding is a user C module (lv_micropython added it in its esp32_common.cmake). It is cloned into the
# MicroPython tree's user_modules/ by `make pin`; CMAKE_SOURCE_DIR is ports/esp32 there.
list(APPEND USER_C_MODULES ${CMAKE_SOURCE_DIR}/../../user_modules/lv_binding_micropython/micropython.cmake)
