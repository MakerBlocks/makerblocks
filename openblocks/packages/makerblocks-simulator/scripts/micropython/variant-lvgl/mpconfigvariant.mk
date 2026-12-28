include $(VARIANT_DIR)/../variant/mpconfigvariant.mk
# LVGL calls Python (a screen's flush, an animation) from deep inside its own functions, and Python may wait there.
JSFLAGS += -s STACK_SIZE=262144 -s ASYNCIFY_STACK_SIZE=262144
# As the boards with a screen (their mpconfigboard.cmake)
LV_CFLAGS = -DLV_COLOR_DEPTH=16
FROZEN_MANIFEST = $(VARIANT_DIR)/manifest.py
