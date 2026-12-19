// MakerBlocks ESP32 firmware: CODAL's mbed.h polyfill (codal-microbit-v2 inc/compat, MIT, Lancaster University).
#ifndef MAKERBLOCKS_MBED_H
#define MAKERBLOCKS_MBED_H
#include <stdint.h>
#include <cstdio>
#include <vector>
#include <map>
#include "mbed_compat.h"
using std::vector;
using std::map;
#define Timer MbedTimer
#endif
