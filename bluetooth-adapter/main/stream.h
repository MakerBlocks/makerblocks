// Sound that comes in at another board's speed and goes out at 44100 Hz. No ESP-IDF in here: test/ runs it on a PC.
// SPDX-License-Identifier: MIT
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#define STREAM_OUT 44100

typedef struct {
    int rate;     // what comes in, 0: nothing
    int peak;     // the loudest sample since the last look
    int hz;       // its tone, from how often it crosses zero (left channel)
    uint32_t gaps; // how often it ran dry while playing
    uint32_t level; // frames waiting
} stream_info_t;

// One task puts, another gets. Frames: 16 bits left, 16 bits right.
void stream_put(const int16_t *frames, size_t count, int64_t now_us); // now_us: when the last of them had come
void stream_stop(void);                                               // the other board's clock stands still
bool stream_get(int16_t *out, size_t count);                          // false: nothing to play, out is untouched
void stream_look(stream_info_t *info);
