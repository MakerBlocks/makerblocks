// The camera on the ESP32-P4's CSI connector: a plain C layer over Espressif's esp_video, without MicroPython (its
// binding is cmodules/makerblocks_camera). One camera, streaming from open to close.
#pragma once

#include <stdint.h>
#include "esp_err.h"

#ifdef __cplusplus
extern "C" {
#endif

typedef enum {
    MB_CAMERA_NONE,
    MB_CAMERA_V1, // Raspberry Pi Camera Module 1, OV5647
    MB_CAMERA_V2, // Raspberry Pi Camera Module 2, IMX219
    MB_CAMERA_V3, // Raspberry Pi Camera Module 3, IMX708
} mb_camera_model_t;

typedef struct {
    const uint16_t *pixels; // RGB565, native byte order
    uint16_t width, height;
    int index;
} mb_camera_frame_t;

// Which camera answers on the I2C bus of the port (set up already), or MB_CAMERA_NONE.
mb_camera_model_t mb_camera_find(int i2c_port);

// Starts the camera found on the port. ESP_ERR_NOT_FOUND: none there.
esp_err_t mb_camera_open(int i2c_port, mb_camera_model_t *model);

// The next whole frame the camera finishes; give it back with mb_camera_release().
esp_err_t mb_camera_grab(mb_camera_frame_t *frame, uint32_t timeout_ms);
void mb_camera_release(const mb_camera_frame_t *frame);

// Stops the camera and frees its frames; nothing happens when none is open.
void mb_camera_close(void);

#ifdef __cplusplus
}
#endif
