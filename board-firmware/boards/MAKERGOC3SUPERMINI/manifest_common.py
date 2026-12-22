# Read More here: docs/reference/manifest.rst

# Initial boot script: mounts the filesystem
module("_boot.py", opt=3)

# Include other manifests
#include("$(PORT_DIR)/boards/manifest.py")

# What every firmware type of the board freezes (manifest.py, manifest_WIRELESS.py).

# Modules for the MakerGO ESP32-C3 SuperMini (no display driver: the board has no screen)
freeze("./modules")

# Coming from originally #include("$(PORT_DIR)/boards/manifest.py")
# however due to it containing _boot.py we had to copy the relevant parts into
# modules folder and freeze it here.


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

