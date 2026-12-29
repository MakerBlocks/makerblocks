include("$(PORT_DIR)/variants/manifest.py")
# The binding's helpers the boards freeze too: the event loop, and files for LVGL
module("lv_utils.py", base_path="$(LV_BINDING_DIR)/lib")
module("fs_driver.py", base_path="$(LV_BINDING_DIR)/lib")
