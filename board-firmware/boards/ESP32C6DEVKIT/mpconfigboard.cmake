set(IDF_TARGET esp32c6)

# As boards/mpconfigboard_esp32c6_common.cmake, without boards/sdkconfig.riscv (-Os): the 3 MB app slots have room for -O2,
# with which Python runs faster (mpconfigboard.cmake of SPOTPEARC3 has the measurements).
set(SDKCONFIG_DEFAULTS
    boards/sdkconfig.base
    boards/sdkconfig.c6
    boards/sdkconfig.ble
    boards/ESP32C6DEVKIT/sdkconfig.board
)

set(MICROPY_SOURCE_BOARD ${MICROPY_BOARD_DIR}/board_init.c)
set(MICROPY_FROZEN_MANIFEST ${MICROPY_BOARD_DIR}/manifest.py)

# No LVGL: the board has no screen.
# MICROPY_BOARD_DIR is the symlink under ports/esp32/boards, so resolve it before walking up.
get_filename_component(MAKERBLOCKS_BOARD_REAL_DIR ${MICROPY_BOARD_DIR} REALPATH)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_stdin/micropython.cmake)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_pdm/micropython.cmake)
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_adpcm/micropython.cmake)
# MakeCode extensions' C++ as native modules: the CODAL-shaped runtime and its function table (MakerBlocks ESP ABI).
list(APPEND USER_C_MODULES ${MAKERBLOCKS_BOARD_REAL_DIR}/../../cmodules/makerblocks_codal/micropython.cmake)
