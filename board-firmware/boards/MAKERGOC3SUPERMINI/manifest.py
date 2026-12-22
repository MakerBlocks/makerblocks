# The Standard firmware (mpconfigboard.cmake): with the LVGL binding, one app partition.
include("manifest_common.py")
include("$(MPY_DIR)/user_modules/lv_binding_micropython/ports/esp32")
freeze("./types/standard")
