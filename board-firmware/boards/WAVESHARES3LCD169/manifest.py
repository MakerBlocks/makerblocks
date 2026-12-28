# Frozen content for the Waveshare ESP32-S3-Touch-LCD-1.69 (docs/reference/manifest.rst).

# Boot script: holds the power on, mounts vfs + assets, sets the time, starts programming without the cable.
module("_boot.py", opt=3)

# LVGL binding helpers (lv_utils.event_loop, fs_driver)
include("$(MPY_DIR)/user_modules/lv_binding_micropython/ports/esp32")

# Board API and drivers: makerblocks.py (block API), lcd169.py (ST7789 + LVGL display + backlight), cst820.py (touch), button.py,
# battery.py, power.py, makerblocks_board.py, flashbdev.py, inisetup.py, plus the modules shared with the other boards through
# modules-common.
freeze("./modules")

# espnow.py wrapper around the _espnow C module; makerblocks.radio_* needs it.
module("espnow.py", base_path="$(PORT_DIR)/modules")

include("$(MPY_DIR)/extmod/asyncio")

# Networking and the usual micropython-lib helpers (same set as the other images).
require("bundle-networking")
require("aioespnow")
require("dht")
require("ds18x20")
require("neopixel")
require("onewire")
require("umqtt.robust")
require("umqtt.simple")
require("upysh")
