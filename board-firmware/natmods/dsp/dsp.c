// makerblocks_dsp: what the sound blocks do to 16-bit samples: volume, mixing, filters, echo, limiter, gate, resampling, loudness
// and pitch. Whole numbers only, so it is as quick on the boards without a floating-point unit. Every buffer holds
// little-endian 16-bit samples, the channels of a stereo sound in turn; a function changes its buffer in place unless it has one for
// the result. What a function has to remember between two pieces is in an array("i") the caller keeps, zeros at first.
#include "py/dynruntime.h"

void *memcpy(void *d, const void *s, size_t n) { return mp_fun_table.memmove_(d, s, n); }
void *memset(void *d, int c, size_t n) { return mp_fun_table.memset_(d, c, n); }

typedef struct {
    int16_t *at;
    int n; // samples, of all channels together
} samples_t;

static samples_t samples(mp_obj_t obj, int flags) {
    mp_buffer_info_t b;
    mp_get_buffer_raise(obj, &b, flags);
    samples_t s = {b.buf, b.len / 2};
    return s;
}

static int32_t *numbers(mp_obj_t obj, int least) {
    mp_buffer_info_t b;
    mp_get_buffer_raise(obj, &b, MP_BUFFER_WRITE);
    if ((int)(b.len / 4) < least) {
        mp_raise_ValueError(MP_ERROR_TEXT("array too short"));
    }
    return b.buf;
}

static int channels_of(mp_obj_t obj) {
    int ch = mp_obj_get_int(obj);
    if (ch != 1 && ch != 2) {
        mp_raise_ValueError(MP_ERROR_TEXT("1 or 2 channels"));
    }
    return ch;
}

static inline int16_t fit(int32_t v) { return v > 32767 ? 32767 : v < -32768 ? -32768 : v; }
static inline int32_t size_of(int32_t v) { return v < 0 ? -v : v; }

static uint32_t root(uint32_t v) {
    uint32_t r = 0;
    for (uint32_t bit = 1u << 30; bit; bit >>= 2) {
        if (v >= r + bit) {
            v -= r + bit;
            r = (r >> 1) + bit;
        } else {
            r >>= 1;
        }
    }
    return r;
}

// gain(buf, from, to): the volume, 4096 for as it is, going evenly from one to the other within the piece, so that it does not click
static mp_obj_t gain(mp_obj_t buf, mp_obj_t from_in, mp_obj_t to_in) {
    samples_t s = samples(buf, MP_BUFFER_WRITE);
    int32_t from = mp_obj_get_int(from_in), to = mp_obj_get_int(to_in);
    if (from == to) {
        for (int i = 0; i < s.n; i++) {
            s.at[i] = fit((s.at[i] * to) >> 12);
        }
        return mp_const_none;
    }
    int parts = s.n > 64 ? 64 : s.n; // 64 steps are fine enough
    for (int p = 0; p < parts; p++) {
        int32_t g = from + (to - from) * (p + 1) / parts;
        for (int i = s.n * p / parts, e = s.n * (p + 1) / parts; i < e; i++) {
            s.at[i] = fit((s.at[i] * g) >> 12);
        }
    }
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_3(gain_obj, gain);

// mix(buf, other, level, other_level): both together into buf, each at its level (4096: as it is)
static mp_obj_t mix(size_t n_args, const mp_obj_t *args) {
    samples_t a = samples(args[0], MP_BUFFER_WRITE), b = samples(args[1], MP_BUFFER_READ);
    int32_t la = mp_obj_get_int(args[2]), lb = mp_obj_get_int(args[3]);
    for (int i = 0; i < a.n; i++) {
        a.at[i] = fit((a.at[i] * la + (i < b.n ? b.at[i] * lb : 0)) >> 12);
    }
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_VAR_BETWEEN(mix_obj, 4, 4, mix);

// level(buf) -> (loudness, peak): the root of the mean square, and the largest sample
static mp_obj_t level(mp_obj_t buf) {
    samples_t s = samples(buf, MP_BUFFER_READ);
    uint64_t sum = 0;
    int32_t peak = 0;
    for (int i = 0; i < s.n; i++) {
        int32_t v = s.at[i];
        sum += (uint32_t)(v * v);
        peak = size_of(v) > peak ? size_of(v) : peak;
    }
    // sum / n without a 64-bit division
    uint32_t mean = 0, n = s.n;
    if (n) {
        uint32_t high = sum >> 32, low = sum, rest = 0;
        for (int i = 63; i >= 0; i--) {
            rest = rest << 1 | ((i > 31 ? high >> (i - 32) : low >> i) & 1);
            mean <<= 1;
            if (rest >= n) {
                rest -= n;
                mean |= 1;
            }
        }
    }
    mp_obj_t t[2] = {mp_obj_new_int(root(mean)), mp_obj_new_int(peak)};
    return mp_obj_new_tuple(2, t);
}
static MP_DEFINE_CONST_FUN_OBJ_1(level_obj, level);

// filter(state, numbers, buf, channels): second-order filters one after the other. numbers: b0 b1 b2 a1 a2 of each, times 2^28;
// state: 5 for each filter and channel. What rounding leaves over goes into the next sample, or deep notes would come out wrong.
static mp_obj_t filter(size_t n_args, const mp_obj_t *args) {
    mp_buffer_info_t c;
    mp_get_buffer_raise(args[1], &c, MP_BUFFER_READ);
    int count = c.len / 20, ch = channels_of(args[3]);
    int32_t *state = numbers(args[0], 5 * count * ch);
    samples_t s = samples(args[2], MP_BUFFER_WRITE);
    const int32_t most = 1 << 27; // samples have 8 more bits in here, and room for a filter that makes louder
    for (int k = 0; k < ch; k++) {
        for (int i = k; i < s.n; i += ch) {
            int32_t x = s.at[i] * 256;
            const int32_t *b = c.buf;
            int32_t *z = state + 5 * count * k;
            for (int f = 0; f < count; f++, b += 5, z += 5) {
                int64_t sum = (int64_t)b[0] * x + (int64_t)b[1] * z[0] + (int64_t)b[2] * z[1] - (int64_t)b[3] * z[2] -
                              (int64_t)b[4] * z[3] + z[4];
                int32_t high = sum >> 32;
                int32_t y = high >= (most >> 4) ? most : high < -(most >> 4) ? -most : (int32_t)(sum >> 28);
                z[4] = (uint32_t)sum & ((1 << 28) - 1);
                z[1] = z[0];
                z[0] = x;
                z[3] = z[2];
                z[2] = y;
                x = y;
            }
            s.at[i] = fit((x + 128) >> 8);
        }
    }
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_VAR_BETWEEN(filter_obj, 4, 4, filter);

// echo(line, at, buf, back, loud) -> at: line holds the sound of the echo's time; back: how much of an echo comes back again, loud: how
// loud it is in the sound, both of 4096
static mp_obj_t echo(size_t n_args, const mp_obj_t *args) {
    samples_t line = samples(args[0], MP_BUFFER_WRITE), s = samples(args[2], MP_BUFFER_WRITE);
    int at = mp_obj_get_int(args[1]);
    int32_t back = mp_obj_get_int(args[3]), loud = mp_obj_get_int(args[4]);
    if (line.n < 1) {
        return args[1];
    }
    at = at < 0 || at >= line.n ? 0 : at;
    for (int i = 0; i < s.n; i++) {
        int32_t old = line.at[at];
        line.at[at] = fit(s.at[i] + ((old * back) >> 12));
        s.at[i] = fit(s.at[i] + ((old * loud) >> 12));
        at = at + 1 < line.n ? at + 1 : 0;
    }
    return mp_obj_new_int(at);
}
static MP_DEFINE_CONST_FUN_OBJ_VAR_BETWEEN(echo_obj, 5, 5, echo);

// robot(buf, channels, phase, step) -> phase: times a wave of step / 65536 rounds a sample, which gives a voice the sound of a machine
static mp_obj_t robot(size_t n_args, const mp_obj_t *args) {
    samples_t s = samples(args[0], MP_BUFFER_WRITE);
    int ch = channels_of(args[1]);
    uint32_t phase = mp_obj_get_int(args[2]), step = mp_obj_get_int(args[3]);
    for (int i = 0; i + ch <= s.n; i += ch) {
        // a parabola for each half: a sine near enough
        int32_t p = (int32_t)(phase & 32767) - 16384;
        int32_t wave = 4096 - ((p * p) >> 16);
        wave = phase & 32768 ? -wave : wave;
        for (int k = 0; k < ch; k++) {
            s.at[i + k] = (s.at[i + k] * wave) >> 12;
        }
        phase = (phase + step) & 65535;
    }
    return mp_obj_new_int(phase);
}
static MP_DEFINE_CONST_FUN_OBJ_VAR_BETWEEN(robot_obj, 4, 4, robot);

// limit(state, buf, channels, most, slow): nothing louder than most: turned down at once, and up again within about 2^slow samples
static mp_obj_t limit(size_t n_args, const mp_obj_t *args) {
    int32_t *state = numbers(args[0], 1);
    samples_t s = samples(args[1], MP_BUFFER_WRITE);
    int ch = channels_of(args[2]), slow = mp_obj_get_int(args[4]) & 15;
    int32_t most = mp_obj_get_int(args[3]), loud = state[0]; // times 256
    for (int i = 0; i + ch <= s.n; i += ch) {
        int32_t now = size_of(s.at[i]);
        if (ch == 2 && size_of(s.at[i + 1]) > now) {
            now = size_of(s.at[i + 1]);
        }
        loud = now * 256 > loud ? now * 256 : loud - (loud >> slow);
        if (loud > most * 256) {
            int32_t g = (int32_t)(((uint32_t)most << 15) / (uint32_t)((loud + 255) >> 8)); // below 1, times 32768
            for (int k = 0; k < ch; k++) {
                s.at[i + k] = (s.at[i + k] * g) >> 15;
            }
        }
    }
    state[0] = loud;
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_VAR_BETWEEN(limit_obj, 5, 5, limit);

// gate(state, buf, channels, least, hold): silence while the sound stays below least for longer than hold samples; opens and closes softly
static mp_obj_t gate(size_t n_args, const mp_obj_t *args) {
    int32_t *state = numbers(args[0], 2); // samples since it was last loud enough, how far it is open (of 4096)
    samples_t s = samples(args[1], MP_BUFFER_WRITE);
    int ch = channels_of(args[2]);
    int32_t least = mp_obj_get_int(args[3]), hold = mp_obj_get_int(args[4]), quiet = state[0], open = state[1];
    for (int i = 0; i + ch <= s.n; i += ch) {
        quiet = size_of(s.at[i]) >= least || (ch == 2 && size_of(s.at[i + 1]) >= least) ? 0 : quiet < hold ? quiet + 1 : hold;
        open += quiet < hold ? 64 : -4;
        open = open > 4096 ? 4096 : open < 0 ? 0 : open;
        for (int k = 0; k < ch; k++) {
            s.at[i + k] = (s.at[i + k] * open) >> 12;
        }
    }
    state[0] = quiet;
    state[1] = open;
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_VAR_BETWEEN(gate_obj, 5, 5, gate);

// resample(state, buf, out, channels, step) -> (samples of each channel used, and made). step: rate in / rate out, times 65536.
// Between two samples it draws a straight line. state: 3.
static mp_obj_t resample(size_t n_args, const mp_obj_t *args) {
    int32_t *state = numbers(args[0], 3); // the place behind the last sample used, times 65536, and that sample
    samples_t in = samples(args[1], MP_BUFFER_READ), out = samples(args[2], MP_BUFFER_WRITE);
    int ch = channels_of(args[3]);
    uint32_t step = mp_obj_get_int(args[4]), at = state[0]; // below 65536: between the last sample and in[0]
    int have = in.n / ch, room = out.n / ch, used = 0, made = 0;
    if (step < 1) {
        mp_raise_ValueError(MP_ERROR_TEXT("step"));
    }
    while (made < room) {
        while (at >= 65536 && used < have) {
            for (int k = 0; k < ch; k++) {
                state[1 + k] = in.at[used * ch + k];
            }
            used++;
            at -= 65536;
        }
        if (at >= 65536 || used >= have) {
            break;
        }
        for (int k = 0; k < ch; k++) {
            int32_t a = state[1 + k], b = in.at[used * ch + k];
            out.at[made * ch + k] = a + (((b - a) * (int32_t)(at >> 2)) >> 14);
        }
        made++;
        at += step;
    }
    state[0] = at;
    mp_obj_t t[2] = {mp_obj_new_int(used), mp_obj_new_int(made)};
    return mp_obj_new_tuple(2, t);
}
static MP_DEFINE_CONST_FUN_OBJ_VAR_BETWEEN(resample_obj, 5, 5, resample);

// one(buf, out): stereo to one channel; two(buf, out): one channel to stereo. Both return the samples written; out may be buf in one()
static mp_obj_t one(mp_obj_t buf, mp_obj_t out_in) {
    samples_t in = samples(buf, MP_BUFFER_READ), out = samples(out_in, MP_BUFFER_WRITE);
    int n = in.n / 2 < out.n ? in.n / 2 : out.n;
    for (int i = 0; i < n; i++) {
        out.at[i] = (in.at[2 * i] + in.at[2 * i + 1]) >> 1;
    }
    return mp_obj_new_int(n);
}
static MP_DEFINE_CONST_FUN_OBJ_2(one_obj, one);

static mp_obj_t two(mp_obj_t buf, mp_obj_t out_in) {
    samples_t in = samples(buf, MP_BUFFER_READ), out = samples(out_in, MP_BUFFER_WRITE);
    int n = in.n < out.n / 2 ? in.n : out.n / 2;
    for (int i = n - 1; i >= 0; i--) {
        out.at[2 * i] = out.at[2 * i + 1] = in.at[i];
    }
    return mp_obj_new_int(2 * n);
}
static MP_DEFINE_CONST_FUN_OBJ_2(two_obj, two);

// from32(buf, out, shift): the 32-bit samples of a microphone, shifted right, to 16 bits; returns the samples written
static mp_obj_t from32(mp_obj_t buf, mp_obj_t out_in, mp_obj_t shift_in) {
    mp_buffer_info_t b;
    mp_get_buffer_raise(buf, &b, MP_BUFFER_READ);
    samples_t out = samples(out_in, MP_BUFFER_WRITE);
    const int32_t *in = b.buf;
    int n = (int)(b.len / 4) < out.n ? (int)(b.len / 4) : out.n, shift = mp_obj_get_int(shift_in) & 31;
    for (int i = 0; i < n; i++) {
        out.at[i] = fit(in[i] >> shift);
    }
    return mp_obj_new_int(n);
}
static MP_DEFINE_CONST_FUN_OBJ_3(from32_obj, from32);

// pitch(buf, shortest, longest) -> (period, clear): how long the sound's period is, in samples times 256 (0: none), and how clearly it
// repeats (0 to 1000). One channel. The buffer has to be longer than twice the longest period.
static mp_obj_t pitch(mp_obj_t buf, mp_obj_t shortest_in, mp_obj_t longest_in) {
    samples_t s = samples(buf, MP_BUFFER_READ);
    int shortest = mp_obj_get_int(shortest_in), longest = mp_obj_get_int(longest_in);
    int width = s.n - longest - 1;
    int32_t before = 0, last = 0, best = 0, at = 0;
    int down = 0;
    if (shortest < 2 || width < longest) {
        mp_raise_ValueError(MP_ERROR_TEXT("piece too short"));
    }
    // How alike the sound is to itself a lag later (McLeod's measure), times 16384. The first top nearly as high as the highest one
    // is the period: the later ones are its multiples.
    int32_t tops[16], lags[16];
    int count = 0;
    for (int lag = shortest - 1; lag <= longest + 1; lag++) {
        int64_t same = 0, all = 0;
        for (int i = 0; i < width; i++) {
            int32_t a = s.at[i], b = s.at[i + lag];
            same += a * b;
            all += (uint32_t)(a * a) + (uint64_t)(uint32_t)(b * b);
        }
        int shift = 0;
        while ((all >> shift) > 0xFFFF) {
            shift++;
        }
        int32_t whole = all >> shift, v = whole ? (int32_t)(same >> shift) * 32768 / whole : 0;
        if (v < 0) {
            down = 1; // past the slope at lag 0
        }
        if (lag > shortest && down && last > 0 && last >= before && last > v && count < 16) {
            int32_t bend = before - 2 * last + v;
            int32_t off = bend ? (before - v) * 128 / bend : 0; // the top of the parabola through the three
            tops[count] = last;
            lags[count++] = (lag - 1) * 256 + off;
            best = last > best ? last : best;
        } else if (count == 16) {
            break;
        }
        before = last;
        last = v;
    }
    int32_t clear = 0;
    for (int i = 0; i < count; i++) {
        if (tops[i] >= best - best / 8) {
            at = lags[i];
            clear = tops[i];
            break;
        }
    }
    mp_obj_t t[2] = {mp_obj_new_int(at), mp_obj_new_int(clear * 1000 / 16384)};
    return mp_obj_new_tuple(2, t);
}
static MP_DEFINE_CONST_FUN_OBJ_3(pitch_obj, pitch);

// adpcm(pcm, out, index) -> index: one block of IMA ADPCM, as in a WAV file: the first sample, the index of the step, then half a byte
// for each further sample. makerblocks_adpcm.decode_block() makes the sound again. One channel, an odd number of samples.
static const int16_t STEPS[89] = {7, 8, 9, 10, 11, 12, 13, 14, 16, 17, 19, 21, 23, 25, 28, 31, 34, 37, 41, 45, 50, 55, 60, 66, 73, 80, 88,
    97, 107, 118, 130, 143, 157, 173, 190, 209, 230, 253, 279, 307, 337, 371, 408, 449, 494, 544, 598, 658, 724, 796, 876, 963, 1060, 1166,
    1282, 1411, 1552, 1707, 1878, 2066, 2272, 2499, 2749, 3024, 3327, 3660, 4026, 4428, 4871, 5358, 5894, 6484, 7132, 7845, 8630, 9493,
    10442, 11487, 12635, 13899, 15289, 16818, 18500, 20350, 22385, 24623, 27086, 29794, 32767};
static const int8_t MOVES[8] = {-1, -1, -1, -1, 2, 4, 6, 8};

static mp_obj_t adpcm(mp_obj_t pcm, mp_obj_t out_in, mp_obj_t index_in) {
    samples_t in = samples(pcm, MP_BUFFER_READ);
    mp_buffer_info_t out;
    mp_get_buffer_raise(out_in, &out, MP_BUFFER_WRITE);
    int index = mp_obj_get_int(index_in);
    if (in.n < 1 || (int)out.len < 4 + (in.n - 1) / 2 || index < 0 || index > 88) {
        mp_raise_ValueError(MP_ERROR_TEXT("buffer too small"));
    }
    uint8_t *to = out.buf;
    int32_t guess = in.at[0];
    to[0] = guess;
    to[1] = guess >> 8;
    to[2] = index;
    to[3] = 0;
    for (int i = 1; i < in.n; i++) {
        int32_t step = STEPS[index], off = in.at[i] - guess, change = step >> 3;
        int code = off < 0 ? 8 : 0;
        off = size_of(off);
        for (int bit = 4; bit; bit >>= 1, step >>= 1) {
            if (off >= step) {
                off -= step;
                change += step;
                code |= bit;
            }
        }
        guess = fit(code & 8 ? guess - change : guess + change);
        index += MOVES[code & 7];
        index = index < 0 ? 0 : index > 88 ? 88 : index;
        if (i & 1) {
            to[4 + (i - 1) / 2] = code;
        } else {
            to[4 + (i - 1) / 2] |= code << 4;
        }
    }
    return mp_obj_new_int(index);
}
static MP_DEFINE_CONST_FUN_OBJ_3(adpcm_obj, adpcm);

mp_obj_t mpy_init(mp_obj_fun_bc_t *self, size_t n_args, size_t n_kw, mp_obj_t *args) {
    MP_DYNRUNTIME_INIT_ENTRY
    mp_store_global(MP_QSTR_gain, MP_OBJ_FROM_PTR(&gain_obj));
    mp_store_global(MP_QSTR_mix, MP_OBJ_FROM_PTR(&mix_obj));
    mp_store_global(MP_QSTR_level, MP_OBJ_FROM_PTR(&level_obj));
    mp_store_global(MP_QSTR_filter, MP_OBJ_FROM_PTR(&filter_obj));
    mp_store_global(MP_QSTR_echo, MP_OBJ_FROM_PTR(&echo_obj));
    mp_store_global(MP_QSTR_robot, MP_OBJ_FROM_PTR(&robot_obj));
    mp_store_global(MP_QSTR_limit, MP_OBJ_FROM_PTR(&limit_obj));
    mp_store_global(MP_QSTR_gate, MP_OBJ_FROM_PTR(&gate_obj));
    mp_store_global(MP_QSTR_resample, MP_OBJ_FROM_PTR(&resample_obj));
    mp_store_global(MP_QSTR_one, MP_OBJ_FROM_PTR(&one_obj));
    mp_store_global(MP_QSTR_two, MP_OBJ_FROM_PTR(&two_obj));
    mp_store_global(MP_QSTR_from32, MP_OBJ_FROM_PTR(&from32_obj));
    mp_store_global(MP_QSTR_pitch, MP_OBJ_FROM_PTR(&pitch_obj));
    mp_store_global(MP_QSTR_adpcm, MP_OBJ_FROM_PTR(&adpcm_obj));
    MP_DYNRUNTIME_INIT_EXIT
}
