// makerblocks_image: the picture type of the blocks. A camera makes one, a screen shows one, and the image-processing
// and machine-learning blocks take one and give one, or give rows of numbers (a 2D array).
//
//   from makerblocks_image import Image, RGB565, GRAY
//   p = Image(320, 240)                      # black, RGB565; Image(w, h, GRAY) has one byte per pixel
//   p.get(10, 20), p.set(10, 20, 0xFF0000)   # colours are 0xRRGGBB whatever the format
//   p.gray(), p.resize(96, 96), p.crop(x, y, w, h), p.flip(True, False), p.threshold(128)   # each a new image
//   p.cells(16, 12)                          # [[brightness, ...] per row]: a picture small enough to loop over
//   p.find_color(0xFF0000, 20)               # [[x, y, width, height, pixels], ...], the largest first
//   p.motion(before)                         # per cent of the picture that changed
//   memoryview(p)                            # the pixels, for a model or a driver
//
// x and y start at 0 in the top left corner. RGB565 is in the CPU's byte order (as LVGL's). The pixels are on
// MicroPython's heap, so a picture nobody uses any more is freed like any object. Plain C without ESP-IDF: the
// host interpreter builds it too, for the tests (tests/image_type.py).
//
// SPDX-License-Identifier: MIT

#include <string.h>

#include "py/obj.h"
#include "py/objarray.h"
#include "py/runtime.h"

#include "makerblocks_image.h"

#define FORMAT_RGB565 MAKERBLOCKS_IMAGE_RGB565
#define FORMAT_GRAY MAKERBLOCKS_IMAGE_GRAY

#define MAX_SIDE 4096

typedef struct {
    mp_obj_base_t base;
    uint16_t width, height;
    uint8_t format;
    uint8_t *data;
} image_obj_t;

static const mp_obj_type_t image_type;

// A number of the blocks: arithmetic there gives floats (90 / 2), which are rounded.
static mp_int_t int_arg(mp_obj_t obj) {
    if (mp_obj_is_float(obj)) {
        mp_float_t f = mp_obj_get_float(obj);
        if (f != f || f > (mp_float_t)1e9 || f < (mp_float_t)-1e9) {
            mp_raise_ValueError(MP_ERROR_TEXT("number out of range"));
        }
        return (mp_int_t)(f < 0 ? f - (mp_float_t)0.5 : f + (mp_float_t)0.5);
    }
    return mp_obj_get_int(obj);
}

static size_t image_len(const image_obj_t *im) {
    return (size_t)im->width * im->height * (im->format == FORMAT_RGB565 ? 2 : 1);
}

static image_obj_t *image_new(mp_int_t width, mp_int_t height, mp_int_t format) {
    if (width < 1 || height < 1 || width > MAX_SIDE || height > MAX_SIDE) {
        mp_raise_ValueError(MP_ERROR_TEXT("an image is 1 to 4096 pixels wide and high"));
    }
    if (format != FORMAT_RGB565 && format != FORMAT_GRAY) {
        mp_raise_ValueError(MP_ERROR_TEXT("unknown image format"));
    }
    image_obj_t *im = mp_obj_malloc(image_obj_t, &image_type);
    im->width = width;
    im->height = height;
    im->format = format;
    im->data = NULL;
    im->data = m_new0(uint8_t, image_len(im));
    return im;
}

static image_obj_t *image_arg(mp_obj_t obj) {
    if (!mp_obj_is_type(obj, &image_type)) {
        mp_raise_TypeError(MP_ERROR_TEXT("not an image"));
    }
    return MP_OBJ_TO_PTR(obj);
}

// ---- pixels ---------------------------------------------------------------------------------------------------------

static inline uint32_t rgb_of_565(uint16_t c) {
    uint32_t r = c >> 11, g = (c >> 5) & 0x3F, b = c & 0x1F;
    return (r << 3 | r >> 2) << 16 | (g << 2 | g >> 4) << 8 | (b << 3 | b >> 2);
}

static inline uint16_t rgb_to_565(uint32_t c) {
    return (c >> 8 & 0xF800) | (c >> 5 & 0x07E0) | (c >> 3 & 0x001F);
}

static inline uint8_t luma(uint32_t c) { // BT.601
    return (77 * (c >> 16 & 0xFF) + 150 * (c >> 8 & 0xFF) + 29 * (c & 0xFF) + 128) >> 8;
}

static inline uint32_t pixel_rgb(const image_obj_t *im, size_t i) {
    if (im->format == FORMAT_GRAY) {
        return im->data[i] * 0x010101u;
    }
    return rgb_of_565(((const uint16_t *)im->data)[i]);
}

static inline uint8_t pixel_gray(const image_obj_t *im, size_t i) {
    return im->format == FORMAT_GRAY ? im->data[i] : luma(rgb_of_565(((const uint16_t *)im->data)[i]));
}

static inline void pixel_put(image_obj_t *im, size_t i, uint32_t rgb) {
    if (im->format == FORMAT_GRAY) {
        im->data[i] = luma(rgb);
    } else {
        ((uint16_t *)im->data)[i] = rgb_to_565(rgb);
    }
}

static inline void pixel_copy(image_obj_t *to, size_t i, const image_obj_t *from, size_t j) {
    if (to->format == FORMAT_GRAY) {
        to->data[i] = from->data[j];
    } else {
        ((uint16_t *)to->data)[i] = ((const uint16_t *)from->data)[j];
    }
}

// ---- the object -----------------------------------------------------------------------------------------------------

static mp_obj_t image_make_new(const mp_obj_type_t *type, size_t n_args, size_t n_kw, const mp_obj_t *args) {
    mp_arg_check_num(n_args, n_kw, 2, 4, false);
    image_obj_t *im = image_new(int_arg(args[0]), int_arg(args[1]),
        n_args > 2 ? int_arg(args[2]) : FORMAT_RGB565);
    if (n_args > 3) { // its pixels, copied
        mp_buffer_info_t buf;
        mp_get_buffer_raise(args[3], &buf, MP_BUFFER_READ);
        if (buf.len != image_len(im)) {
            mp_raise_ValueError(MP_ERROR_TEXT("the pixels do not fill the image"));
        }
        memcpy(im->data, buf.buf, buf.len);
    }
    return MP_OBJ_FROM_PTR(im);
}

static void image_print(const mp_print_t *print, mp_obj_t self_in, mp_print_kind_t kind) {
    image_obj_t *im = MP_OBJ_TO_PTR(self_in);
    mp_printf(print, "<image %ux%u %s>", im->width, im->height, im->format == FORMAT_GRAY ? "gray" : "colour");
}

static mp_int_t image_get_buffer(mp_obj_t self_in, mp_buffer_info_t *info, mp_uint_t flags) {
    image_obj_t *im = MP_OBJ_TO_PTR(self_in);
    info->buf = im->data;
    info->len = image_len(im);
    info->typecode = 'B';
    return 0;
}

static void image_attr(mp_obj_t self_in, qstr attr, mp_obj_t *dest) {
    image_obj_t *im = MP_OBJ_TO_PTR(self_in);
    if (dest[0] != MP_OBJ_NULL) {
        return; // read-only
    }
    if (attr == MP_QSTR_width) {
        dest[0] = MP_OBJ_NEW_SMALL_INT(im->width);
    } else if (attr == MP_QSTR_height) {
        dest[0] = MP_OBJ_NEW_SMALL_INT(im->height);
    } else if (attr == MP_QSTR_format) {
        dest[0] = MP_OBJ_NEW_SMALL_INT(im->format);
    } else {
        dest[1] = MP_OBJ_SENTINEL; // a method
    }
}

// get(x, y): the pixel's colour, 0xRRGGBB; 0 outside the image.
static mp_obj_t image_get(mp_obj_t self_in, mp_obj_t x_in, mp_obj_t y_in) {
    image_obj_t *im = MP_OBJ_TO_PTR(self_in);
    mp_int_t x = int_arg(x_in), y = int_arg(y_in);
    if (x < 0 || y < 0 || x >= im->width || y >= im->height) {
        return MP_OBJ_NEW_SMALL_INT(0);
    }
    return MP_OBJ_NEW_SMALL_INT(pixel_rgb(im, (size_t)y * im->width + x));
}
static MP_DEFINE_CONST_FUN_OBJ_3(image_get_obj, image_get);

// set(x, y, colour): nothing happens outside the image.
static mp_obj_t image_set(size_t n_args, const mp_obj_t *args) {
    image_obj_t *im = MP_OBJ_TO_PTR(args[0]);
    mp_int_t x = int_arg(args[1]), y = int_arg(args[2]);
    if (x >= 0 && y >= 0 && x < im->width && y < im->height) {
        pixel_put(im, (size_t)y * im->width + x, int_arg(args[3]));
    }
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_VAR_BETWEEN(image_set_obj, 4, 4, image_set);

static mp_obj_t image_fill(mp_obj_t self_in, mp_obj_t rgb_in) {
    image_obj_t *im = MP_OBJ_TO_PTR(self_in);
    uint32_t rgb = int_arg(rgb_in);
    for (size_t i = 0, n = (size_t)im->width * im->height; i < n; i++) {
        pixel_put(im, i, rgb);
    }
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_2(image_fill_obj, image_fill);

// ---- new images from old ones -----------------------------------------------------------------------------------------

static mp_obj_t image_copy(mp_obj_t self_in) {
    image_obj_t *im = MP_OBJ_TO_PTR(self_in);
    image_obj_t *out = image_new(im->width, im->height, im->format);
    memcpy(out->data, im->data, image_len(im));
    return MP_OBJ_FROM_PTR(out);
}
static MP_DEFINE_CONST_FUN_OBJ_1(image_copy_obj, image_copy);

static mp_obj_t image_gray(mp_obj_t self_in) {
    image_obj_t *im = MP_OBJ_TO_PTR(self_in);
    image_obj_t *out = image_new(im->width, im->height, FORMAT_GRAY);
    for (size_t i = 0, n = (size_t)im->width * im->height; i < n; i++) {
        out->data[i] = pixel_gray(im, i);
    }
    return MP_OBJ_FROM_PTR(out);
}
static MP_DEFINE_CONST_FUN_OBJ_1(image_gray_obj, image_gray);

// rgb(): the same picture in RGB565; the image itself when it is that already.
static mp_obj_t image_rgb(mp_obj_t self_in) {
    image_obj_t *im = MP_OBJ_TO_PTR(self_in);
    if (im->format == FORMAT_RGB565) {
        return self_in;
    }
    image_obj_t *out = image_new(im->width, im->height, FORMAT_RGB565);
    for (size_t i = 0, n = (size_t)im->width * im->height; i < n; i++) {
        pixel_put(out, i, pixel_rgb(im, i));
    }
    return MP_OBJ_FROM_PTR(out);
}
static MP_DEFINE_CONST_FUN_OBJ_1(image_rgb_obj, image_rgb);

static void put32(uint8_t *p, uint32_t v) {
    for (int i = 0; i < 4; i++) {
        p[i] = v >> 8 * i;
    }
}

// bmp(): the picture as the bytes of a BMP file, 24 bits per pixel, which every computer opens.
static mp_obj_t image_bmp(mp_obj_t self_in) {
    image_obj_t *im = MP_OBJ_TO_PTR(self_in);
    const size_t header = 54, stride = ((size_t)im->width * 3 + 3) & ~(size_t)3, len = header + stride * im->height;
    vstr_t vstr;
    vstr_init_len(&vstr, len);
    uint8_t *p = (uint8_t *)vstr.buf;
    memset(p, 0, len);
    p[0] = 'B';
    p[1] = 'M';
    put32(p + 2, len);
    put32(p + 10, header);
    put32(p + 14, 40);
    put32(p + 18, im->width);
    put32(p + 22, im->height);
    p[26] = 1; // planes
    p[28] = 24; // bits per pixel
    put32(p + 34, len - header);
    put32(p + 38, 2835); // 72 dots per inch
    put32(p + 42, 2835);
    for (size_t y = 0; y < im->height; y++) { // rows from the bottom up, each pixel blue, green, red
        uint8_t *to = p + header + (im->height - 1 - y) * stride;
        for (size_t x = 0; x < im->width; x++) {
            uint32_t c = pixel_rgb(im, y * im->width + x);
            *to++ = c;
            *to++ = c >> 8;
            *to++ = c >> 16;
        }
    }
    return mp_obj_new_bytes_from_vstr(&vstr);
}
static MP_DEFINE_CONST_FUN_OBJ_1(image_bmp_obj, image_bmp);

// threshold(level): white where the brightness is at least level (0 to 255), else black; a gray image.
static mp_obj_t image_threshold(mp_obj_t self_in, mp_obj_t level_in) {
    image_obj_t *im = MP_OBJ_TO_PTR(self_in);
    mp_int_t level = int_arg(level_in);
    image_obj_t *out = image_new(im->width, im->height, FORMAT_GRAY);
    for (size_t i = 0, n = (size_t)im->width * im->height; i < n; i++) {
        out->data[i] = pixel_gray(im, i) >= level ? 255 : 0;
    }
    return MP_OBJ_FROM_PTR(out);
}
static MP_DEFINE_CONST_FUN_OBJ_2(image_threshold_obj, image_threshold);

// Average of the source pixels under each new pixel when shrinking; the nearest one when growing.
static mp_obj_t image_resize(mp_obj_t self_in, mp_obj_t w_in, mp_obj_t h_in) {
    image_obj_t *im = MP_OBJ_TO_PTR(self_in);
    image_obj_t *out = image_new(int_arg(w_in), int_arg(h_in), im->format);
    for (uint32_t y = 0; y < out->height; y++) {
        uint32_t y0 = y * im->height / out->height, y1 = (y + 1) * im->height / out->height;
        y1 = y1 > y0 ? y1 : y0 + 1;
        for (uint32_t x = 0; x < out->width; x++) {
            uint32_t x0 = x * im->width / out->width, x1 = (x + 1) * im->width / out->width;
            x1 = x1 > x0 ? x1 : x0 + 1;
            uint64_t r = 0, g = 0, b = 0;
            for (uint32_t sy = y0; sy < y1; sy++) {
                for (uint32_t sx = x0; sx < x1; sx++) {
                    uint32_t c = pixel_rgb(im, (size_t)sy * im->width + sx);
                    r += c >> 16;
                    g += c >> 8 & 0xFF;
                    b += c & 0xFF;
                }
            }
            uint32_t n = (y1 - y0) * (x1 - x0);
            uint32_t c = (uint32_t)((r + n / 2) / n) << 16 | (uint32_t)((g + n / 2) / n) << 8 | (uint32_t)((b + n / 2) / n);
            pixel_put(out, (size_t)y * out->width + x, c);
        }
    }
    return MP_OBJ_FROM_PTR(out);
}
static MP_DEFINE_CONST_FUN_OBJ_3(image_resize_obj, image_resize);

// Each new pixel is the average of up to 2 x 2 points of the area it stands for: quick on a camera's large frames.
void makerblocks_image_fit(mp_obj_t image, const uint16_t *pixels, int width, int height) {
    image_obj_t *out = MP_OBJ_TO_PTR(image);
    // The largest area in the middle of the picture with the image's shape.
    int w = width, h = (int)((int64_t)width * out->height / out->width);
    if (h > height) {
        h = height;
        w = (int)((int64_t)height * out->width / out->height);
    }
    w = MAX(w, 1);
    h = MAX(h, 1);
    int left = (width - w) / 2, top = (height - h) / 2;
    for (int y = 0; y < out->height; y++) {
        const uint16_t *a = pixels + (size_t)(top + (4 * y + 1) * h / (4 * out->height)) * width + left;
        const uint16_t *b = pixels + (size_t)(top + (4 * y + 3) * h / (4 * out->height)) * width + left;
        for (int x = 0; x < out->width; x++) {
            int x0 = (4 * x + 1) * w / (4 * out->width), x1 = (4 * x + 3) * w / (4 * out->width);
            const uint32_t c[4] = { rgb_of_565(a[x0]), rgb_of_565(a[x1]), rgb_of_565(b[x0]), rgb_of_565(b[x1]) };
            uint32_t rb = 0, g = 0;
            for (int i = 0; i < 4; i++) {
                rb += c[i] & 0xFF00FF;
                g += c[i] >> 8 & 0xFF;
            }
            pixel_put(out, (size_t)y * out->width + x, ((rb + 0x20002) >> 2 & 0xFF00FF) | (g + 2) / 4 << 8);
        }
    }
}

const void *makerblocks_image_pixels(mp_obj_t image, int *width, int *height, int *format) {
    image_obj_t *im = image_arg(image);
    *width = im->width;
    *height = im->height;
    *format = im->format;
    return im->data;
}

mp_obj_t makerblocks_image_new(mp_int_t width, mp_int_t height, mp_int_t format) {
    return MP_OBJ_FROM_PTR(image_new(width, height, format));
}

// fit(width, height): the middle of the picture in another shape and size, nothing stretched (what a camera's
// capture(width, height) gives).
static mp_obj_t image_fit(mp_obj_t self_in, mp_obj_t w_in, mp_obj_t h_in) {
    image_obj_t *im = MP_OBJ_TO_PTR(self_in);
    if (im->format != FORMAT_RGB565) {
        mp_raise_ValueError(MP_ERROR_TEXT("a colour image only"));
    }
    mp_obj_t out = makerblocks_image_new(int_arg(w_in), int_arg(h_in), im->format);
    makerblocks_image_fit(out, (const uint16_t *)im->data, im->width, im->height);
    return out;
}
static MP_DEFINE_CONST_FUN_OBJ_3(image_fit_obj, image_fit);

// crop(x, y, width, height): the part of the area that is inside the image.
static mp_obj_t image_crop(size_t n_args, const mp_obj_t *args) {
    image_obj_t *im = MP_OBJ_TO_PTR(args[0]);
    mp_int_t x0 = int_arg(args[1]), y0 = int_arg(args[2]);
    mp_int_t w = int_arg(args[3]), h = int_arg(args[4]);
    if (w > MAX_SIDE) {
        w = MAX_SIDE;
    }
    if (h > MAX_SIDE) {
        h = MAX_SIDE;
    }
    if (x0 >= im->width || y0 >= im->height || w < 1 || h < 1 || x0 <= -w || y0 <= -h) {
        mp_raise_ValueError(MP_ERROR_TEXT("the area is outside the image"));
    }
    mp_int_t x1 = x0 + w, y1 = y0 + h;
    x0 = MAX(x0, 0);
    y0 = MAX(y0, 0);
    x1 = MIN(x1, im->width);
    y1 = MIN(y1, im->height);
    image_obj_t *out = image_new(x1 - x0, y1 - y0, im->format);
    size_t bpp = im->format == FORMAT_RGB565 ? 2 : 1;
    for (mp_int_t y = y0; y < y1; y++) {
        memcpy(out->data + (size_t)(y - y0) * out->width * bpp, im->data + ((size_t)y * im->width + x0) * bpp,
            out->width * bpp);
    }
    return MP_OBJ_FROM_PTR(out);
}
static MP_DEFINE_CONST_FUN_OBJ_VAR_BETWEEN(image_crop_obj, 5, 5, image_crop);

// flip(left_right, top_bottom): both turn the picture upside down (180 degrees).
static mp_obj_t image_flip(mp_obj_t self_in, mp_obj_t lr_in, mp_obj_t tb_in) {
    image_obj_t *im = MP_OBJ_TO_PTR(self_in);
    bool lr = mp_obj_is_true(lr_in), tb = mp_obj_is_true(tb_in);
    image_obj_t *out = image_new(im->width, im->height, im->format);
    for (size_t y = 0; y < im->height; y++) {
        size_t sy = tb ? im->height - 1 - y : y;
        for (size_t x = 0; x < im->width; x++) {
            pixel_copy(out, y * im->width + x, im, sy * im->width + (lr ? im->width - 1 - x : x));
        }
    }
    return MP_OBJ_FROM_PTR(out);
}
static MP_DEFINE_CONST_FUN_OBJ_3(image_flip_obj, image_flip);

// ---- numbers from an image --------------------------------------------------------------------------------------------

static uint8_t area_gray(const image_obj_t *im, uint32_t x0, uint32_t y0, uint32_t x1, uint32_t y1) {
    uint64_t sum = 0;
    for (uint32_t y = y0; y < y1; y++) {
        for (uint32_t x = x0; x < x1; x++) {
            sum += pixel_gray(im, (size_t)y * im->width + x);
        }
    }
    uint32_t n = (x1 - x0) * (y1 - y0);
    return (sum + n / 2) / n;
}

static mp_obj_t image_average(mp_obj_t self_in) {
    image_obj_t *im = MP_OBJ_TO_PTR(self_in);
    return MP_OBJ_NEW_SMALL_INT(area_gray(im, 0, 0, im->width, im->height));
}
static MP_DEFINE_CONST_FUN_OBJ_1(image_average_obj, image_average);

// cells(columns, rows): the average brightness (0 to 255) of each cell of a grid laid over the picture, by row.
static mp_obj_t image_cells(mp_obj_t self_in, mp_obj_t cols_in, mp_obj_t rows_in) {
    image_obj_t *im = MP_OBJ_TO_PTR(self_in);
    mp_int_t cols = int_arg(cols_in), rows = int_arg(rows_in);
    if (cols < 1 || rows < 1 || cols > im->width || rows > im->height) {
        mp_raise_ValueError(MP_ERROR_TEXT("more cells than the image has pixels"));
    }
    mp_obj_t out = mp_obj_new_list(0, NULL);
    for (mp_int_t r = 0; r < rows; r++) {
        mp_obj_t row = mp_obj_new_list(0, NULL);
        mp_obj_list_append(out, row);
        for (mp_int_t c = 0; c < cols; c++) {
            mp_obj_list_append(row, MP_OBJ_NEW_SMALL_INT(area_gray(im, c * im->width / cols, r * im->height / rows,
                (c + 1) * im->width / cols, (r + 1) * im->height / rows)));
        }
    }
    return out;
}
static MP_DEFINE_CONST_FUN_OBJ_3(image_cells_obj, image_cells);

// motion(before, level=24): per cent of the picture whose brightness changed by at least level.
static mp_obj_t image_motion(size_t n_args, const mp_obj_t *args) {
    image_obj_t *im = MP_OBJ_TO_PTR(args[0]), *before = image_arg(args[1]);
    mp_int_t level = n_args > 2 ? int_arg(args[2]) : 24;
    if (im->width != before->width || im->height != before->height) {
        mp_raise_ValueError(MP_ERROR_TEXT("the two images have different sizes"));
    }
    size_t n = (size_t)im->width * im->height, changed = 0;
    for (size_t i = 0; i < n; i++) {
        int d = pixel_gray(im, i) - pixel_gray(before, i);
        changed += (d < 0 ? -d : d) >= level;
    }
    return MP_OBJ_NEW_SMALL_INT((mp_int_t)(((uint64_t)changed * 100 + n / 2) / n));
}
static MP_DEFINE_CONST_FUN_OBJ_VAR_BETWEEN(image_motion_obj, 2, 3, image_motion);

typedef struct {
    int hue; // 0 to 359
    int saturation, value; // 0 to 255
} hsv_t;

static hsv_t hsv_of(uint32_t c) {
    int r = c >> 16 & 0xFF, g = c >> 8 & 0xFF, b = c & 0xFF;
    int max = MAX(r, MAX(g, b)), min = MIN(r, MIN(g, b)), d = max - min;
    hsv_t o = { 0, max ? d * 255 / max : 0, max };
    if (d) {
        o.hue = max == r ? 60 * (g - b) / d : (max == g ? 120 + 60 * (b - r) / d : 240 + 60 * (r - g) / d);
        o.hue = o.hue < 0 ? o.hue + 360 : o.hue;
    }
    return o;
}

// A colour is matched by its hue, so that light and shade on a thing do not matter; black, gray and white, which have
// no hue, by their brightness.
#define COLOURFUL 64
#define DARK 40

static bool colour_matches(uint32_t c, hsv_t want, int tolerance) {
    hsv_t p = hsv_of(c);
    if (want.saturation < COLOURFUL || want.value < DARK) {
        int d = p.value - want.value;
        return (d < 0 ? -d : d) <= tolerance * 255 / 100 && (p.saturation < COLOURFUL || p.value < DARK);
    }
    if (p.saturation < COLOURFUL || p.value < DARK) {
        return false;
    }
    int d = p.hue - want.hue;
    d = d < 0 ? -d : d;
    d = d > 180 ? 360 - d : d;
    return d <= tolerance * 180 / 100;
}

// find_color(colour, tolerance=10, smallest=20): the patches of a colour, [[x, y, width, height, pixels], ...] with the
// largest first; x and y are the patch's middle, smallest the fewest pixels that count. A large picture is looked at
// every step-th pixel (at most 160 a side), so sizes and places are that exact.
#define SCAN_SIDE 160

static mp_obj_t image_find_color(size_t n_args, const mp_obj_t *args) {
    image_obj_t *im = MP_OBJ_TO_PTR(args[0]);
    hsv_t want = hsv_of(int_arg(args[1]));
    int tolerance = n_args > 2 ? int_arg(args[2]) : 10;
    mp_int_t smallest = n_args > 3 ? int_arg(args[3]) : 20;
    int step = (MAX(im->width, im->height) + SCAN_SIDE - 1) / SCAN_SIDE;
    int w = (im->width + step - 1) / step, h = (im->height + step - 1) / step;
    // The mask of matching points, then the stack of the flood fill: each point is pushed once.
    uint8_t *mask = m_new(uint8_t, w * h);
    uint16_t *stack = m_new(uint16_t, w * h);
    for (int y = 0; y < h; y++) {
        for (int x = 0; x < w; x++) {
            mask[y * w + x] = colour_matches(pixel_rgb(im, (size_t)y * step * im->width + x * step), want, tolerance);
        }
    }
    mp_obj_t found = mp_obj_new_list(0, NULL);
    for (int start = 0; start < w * h; start++) {
        if (!mask[start]) {
            continue;
        }
        int x0 = w, y0 = h, x1 = -1, y1 = -1;
        size_t top = 0, count = 0;
        mask[start] = 0;
        stack[top++] = start;
        while (top) {
            int at = stack[--top], x = at % w, y = at / w;
            count++;
            x0 = MIN(x0, x);
            x1 = MAX(x1, x);
            y0 = MIN(y0, y);
            y1 = MAX(y1, y);
            const int next[4] = { x > 0 ? at - 1 : -1, x < w - 1 ? at + 1 : -1, y > 0 ? at - w : -1, y < h - 1 ? at + w : -1 };
            for (int k = 0; k < 4; k++) {
                if (next[k] >= 0 && mask[next[k]]) {
                    mask[next[k]] = 0;
                    stack[top++] = next[k];
                }
            }
        }
        mp_int_t pixels = count * step * step;
        if (pixels < smallest) {
            continue;
        }
        int right = MIN((x1 + 1) * step, im->width), bottom = MIN((y1 + 1) * step, im->height);
        mp_obj_t row[5] = {
            MP_OBJ_NEW_SMALL_INT((x0 * step + right) / 2), MP_OBJ_NEW_SMALL_INT((y0 * step + bottom) / 2),
            MP_OBJ_NEW_SMALL_INT(right - x0 * step), MP_OBJ_NEW_SMALL_INT(bottom - y0 * step),
            MP_OBJ_NEW_SMALL_INT(pixels),
        };
        // Kept in order as it grows: the largest first.
        mp_obj_list_append(found, mp_obj_new_list(5, row));
        size_t n;
        mp_obj_t *items;
        mp_obj_list_get(found, &n, &items);
        for (size_t i = n - 1; i > 0; i--) {
            size_t len;
            mp_obj_t *a, *b;
            mp_obj_list_get(items[i - 1], &len, &a);
            mp_obj_list_get(items[i], &len, &b);
            if (MP_OBJ_SMALL_INT_VALUE(a[4]) >= MP_OBJ_SMALL_INT_VALUE(b[4])) {
                break;
            }
            mp_obj_t t = items[i];
            items[i] = items[i - 1];
            items[i - 1] = t;
        }
    }
    m_del(uint16_t, stack, w * h);
    m_del(uint8_t, mask, w * h);
    return found;
}
static MP_DEFINE_CONST_FUN_OBJ_VAR_BETWEEN(image_find_color_obj, 2, 4, image_find_color);

static const mp_rom_map_elem_t image_locals_table[] = {
    { MP_ROM_QSTR(MP_QSTR_get), MP_ROM_PTR(&image_get_obj) },
    { MP_ROM_QSTR(MP_QSTR_set), MP_ROM_PTR(&image_set_obj) },
    { MP_ROM_QSTR(MP_QSTR_fill), MP_ROM_PTR(&image_fill_obj) },
    { MP_ROM_QSTR(MP_QSTR_copy), MP_ROM_PTR(&image_copy_obj) },
    { MP_ROM_QSTR(MP_QSTR_gray), MP_ROM_PTR(&image_gray_obj) },
    { MP_ROM_QSTR(MP_QSTR_rgb), MP_ROM_PTR(&image_rgb_obj) },
    { MP_ROM_QSTR(MP_QSTR_bmp), MP_ROM_PTR(&image_bmp_obj) },
    { MP_ROM_QSTR(MP_QSTR_threshold), MP_ROM_PTR(&image_threshold_obj) },
    { MP_ROM_QSTR(MP_QSTR_resize), MP_ROM_PTR(&image_resize_obj) },
    { MP_ROM_QSTR(MP_QSTR_fit), MP_ROM_PTR(&image_fit_obj) },
    { MP_ROM_QSTR(MP_QSTR_crop), MP_ROM_PTR(&image_crop_obj) },
    { MP_ROM_QSTR(MP_QSTR_flip), MP_ROM_PTR(&image_flip_obj) },
    { MP_ROM_QSTR(MP_QSTR_average), MP_ROM_PTR(&image_average_obj) },
    { MP_ROM_QSTR(MP_QSTR_cells), MP_ROM_PTR(&image_cells_obj) },
    { MP_ROM_QSTR(MP_QSTR_motion), MP_ROM_PTR(&image_motion_obj) },
    { MP_ROM_QSTR(MP_QSTR_find_color), MP_ROM_PTR(&image_find_color_obj) },
};
static MP_DEFINE_CONST_DICT(image_locals, image_locals_table);

static MP_DEFINE_CONST_OBJ_TYPE(
    image_type, MP_QSTR_Image, MP_TYPE_FLAG_NONE,
    make_new, image_make_new,
    print, image_print,
    attr, image_attr,
    buffer, image_get_buffer,
    locals_dict, &image_locals
    );

// ---- decoding files: decode(bytes) -> Image ------------------------------------------------------------------------

static uint32_t le32(const uint8_t *p) {
    return p[0] | p[1] << 8 | p[2] << 16 | (uint32_t)p[3] << 24;
}

static uint16_t rgb565(uint8_t r, uint8_t g, uint8_t b) {
    return (r & 0xF8) << 8 | (g & 0xFC) << 3 | b >> 3;
}

// An uncompressed BMP with 24 or 32 bits a pixel, from the top or (as usual) from the bottom.
static mp_obj_t decode_bmp(const uint8_t *data, size_t len) {
    if (len < 54) {
        mp_raise_ValueError(MP_ERROR_TEXT("the BMP is cut off"));
    }
    int32_t width = (int32_t)le32(data + 18), height = (int32_t)le32(data + 22);
    int bits = data[28] | data[29] << 8;
    bool down = height < 0;
    if (down) {
        height = -height;
    }
    if ((bits != 24 && bits != 32) || (le32(data + 30) != 0 && le32(data + 30) != 3) || width <= 0 || height <= 0) {
        mp_raise_ValueError(MP_ERROR_TEXT("only BMP files with 24 or 32 bits a pixel, not compressed"));
    }
    mp_obj_t image = makerblocks_image_new(width, height, FORMAT_RGB565); // refuses what is too large
    size_t start = le32(data + 10), row = ((size_t)width * bits + 31) / 32 * 4;
    if (start > len || row * (size_t)height > len - start) {
        mp_raise_ValueError(MP_ERROR_TEXT("the BMP is cut off"));
    }
    int w, h, format;
    uint16_t *out = (uint16_t *)makerblocks_image_pixels(image, &w, &h, &format);
    for (int y = 0; y < height; y++) {
        const uint8_t *p = data + start + row * (down ? y : height - 1 - y);
        for (int x = 0; x < width; x++, p += bits / 8) {
            *out++ = rgb565(p[2], p[1], p[0]);
        }
    }
    return image;
}

// JPEG through the decoder LVGL brings (TJpgDec): baseline files, no progressive ones.
#if defined(__has_include)
#if __has_include("lvgl/src/libs/tjpgd/tjpgd.h")
#include "lvgl/lvgl.h"
#if LV_USE_TJPGD
#include "lvgl/src/libs/tjpgd/tjpgd.h"
#define HAVE_JPEG (1)
#endif
#endif
#endif

#if HAVE_JPEG
typedef struct {
    const uint8_t *data;
    size_t left;
    uint16_t *out;
    int width, height;
} jpeg_t;

static size_t jpeg_in(JDEC *jd, uint8_t *buf, size_t n) {
    jpeg_t *j = jd->device;
    if (n > j->left) {
        n = j->left;
    }
    if (buf) {
        memcpy(buf, j->data, n);
    }
    j->data += n;
    j->left -= n;
    return n;
}

static int jpeg_out(JDEC *jd, void *bitmap, JRECT *rect) {
    jpeg_t *j = jd->device;
    const uint8_t *p = bitmap; // LVGL's order: blue, green, red
    for (int y = rect->top; y <= rect->bottom; y++) {
        for (int x = rect->left; x <= rect->right; x++, p += 3) {
            if (x < j->width && y < j->height) {
                j->out[y * j->width + x] = rgb565(p[2], p[1], p[0]);
            }
        }
    }
    return 1;
}

static mp_obj_t decode_jpeg(const uint8_t *data, size_t len) {
    const size_t pool_size = 4096 + 2048;
    void *pool = m_new(uint8_t, pool_size);
    JDEC *jd = m_new(JDEC, 1);
    jpeg_t j = { data, len, NULL, 0, 0 };
    JRESULT err = jd_prepare(jd, jpeg_in, pool, pool_size, &j);
    mp_obj_t image = mp_const_none;
    if (err == JDR_OK) {
        image = makerblocks_image_new(jd->width, jd->height, FORMAT_RGB565);
        int format;
        j.out = (uint16_t *)makerblocks_image_pixels(image, &j.width, &j.height, &format);
        err = jd_decomp(jd, jpeg_out, 0);
    }
    m_del(JDEC, jd, 1);
    m_del(uint8_t, pool, pool_size);
    if (err == JDR_FMT3) {
        mp_raise_ValueError(MP_ERROR_TEXT("a progressive JPEG: save it as a baseline (standard) one"));
    }
    if (err != JDR_OK) {
        mp_raise_msg_varg(&mp_type_ValueError, MP_ERROR_TEXT("this JPEG cannot be read (%d)"), (int)err);
    }
    return image;
}
#endif

static mp_obj_t image_decode(mp_obj_t file) {
    mp_buffer_info_t info;
    mp_get_buffer_raise(file, &info, MP_BUFFER_READ);
    const uint8_t *data = info.buf;
    if (info.len > 2 && data[0] == 'B' && data[1] == 'M') {
        return decode_bmp(data, info.len);
    }
    if (info.len > 2 && data[0] == 0xFF && data[1] == 0xD8) {
        #if HAVE_JPEG
        return decode_jpeg(data, info.len);
        #else
        mp_raise_ValueError(MP_ERROR_TEXT("this board reads BMP pictures only"));
        #endif
    }
    mp_raise_ValueError(MP_ERROR_TEXT("not a JPEG or BMP picture"));
}
static MP_DEFINE_CONST_FUN_OBJ_1(image_decode_obj, image_decode);

static const mp_rom_map_elem_t image_module_globals_table[] = {
    { MP_ROM_QSTR(MP_QSTR___name__), MP_ROM_QSTR(MP_QSTR_makerblocks_image) },
    { MP_ROM_QSTR(MP_QSTR_Image), MP_ROM_PTR(&image_type) },
    { MP_ROM_QSTR(MP_QSTR_decode), MP_ROM_PTR(&image_decode_obj) },
    { MP_ROM_QSTR(MP_QSTR_RGB565), MP_ROM_INT(FORMAT_RGB565) },
    { MP_ROM_QSTR(MP_QSTR_GRAY), MP_ROM_INT(FORMAT_GRAY) },
};
static MP_DEFINE_CONST_DICT(image_module_globals, image_module_globals_table);

const mp_obj_module_t makerblocks_image_module = {
    .base = { &mp_type_module },
    .globals = (mp_obj_dict_t *)&image_module_globals,
};

MP_REGISTER_MODULE(MP_QSTR_makerblocks_image, makerblocks_image_module);
