// stream.c on a computer: run.sh. SPDX-License-Identifier: MIT
#include <math.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "../main/stream.h"

static int bad;
static void check(int ok, const char *what, double a, double b) {
    printf("%s %s: %g (%g)\n", ok ? "ok  " : "FAIL", what, a, b);
    bad += !ok;
}

// `seconds` of a sine of hz at `rate` (off by ppm) through the stream, taken in Bluetooth's bursts of 20 ms.
// Returns the worst distance from the sine that fits best, in the last half, of 10000.
static double run(double rate, double ppm, double hz, double seconds, double *freq, uint32_t *gaps, double *first) {
    static int16_t out[44100 * 40][2];
    double real = rate * (1 + ppm / 1e6);
    long put = 0, got = 0, silent = 0;
    static double phase;
    stream_info_t info;
    stream_look(&info);
    uint32_t before = info.gaps;
    static double clock0;
    for (int ms = 0; ms < seconds * 1000; ms++) {
        while (put + 240 <= real * ms / 1000) {
            int16_t b[240][2];
            for (int i = 0; i < 240; i++) {
                b[i][0] = b[i][1] = lrint(10000 * sin(phase));
                phase += 2 * M_PI * hz / real;
            }
            put += 240;
            stream_put(b[0], 240, (int64_t)((clock0 + ms / 1000.0) * 1e6) + 1 + (put * 7919 % 400)); // the task is up to 0.4 ms late
        }
        if (ms % 20 == 19) {
            for (int left = 882; left; ) {
                int n = left > 128 ? 128 : left;
                if (!stream_get(out[got], n)) {
                    memset(out[got], 0, n * 4);
                    silent += n;
                }
                got += n;
                left -= n;
            }
        }
    }
    clock0 += seconds;
    stream_look(&info);
    *gaps = info.gaps - before;
    *first = silent / 44100.0;
    // the frequency and the error of the last half, in pieces of 50 ms
    double worst = 0, cycles = 0;
    long n0 = got / 2;
    double w = 2 * M_PI * hz / 44100, last = 0;
    for (long p = n0; p + 2205 <= got; p += 2205) {
        double s = 0, c = 0;
        for (int i = 0; i < 2205; i++) {
            s += out[p + i][0] * sin(w * (p + i));
            c += out[p + i][0] * cos(w * (p + i));
        }
        double angle = atan2(c, s), size = hypot(s, c) / 1102.5;
        if (p > n0) {
            cycles += remainder(angle - last, 2 * M_PI) / (2 * M_PI);
        }
        last = angle;
        worst = fmax(worst, fabs(size - 10000));
        for (int i = 1; i < 2205; i++) { // a jump is steeper than the sine ever is
            worst = fmax(worst, fabs((double)out[p + i][0] - out[p + i - 1][0]) - 10000 * w * 1.1);
        }
    }
    *freq = hz + cycles / ((got - n0) / 44100.0);
    return worst;
}

int main(void) {
    static const double RATES[] = {8000, 11025, 16000, 22050, 24000, 32000, 44100, 48000};
    double freq, first;
    uint32_t gaps;
    char name[80];
    for (int k = 0; k < 8; k++) {
        for (int ppm = -200; ppm <= 200; ppm += 200) {
            double worst = run(RATES[k], ppm, 440, 12, &freq, &gaps, &first);
            stream_info_t info;
            stream_look(&info);
            sprintf(name, "%g Hz%+d ppm", RATES[k], ppm);
            check(info.rate == RATES[k], name, info.rate, RATES[k]);
            check(gaps == 0, "  gaps", gaps, 0);
            check(first > 0 && first < 0.25, "  starts after s", first, 0.25);
            check(fabs(freq - 440) < 0.5, "  tone", freq, 440);
            check(worst < 400, "  worst error of 10000", worst, 400);
            check(abs(info.hz - 440) <= 5, "  tone reported", info.hz, 440);
            stream_stop();
            int16_t rest[256];
            while (stream_get(rest, 128)) { }
        }
    }
    // the other board changes its speed without a pause
    run(16000, 0, 440, 3, &freq, &gaps, &first);
    double worst = run(44100, 0, 440, 6, &freq, &gaps, &first);
    check(fabs(freq - 440) < 0.5 && worst < 400, "16000 to 44100 without a pause", freq, worst);
    // a clock so far off that not following it runs dry (or full) within the run
    for (int ppm = -3000; ppm <= 3000; ppm += 6000) {
        worst = run(44100, ppm, 440, 38, &freq, &gaps, &first);
        sprintf(name, "44100 Hz%+d ppm for 38 s", ppm);
        check(gaps == 0 && worst < 400, name, gaps, worst);
        stream_stop();
        int16_t rest[256];
        while (stream_get(rest, 128)) { }
    }
    // an odd speed
    run(19000, 0, 440, 12, &freq, &gaps, &first);
    check(fabs(freq - 440) < 1, "19000", freq, 440);
    printf(bad ? "%d FAILED\n" : "all good\n", bad);
    return bad != 0;
}
