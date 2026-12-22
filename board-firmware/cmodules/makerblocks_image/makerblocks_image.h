// makerblocks_image for other C modules (a camera, a screen, a model).
#pragma once

#include "py/obj.h"

enum { MAKERBLOCKS_IMAGE_RGB565, MAKERBLOCKS_IMAGE_GRAY };

// A new black image; raises ValueError for a size or format it cannot have.
mp_obj_t makerblocks_image_new(mp_int_t width, mp_int_t height, mp_int_t format);

// An image's pixels, size and format; raises TypeError when the object is no image.
const void *makerblocks_image_pixels(mp_obj_t image, int *width, int *height, int *format);

// Fills the image with the middle of an RGB565 picture, as much of it as has the image's shape, scaled.
void makerblocks_image_fit(mp_obj_t image, const uint16_t *pixels, int width, int height);
