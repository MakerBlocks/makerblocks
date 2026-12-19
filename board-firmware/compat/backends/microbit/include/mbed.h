// MakerBlocks compatibility layer (makerblocks_compat.h), the micro:bit: CODAL's mbed.h (codal-microbit-v2 inc/compat), then
// the shared layer, so a file that includes mbed.h alone (Adafruit's GFX library) has mbed's Stream as with the DAL.
// SPDX-License-Identifier: MIT
#include_next "mbed.h"
#include "makerblocks_compat.h"
