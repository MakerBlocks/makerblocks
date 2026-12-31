// What the headset plays. SPDX-License-Identifier: MIT
#include <math.h>
#include <stdio.h>
#include <string.h>
#include "adapter.h"
#include "stream.h"

#define RATE 44100
#define LEVEL 10000 // of 32767, at volume 100
#define FADE (RATE / 100)

typedef struct { uint16_t hz, ms; } note_t;
static const note_t MELODY[] = {{523, 180}, {659, 180}, {784, 180}, {1047, 360}, {0, 120}, {784, 180}, {1047, 500}};

// Beethoven's "Ode to Joy", its first two lines
#define E4 330
#define F4 349
#define G4 392
#define D4 294
#define C4 262
static const note_t TUNE[] = {{E4, 400}, {E4, 400}, {F4, 400}, {G4, 400}, {G4, 400}, {F4, 400}, {E4, 400}, {D4, 400},
    {C4, 400}, {C4, 400}, {D4, 400}, {E4, 400}, {E4, 600}, {D4, 200}, {D4, 800},
    {E4, 400}, {E4, 400}, {F4, 400}, {G4, 400}, {G4, 400}, {F4, 400}, {E4, 400}, {D4, 400},
    {C4, 400}, {C4, 400}, {D4, 400}, {E4, 400}, {D4, 600}, {C4, 200}, {C4, 1000}};

static note_t one[1];
static const note_t *notes;    // what plays now, NULL: silence
static volatile const note_t *wanted; // what play() asked for
static volatile int wanted_count, change;
static int count, at, done_change;
static uint32_t left, length;
static float phase;
static volatile int gain = 256; // of 256
static volatile uint32_t asked;  // frames the Bluetooth side took

uint32_t sound_asked(void) { return asked; }

void sound_gain(int percent) { gain = percent * percent * 256 / 10000; }

void sound_connected(bool yes) { if (!yes) { sound_play("off"); } }

bool sound_play(const char *what) {
    int hz = 440, ms = 500;
    if (!strcmp(what, "off")) {
        wanted = NULL;
    } else if (!*what || !strcmp(what, "melody")) {
        wanted_count = sizeof(MELODY) / sizeof(MELODY[0]);
        wanted = MELODY;
    } else if (!strcmp(what, "tune")) {
        wanted_count = sizeof(TUNE) / sizeof(TUNE[0]);
        wanted = TUNE;
    } else if (!strncmp(what, "tone", 4) && (what[4] == 0 || what[4] == ' ')) {
        sscanf(what + 4, "%d %d", &hz, &ms);
        if (hz < 20 || hz > 16000 || ms < 1 || ms > 60000) {
            return false;
        }
        one[0] = (note_t) {hz, ms};
        wanted_count = 1;
        wanted = one;
    } else {
        return false;
    }
    change++;
    return true;
}

static void begin(int i) {
    at = i;
    if (i >= count) {
        notes = NULL;
        return;
    }
    left = length = (uint32_t)notes[i].ms * RATE / 1000;
}

void sound_fill(int16_t *out, size_t frames) {
    asked += frames;
    if (done_change != change) {
        done_change = change;
        notes = (const note_t *)wanted;
        count = wanted_count;
        if (notes) {
            begin(0);
        }
    }
    if (!notes && stream_get(out, frames)) { // the other board's sound; a test sound goes before it
        for (size_t i = 0; i < 2 * frames; i++) {
            out[i] = out[i] * gain >> 8;
        }
        return;
    }
    for (size_t i = 0; i < frames; i++) {
        int32_t v = 0;
        if (notes) {
            if (notes[at].hz) {
                // each note fades in and out, so that it does not click
                uint32_t in = length - left, edge = in < left ? in : left;
                float level = edge < FADE ? (float)edge / FADE : 1;
                v = (sinf(phase) + 0.3f * sinf(2 * phase)) * level * LEVEL;
                phase += 6.2831853f * notes[at].hz / RATE;
                if (phase > 6.2831853f) {
                    phase -= 6.2831853f;
                }
            }
            if (--left == 0) {
                begin(at + 1);
            }
        }
        v = v * gain >> 8;
        out[2 * i] = out[2 * i + 1] = v;
    }
}
