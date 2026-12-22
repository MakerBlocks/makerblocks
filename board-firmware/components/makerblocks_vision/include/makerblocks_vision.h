// What is in a picture: a plain C layer over Espressif's ESP-DL models and quirc, without MicroPython (its binding is
// cmodules/makerblocks_vision). Each model is loaded into PSRAM the first time it is asked, and kept.
#pragma once

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>
#include "esp_err.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef struct {
    const void *pixels; // RGB565 in native byte order, or one byte per pixel when gray
    int width, height;
    bool gray;
} mb_picture_t;

typedef struct {
    int left, top, right, bottom; // inside the picture
    int certainty;                // per cent
    const char *label;            // a hand's gesture; NULL for a face
} mb_seen_t;

// The faces, or the hands with their gesture, the surest first: *count of at most max. A colour picture only.
esp_err_t mb_vision_faces(const mb_picture_t *picture, mb_seen_t *seen, int max, int *count);
esp_err_t mb_vision_hands(const mb_picture_t *picture, mb_seen_t *seen, int max, int *count);

typedef struct mb_text {
    struct mb_text *next;
    size_t len;
    uint8_t text[]; // not terminated by 0
} mb_text_t;

// The texts of the QR codes that can be read, a list to free with mb_vision_free(); NULL when there is none.
esp_err_t mb_vision_qr(const mb_picture_t *picture, mb_text_t **texts);
void mb_vision_free(mb_text_t *texts);

#ifdef __cplusplus
}
#endif
