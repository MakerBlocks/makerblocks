// makerblocks_mp3: decodes MP3, one frame at a time, with minimp3 (https://github.com/lieff/minimp3, CC0).
#include "py/dynruntime.h"

#define MINIMP3_ONLY_MP3
#define MINIMP3_NO_SIMD
#define MINIMP3_IMPLEMENTATION
void *memcpy(void *d, const void *s, size_t n) { return mp_fun_table.memmove_(d, s, n); }
void *memmove(void *d, const void *s, size_t n) { return mp_fun_table.memmove_(d, s, n); }
void *memset(void *d, int c, size_t n) { return mp_fun_table.memset_(d, c, n); }
#include "minimp3.h"

// decode(state, mp3, pcm) -> (bytes used, samples of each channel, channels, rate, kbit/s). state: a bytearray of STATE bytes,
// zeros before the first frame; pcm: room for 1152 stereo samples. 0 samples: the bytes used were no sound; 0 bytes: more are needed.
static mp_obj_t decode(mp_obj_t state_in, mp_obj_t data_in, mp_obj_t pcm_in) {
    mp_buffer_info_t st, in, out;
    mp_get_buffer_raise(state_in, &st, MP_BUFFER_WRITE);
    mp_get_buffer_raise(data_in, &in, MP_BUFFER_READ);
    mp_get_buffer_raise(pcm_in, &out, MP_BUFFER_WRITE);
    if (st.len < sizeof(mp3dec_t) + sizeof(mp3dec_scratch_t) || out.len < 1152 * 4) {
        mp_raise_ValueError(MP_ERROR_TEXT("buffer too small"));
    }
    mp3dec_frame_info_t info;
    int n = mp3dec_decode_frame(st.buf, in.buf, in.len, out.buf, &info);
    mp_obj_t t[5] = {mp_obj_new_int(info.frame_bytes), mp_obj_new_int(n), mp_obj_new_int(info.channels), mp_obj_new_int(info.hz),
                     mp_obj_new_int(info.bitrate_kbps)};
    return mp_obj_new_tuple(5, t);
}
static MP_DEFINE_CONST_FUN_OBJ_3(decode_obj, decode);

mp_obj_t mpy_init(mp_obj_fun_bc_t *self, size_t n_args, size_t n_kw, mp_obj_t *args) {
    MP_DYNRUNTIME_INIT_ENTRY
    mp_store_global(MP_QSTR_decode, MP_OBJ_FROM_PTR(&decode_obj));
    mp_store_global(MP_QSTR_STATE, mp_obj_new_int(sizeof(mp3dec_t) + sizeof(mp3dec_scratch_t)));
    MP_DYNRUNTIME_INIT_EXIT
}
