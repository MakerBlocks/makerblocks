// See stream.h. SPDX-License-Identifier: MIT
#include "stream.h"
#include <stdatomic.h>
#include <stdlib.h>

#define SIZE 8192 // frames, a power of two: 170 ms at 48000 Hz
#define AHEAD_MS 60 // kept waiting: Bluetooth takes its sound in bursts
#define WINDOW_US 100000 // the speed is measured over this long, then over ten times it

static int16_t ring[SIZE][2];
static atomic_uint head, tail; // frames put and taken since the start; they wrap
static atomic_int rate;        // Hz, 0: not known yet

// the putting side
static int64_t since;
static uint32_t counted;
static int last_sign, crossings;
static uint32_t cross_frames;
static atomic_int peak, tone;

// the getting side
static bool running;
static uint32_t part; // of a frame, 2^32 are one
static float level;   // smoothed
static int16_t last[2];
static atomic_uint gaps;

static int tidy(float measured) {
    static const int USUAL[] = {8000, 11025, 12000, 16000, 22050, 24000, 32000, 44100, 48000};
    for (size_t i = 0; i < sizeof(USUAL) / sizeof(USUAL[0]); i++) {
        if (measured > USUAL[i] * 0.985f && measured < USUAL[i] * 1.015f) {
            return USUAL[i];
        }
    }
    return measured;
}

void stream_put(const int16_t *frames, size_t count, int64_t now_us) {
    unsigned h = atomic_load(&head);
    int most = atomic_load(&peak);
    if (h - atomic_load(&tail) + count <= SIZE) { // else nobody listens: what waits is old, and get() skips it
        for (size_t i = 0; i < count; i++) {
            ring[(h + i) % SIZE][0] = frames[2 * i];
            ring[(h + i) % SIZE][1] = frames[2 * i + 1];
        }
        atomic_store(&head, h + count);
    }
    for (size_t i = 0; i < count; i++) {
        int v = frames[2 * i], sign = v > 64 ? 1 : v < -64 ? -1 : last_sign;
        most = abs(v) > most ? abs(v) : most;
        crossings += sign != last_sign && last_sign;
        last_sign = sign;
    }
    atomic_store(&peak, most);
    cross_frames += count;
    if (!since) {
        since = now_us;
        counted = 0;
        crossings = cross_frames = 0;
        return;
    }
    counted += count;
    int64_t took = now_us - since;
    int known = atomic_load(&rate);
    if (took >= WINDOW_US) {
        int measured = tidy(counted * 1e6f / took);
        if (!known || abs(measured - known) > known / 25) {
            // new, or the other board changed its speed: what waits is of the old one
            if (known) {
                atomic_store(&rate, 0);
                since = 0;
                return;
            }
            atomic_store(&rate, measured);
        } else if (took >= 10 * WINDOW_US) {
            atomic_store(&rate, measured);
        }
        if (took >= 10 * WINDOW_US) {
            since = now_us;
            counted = 0;
        }
    }
    int r = atomic_load(&rate);
    if (r && cross_frames >= (uint32_t)r / 4) {
        atomic_store(&tone, (int)((int64_t)crossings * r / 2 / cross_frames));
        crossings = cross_frames = 0;
    }
}

void stream_stop(void) {
    since = 0;
    atomic_store(&rate, 0);
    atomic_store(&tone, 0);
}

// Between b and c, a and d on either side.
static int16_t between(int a, int b, int c, int d, float t) {
    float v = b + 0.5f * t * (c - a + t * (2 * a - 5 * b + 4 * c - d + t * (3 * (b - c) + d - a)));
    return v > 32767 ? 32767 : v < -32768 ? -32768 : (int16_t)v;
}

bool stream_get(int16_t *out, size_t count) {
    int r = atomic_load(&rate);
    unsigned t = atomic_load(&tail), waiting = atomic_load(&head) - t;
    unsigned want = r * AHEAD_MS / 1000;
    if (!running) {
        unsigned old = waiting > want ? waiting - want : 0;
        if (!r || waiting < want) {
            if (!r && waiting) { // left over from before
                atomic_store(&tail, t + waiting);
            }
            return false;
        }
        atomic_store(&tail, t += old);
        waiting = want;
        level = want;
        part = 0;
        running = true;
    }
    level += (waiting - level) * 0.01f;
    float off = want ? (level - want) / want * 0.02f : 0; // the two boards' clocks differ: follow the other one's
    off = off > 0.005f ? 0.005f : off < -0.005f ? -0.005f : off;
    uint64_t step = r ? (uint64_t)((double)r / STREAM_OUT * (1 + off) * 4294967296.0) : 0;
    for (size_t i = 0; i < count; i++) {
        if (!r || waiting < 4) { // ran dry, or stopped
            if (i || r) {
                atomic_fetch_add(&gaps, r != 0);
            }
            running = false;
            for (; i < count; i++) { // no click
                last[0] = last[0] * 31 / 32;
                last[1] = last[1] * 31 / 32;
                out[2 * i] = last[0];
                out[2 * i + 1] = last[1];
            }
            break;
        }
        float x = part / 4294967296.0f;
        for (int c = 0; c < 2; c++) {
            out[2 * i + c] = last[c] = between(ring[t % SIZE][c], ring[(t + 1) % SIZE][c], ring[(t + 2) % SIZE][c],
                ring[(t + 3) % SIZE][c], x);
        }
        uint64_t next = part + step;
        part = (uint32_t)next;
        t += next >> 32;
        waiting -= next >> 32;
    }
    atomic_store(&tail, t);
    return true;
}

void stream_look(stream_info_t *info) {
    info->rate = atomic_load(&rate);
    info->peak = atomic_exchange(&peak, 0);
    info->hz = atomic_load(&tone);
    info->gaps = atomic_load(&gaps);
    info->level = atomic_load(&head) - atomic_load(&tail);
}
