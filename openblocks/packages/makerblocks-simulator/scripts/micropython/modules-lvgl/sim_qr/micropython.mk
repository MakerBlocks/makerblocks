SIM_QR_DIR := $(USERMOD_DIR)
SRC_USERMOD_C += $(SIM_QR_DIR)/sim_qr.c
# the reader itself, as build-wasm.sh fetched it
SRC_USERMOD_LIB_C += $(addprefix $(QUIRC_DIR)/lib/,decode.c identify.c quirc.c version_db.c)
CFLAGS_USERMOD += -I$(QUIRC_DIR)/lib
