# Frozen content for the LilyGO T-Watch 2020 V3 (docs/reference/manifest.rst).

# Boot script: sets up the power chip, mounts vfs + assets, sets the time, starts programming without the cable.
module("_boot.py", opt=3)

# LVGL binding helpers (lv_utils.event_loop, fs_driver)
include("$(MPY_DIR)/user_modules/lv_binding_micropython/ports/esp32")

# Board API and drivers: makerblocks.py (block API), twatch_lcd.py (ST7789 + LVGL display + backlight), button.py, battery.py,
# power.py (AXP202), haptic.py, makerblocks_board.py, flashbdev.py, inisetup.py, plus the modules shared with the other boards
# through modules-common (ft6336.py, the touch panel, and makerblocks_i2s.py, the speaker, among them).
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
