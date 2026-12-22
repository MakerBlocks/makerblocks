# The Wireless updates firmware (`make build-MAKERGOC3SUPERMINI-WIRELESS`): two app slots in the 4 MB flash, so that new
# firmware goes over Wi-Fi. For both to fit it has no LVGL (the board has no screen) and is built for size.
list(APPEND SDKCONFIG_DEFAULTS
    boards/sdkconfig.riscv
    boards/MAKERGOC3SUPERMINI/sdkconfig.wireless
)
list(APPEND MICROPY_DEF_BOARD MAKERBLOCKS_FW_WIRELESS=1)
set(MICROPY_FROZEN_MANIFEST ${MICROPY_BOARD_DIR}/manifest_WIRELESS.py)
