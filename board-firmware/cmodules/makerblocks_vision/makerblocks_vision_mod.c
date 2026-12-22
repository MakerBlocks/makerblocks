// makerblocks_vision: faces, hands and QR codes in a makerblocks_image picture (the C++ side is
// components/makerblocks_vision).
//
//   import makerblocks_vision as v
//   v.faces(picture)   # [[x, y, width, height, certainty], ...], the surest first; x and y are the middle
//   v.hands(picture)   # [[x, y, width, height, certainty, gesture], ...]
//   v.qr(picture)      # the texts of the QR codes, ["https://...", ...]
//
// SPDX-License-Identifier: MIT

#include "py/mphal.h"
#include "py/mpthread.h"
#include "py/runtime.h"

#include "makerblocks_vision.h"
#include "../makerblocks_image/makerblocks_image.h"

#define MOST 16

static void picture_of(mp_obj_t image, mb_picture_t *picture) {
    int format;
    picture->pixels = makerblocks_image_pixels(image, &picture->width, &picture->height, &format);
    picture->gray = format == MAKERBLOCKS_IMAGE_GRAY;
}

typedef esp_err_t (*look_t)(const mb_picture_t *, mb_seen_t *, int, int *);

static mp_obj_t look(mp_obj_t image, look_t fn) {
    mb_picture_t picture;
    picture_of(image, &picture);
    if (picture.gray) {
        mp_raise_ValueError(MP_ERROR_TEXT("a colour image only"));
    }
    mb_seen_t seen[MOST];
    int count = 0;
    MP_THREAD_GIL_EXIT();
    esp_err_t err = fn(&picture, seen, MOST, &count);
    MP_THREAD_GIL_ENTER();
    check_esp_err(err);
    mp_obj_t rows = mp_obj_new_list(0, NULL);
    for (int i = 0; i < count; i++) {
        const mb_seen_t *s = &seen[i];
        mp_obj_t row[6] = {
            MP_OBJ_NEW_SMALL_INT((s->left + s->right) / 2), MP_OBJ_NEW_SMALL_INT((s->top + s->bottom) / 2),
            MP_OBJ_NEW_SMALL_INT(s->right - s->left), MP_OBJ_NEW_SMALL_INT(s->bottom - s->top),
            MP_OBJ_NEW_SMALL_INT(s->certainty), MP_OBJ_NULL,
        };
        if (s->label) {
            row[5] = mp_obj_new_str_from_cstr(s->label);
        }
        mp_obj_list_append(rows, mp_obj_new_list(s->label ? 6 : 5, row));
    }
    return rows;
}

static mp_obj_t vision_faces(mp_obj_t image) {
    return look(image, mb_vision_faces);
}
static MP_DEFINE_CONST_FUN_OBJ_1(vision_faces_obj, vision_faces);

static mp_obj_t vision_hands(mp_obj_t image) {
    return look(image, mb_vision_hands);
}
static MP_DEFINE_CONST_FUN_OBJ_1(vision_hands_obj, vision_hands);

static bool is_utf8(const uint8_t *p, size_t len) {
    for (size_t i = 0; i < len;) {
        uint8_t c = p[i++];
        int more = c < 0x80 ? 0 : (c >= 0xC2 && c < 0xE0) ? 1 : (c >= 0xE0 && c < 0xF0) ? 2 : (c >= 0xF0 && c < 0xF5) ? 3 : -1;
        if (more < 0 || i + more > len) {
            return false;
        }
        while (more--) {
            if ((p[i++] & 0xC0) != 0x80) {
                return false;
            }
        }
    }
    return true;
}

// A code may hold bytes that are no UTF-8 text: those become "?".
static mp_obj_t text_of(const mb_text_t *t) {
    vstr_t vstr;
    vstr_init(&vstr, t->len);
    if (is_utf8(t->text, t->len)) {
        vstr_add_strn(&vstr, (const char *)t->text, t->len);
    } else {
        for (size_t i = 0; i < t->len; i++) {
            vstr_add_byte(&vstr, t->text[i] < 0x80 ? t->text[i] : '?');
        }
    }
    return mp_obj_new_str_from_utf8_vstr(&vstr);
}

static mp_obj_t vision_qr(mp_obj_t image) {
    mb_picture_t picture;
    picture_of(image, &picture);
    mb_text_t *texts;
    MP_THREAD_GIL_EXIT();
    esp_err_t err = mb_vision_qr(&picture, &texts);
    MP_THREAD_GIL_ENTER();
    mp_obj_t list = mp_const_none;
    nlr_buf_t nlr;
    if (nlr_push(&nlr) == 0) { // the texts are freed when memory for the strings runs out, too
        list = mp_obj_new_list(0, NULL);
        for (const mb_text_t *t = texts; t; t = t->next) {
            mp_obj_list_append(list, text_of(t));
        }
        nlr_pop();
    } else {
        mb_vision_free(texts);
        nlr_jump(nlr.ret_val);
    }
    mb_vision_free(texts);
    check_esp_err(err);
    return list;
}
static MP_DEFINE_CONST_FUN_OBJ_1(vision_qr_obj, vision_qr);

static const mp_rom_map_elem_t vision_globals_table[] = {
    { MP_ROM_QSTR(MP_QSTR___name__), MP_ROM_QSTR(MP_QSTR_makerblocks_vision) },
    { MP_ROM_QSTR(MP_QSTR_faces), MP_ROM_PTR(&vision_faces_obj) },
    { MP_ROM_QSTR(MP_QSTR_hands), MP_ROM_PTR(&vision_hands_obj) },
    { MP_ROM_QSTR(MP_QSTR_qr), MP_ROM_PTR(&vision_qr_obj) },
};
static MP_DEFINE_CONST_DICT(vision_globals, vision_globals_table);

const mp_obj_module_t makerblocks_vision_module = {
    .base = { &mp_type_module },
    .globals = (mp_obj_dict_t *)&vision_globals,
};

MP_REGISTER_MODULE(MP_QSTR_makerblocks_vision, makerblocks_vision_module);
