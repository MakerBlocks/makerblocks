# The native modules of the editor's packs (board-firmware/natmods), built in: a .mpy with machine code does not load here.
SRC_USERMOD_C += $(USERMOD_DIR)/sim_dsp.c $(USERMOD_DIR)/sim_mp3.c
CFLAGS_USERMOD += -I$(NATMODS_DIR)
