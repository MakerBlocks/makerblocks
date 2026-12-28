# Frozen content of the ESP32-S3-DevKitC-1 and Freenove ESP32-S3 WROOM Lite firmware (docs/reference/manifest.rst).

# Initial boot script: mounts the filesystem, starts programming without the cable
module("_boot.py", opt=3)

# The board's modules (no display driver: it has no screen) and those shared with the other boards
freeze("./modules")

include("$(MPY_DIR)/extmod/asyncio")

# Useful networking-related packages.
require("bundle-networking")

# Require some micropython-lib modules.
require("aioespnow")
require("dht")
require("ds18x20")
require("neopixel")
require("onewire")
require("umqtt.robust")
require("umqtt.simple")
require("upysh")
