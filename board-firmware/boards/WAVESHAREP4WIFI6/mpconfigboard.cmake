include(boards/mpconfigboard_esp32p4_common.cmake)

# Wi-Fi and Bluetooth are on the board's ESP32-C6, reached over SDIO with Espressif's esp_hosted: MicroPython's settings
# for that, then the board's own.
list(APPEND SDKCONFIG_DEFAULTS
    boards/sdkconfig.p4_wifi_common
    boards/sdkconfig.p4_wifi_c6
    boards/WAVESHAREP4WIFI6/sdkconfig.board
)

set(MICROPY_FROZEN_MANIFEST ${MICROPY_BOARD_DIR}/manifest.py)

# The DSI panels take native-endian RGB565.
set(LV_CFLAGS -DLV_COLOR_DEPTH=16)

# MICROPY_BOARD_DIR is the symlink under ports/esp32/boards, so resolve it before walking up.
get_filename_component(MAKERBLOCKS_BOARD_REAL_DIR ${MICROPY_BOARD_DIR} REALPATH)
# The picture type, and the CSI camera connector (an ESP-IDF component, with its libraries from Espressif's registry).
list(APPEND EXTRA_COMPONENT_DIRS ${MAKERBLOCKS_BOARD_REAL_DIR}/../../components/makerblocks_camera)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_image/micropython.cmake)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_camera/micropython.cmake)
# Faces, hands and QR codes in a picture.
list(APPEND EXTRA_COMPONENT_DIRS ${MAKERBLOCKS_BOARD_REAL_DIR}/../../components/makerblocks_vision)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_vision/micropython.cmake)
# The DSI display connector.
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_dsi/micropython.cmake)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_fonts/micropython.cmake)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_stdin/micropython.cmake)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_pdm/micropython.cmake)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_adpcm/micropython.cmake)
# MakeCode extensions' C++ as native modules: the CODAL-shaped runtime and its function table.
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_codal/micropython.cmake)
# The Wi-Fi and Bluetooth chip.
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_c6/micropython.cmake)

# The LVGL binding, cloned into the MicroPython tree's user_modules/ by `make pin`.
list(APPEND USER_C_MODULES ${CMAKE_SOURCE_DIR}/../../user_modules/lv_binding_micropython/micropython.cmake)
