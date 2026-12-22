# makerblocks_image for the host interpreter (`make unix`), which the tests run on.
SRC_USERMOD_C += $(USERMOD_DIR)/makerblocks_image.c
CFLAGS_USERMOD += -I$(USERMOD_DIR)
