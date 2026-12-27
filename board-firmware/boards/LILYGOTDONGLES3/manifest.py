# Frozen content for the LilyGO T-Dongle S3 (all versions) (docs/reference/manifest.rst).

# Boot script: mounts vfs + assets + /sd, starts programming without the cable.
module("_boot.py", opt=3)

# LVGL binding helpers (lv_utils.event_loop, fs_driver)
include("$(MPY_DIR)/user_modules/lv_binding_micropython/ports/esp32")

# Board API and drivers: makerblocks.py (block API), lcd160.py (ST7735 + LVGL display + backlight), button.py,
# led.py (APA102), sd_slot.py, makerblocks_board.py, flashbdev.py, inisetup.py, plus the modules shared with the
# other boards through modules-common.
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
