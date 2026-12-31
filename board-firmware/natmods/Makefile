# One native module: make -C natmods MODULE=dsp ARCH=xtensawin BUILD=<folder> MPY_DIR=<MicroPython>. build.sh makes them all.
MOD = makerblocks_$(MODULE)
SRC = $(MODULE)/$(MODULE).c
CFLAGS_EXTRA = -O2 $(FLAGS)
LINK_RUNTIME = 1
include $(MPY_DIR)/py/dynruntime.mk
