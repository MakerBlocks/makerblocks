// makerblocks_camera: the camera for MicroPython (the C side is components/makerblocks_camera). It gives
// makerblocks_image pictures.
//
//   import makerblocks_camera
//   makerblocks_camera.open(0)               # the I2C controller of the CAMERA connector -> 1, 2 or 3: Camera Module
//   p = makerblocks_camera.capture(320, 240) # the middle of the view, scaled; capture(w, h, GRAY) for brightness only
//   makerblocks_camera.close()
//
// SPDX-License-Identifier: MIT

#include "py/mphal.h"
#include "py/mpthread.h"
#include "py/runtime.h"

#include "makerblocks_camera.h"
#include "../makerblocks_image/makerblocks_image.h"

#define FRAME_TIMEOUT_MS 2000

// find(i2c_port): which Camera Module answers there, 1, 2 or 3; 0 for none.
static mp_obj_t camera_find(mp_obj_t port_in) {
    return MP_OBJ_NEW_SMALL_INT(mb_camera_find(mp_obj_get_int(port_in)));
}
static MP_DEFINE_CONST_FUN_OBJ_1(camera_find_obj, camera_find);

static mp_obj_t camera_open(mp_obj_t port_in) {
    int port = mp_obj_get_int(port_in);
    mb_camera_model_t model;
    MP_THREAD_GIL_EXIT();
    esp_err_t err = mb_camera_open(port, &model);
    MP_THREAD_GIL_ENTER();
    if (err == ESP_ERR_NOT_FOUND) {
        mp_raise_msg(&mp_type_RuntimeError, MP_ERROR_TEXT("no camera on the CAMERA connector"));
    }
    check_esp_err(err);
    return MP_OBJ_NEW_SMALL_INT(model);
}
static MP_DEFINE_CONST_FUN_OBJ_1(camera_open_obj, camera_open);

static mp_obj_t camera_capture(size_t n_args, const mp_obj_t *args) {
    // The image is made first: when memory runs out, no frame is held.
    mp_obj_t image = makerblocks_image_new(mp_obj_get_int(args[0]), mp_obj_get_int(args[1]),
        n_args > 2 ? mp_obj_get_int(args[2]) : MAKERBLOCKS_IMAGE_RGB565);
    mb_camera_frame_t frame;
    MP_THREAD_GIL_EXIT();
    esp_err_t err = mb_camera_grab(&frame, FRAME_TIMEOUT_MS);
    MP_THREAD_GIL_ENTER();
    if (err == ESP_ERR_INVALID_STATE) {
        mp_raise_msg(&mp_type_RuntimeError, MP_ERROR_TEXT("set up the camera first"));
    }
    check_esp_err(err);
    makerblocks_image_fit(image, frame.pixels, frame.width, frame.height);
    mb_camera_release(&frame);
    return image;
}
static MP_DEFINE_CONST_FUN_OBJ_VAR_BETWEEN(camera_capture_obj, 2, 3, camera_capture);

static mp_obj_t camera_close(void) {
    mb_camera_close();
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_0(camera_close_obj, camera_close);

// The board's MICROPY_PORT_SOFT_RESET_HOOK: the camera is on MicroPython's I2C bus, which the next program sets up again.
void makerblocks_codal_soft_reset(void);
void makerblocks_camera_soft_reset(void) {
    mb_camera_close();
    makerblocks_codal_soft_reset();
}

static const mp_rom_map_elem_t camera_globals_table[] = {
    { MP_ROM_QSTR(MP_QSTR___name__), MP_ROM_QSTR(MP_QSTR_makerblocks_camera) },
    { MP_ROM_QSTR(MP_QSTR_find), MP_ROM_PTR(&camera_find_obj) },
    { MP_ROM_QSTR(MP_QSTR_open), MP_ROM_PTR(&camera_open_obj) },
    { MP_ROM_QSTR(MP_QSTR_capture), MP_ROM_PTR(&camera_capture_obj) },
    { MP_ROM_QSTR(MP_QSTR_close), MP_ROM_PTR(&camera_close_obj) },
};
static MP_DEFINE_CONST_DICT(camera_globals, camera_globals_table);

const mp_obj_module_t makerblocks_camera_module = {
    .base = { &mp_type_module },
    .globals = (mp_obj_dict_t *)&camera_globals,
};

MP_REGISTER_MODULE(MP_QSTR_makerblocks_camera, makerblocks_camera_module);
