// _sim_qr: QR codes in a picture, with the reader the firmware has (python/makerblocks_vision.py uses it).
//
//   _sim_qr.read(pixels, width, height)   # [b"https://...", ...]; RGB565, or gray with one byte per pixel
//
// It looks as board-firmware/components/makerblocks_vision does: a large picture at half size or less, a mirrored code too.

#include <stdlib.h>

#include "py/runtime.h"
#include "quirc.h"

#define LONGEST_SIDE (640)

static uint8_t gray_at(const void *pixels, bool is_gray, size_t at) {
    if (is_gray) {
        return ((const uint8_t *)pixels)[at];
    }
    uint16_t c = ((const uint16_t *)pixels)[at];
    return (77 * (c >> 11 << 3) + 150 * ((c >> 5 & 0x3F) << 2) + 29 * ((c & 0x1F) << 3)) >> 8;
}

static mp_obj_t sim_qr_read(mp_obj_t pixels_in, mp_obj_t width_in, mp_obj_t height_in) {
    mp_buffer_info_t buffer;
    mp_get_buffer_raise(pixels_in, &buffer, MP_BUFFER_READ);
    size_t width = mp_obj_get_int(width_in), height = mp_obj_get_int(height_in);
    bool is_gray = buffer.len == width * height;
    if (!is_gray && buffer.len != 2 * width * height) {
        mp_raise_ValueError(NULL);
    }
    size_t step = 1;
    while (width / step > LONGEST_SIDE || height / step > LONGEST_SIDE) {
        step++;
    }
    mp_obj_t texts = mp_obj_new_list(0, NULL);
    struct quirc *reader = quirc_new();
    struct quirc_code *code = malloc(sizeof(*code)); // several KB each: not on the stack
    struct quirc_data *data = malloc(sizeof(*data));
    if (reader && code && data && quirc_resize(reader, width / step, height / step) == 0) {
        int w, h;
        uint8_t *to = quirc_begin(reader, &w, &h);
        for (size_t y = 0; y < (size_t)h; y++) {
            for (size_t x = 0; x < (size_t)w; x++) {
                *to++ = gray_at(buffer.buf, is_gray, y * step * width + x * step);
            }
        }
        quirc_end(reader);
        for (int i = 0, n = quirc_count(reader); i < n; i++) {
            quirc_extract(reader, i, code);
            quirc_decode_error_t bad = quirc_decode(code, data);
            if (bad == QUIRC_ERROR_DATA_ECC) {
                quirc_flip(code);
                bad = quirc_decode(code, data);
            }
            if (bad == QUIRC_SUCCESS) {
                mp_obj_list_append(texts, mp_obj_new_bytes(data->payload, data->payload_len));
            }
        }
    }
    free(data);
    free(code);
    if (reader) {
        quirc_destroy(reader);
    }
    return texts;
}
static MP_DEFINE_CONST_FUN_OBJ_3(sim_qr_read_obj, sim_qr_read);

static const mp_rom_map_elem_t sim_qr_globals_table[] = {
    { MP_ROM_QSTR(MP_QSTR___name__), MP_ROM_QSTR(MP_QSTR__sim_qr) },
    { MP_ROM_QSTR(MP_QSTR_read), MP_ROM_PTR(&sim_qr_read_obj) },
};
static MP_DEFINE_CONST_DICT(sim_qr_globals, sim_qr_globals_table);

const mp_obj_module_t sim_qr_module = {
    .base = { &mp_type_module },
    .globals = (mp_obj_dict_t *)&sim_qr_globals,
};
MP_REGISTER_MODULE(MP_QSTR__sim_qr, sim_qr_module);
