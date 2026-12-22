// See makerblocks_camera.h.
//
// The cameras are told apart by their I2C address. esp_video then starts the sensor, the CSI receiver and the image
// signal processor, which turns the raw picture into RGB565 with automatic exposure, white balance and, on the Camera
// Module 3, focus. The Raspberry Pi connector has no reset or power-down line to the chip.
//
// SPDX-License-Identifier: MIT

#include "makerblocks_camera.h"

#include <fcntl.h>
#include <stdbool.h>
#include <string.h>
#include <sys/ioctl.h>
#include <sys/mman.h>
#include <sys/time.h>
#include <unistd.h>

#include "driver/i2c_master.h"
#include "esp_log.h"
#include "esp_video_device.h"
#include "esp_video_init.h"
#include "esp_video_ioctl.h"
#include "linux/videodev2.h"

#define I2C_HZ 100000
#define FRAMES 3

static const char *TAG = "makerblocks_camera";

static const struct {
    uint8_t address;
    mb_camera_model_t model;
} models[] = {
    { 0x36, MB_CAMERA_V1 }, // OV5647
    { 0x10, MB_CAMERA_V2 }, // IMX219
    { 0x1A, MB_CAMERA_V3 }, // IMX708
};

static struct {
    bool video; // esp_video_init() done
    int fd;
    bool streaming;
    uint16_t width, height;
    void *pixels[FRAMES];
    size_t len[FRAMES];
} cam = { .fd = -1 };

mb_camera_model_t mb_camera_find(int i2c_port) {
    i2c_master_bus_handle_t bus;
    if (i2c_master_get_bus_handle(i2c_port, &bus) != ESP_OK) {
        return MB_CAMERA_NONE;
    }
    for (size_t i = 0; i < sizeof(models) / sizeof(models[0]); i++) {
        if (i2c_master_probe(bus, models[i].address, 50) == ESP_OK) {
            return models[i].model;
        }
    }
    return MB_CAMERA_NONE;
}

static esp_err_t start(int i2c_port) {
    esp_video_init_sccb_config_t sccb = { .init_sccb = false, .freq = I2C_HZ };
    esp_err_t err = i2c_master_get_bus_handle(i2c_port, &sccb.i2c_handle);
    if (err != ESP_OK) {
        return err;
    }
    const esp_video_init_csi_config_t csi = { .sccb_config = sccb, .reset_pin = -1, .pwdn_pin = -1 };
    const esp_video_init_cam_motor_config_t motor = {
        .sccb_config = sccb, .reset_pin = -1, .pwdn_pin = -1, .signal_pin = -1,
    };
    const esp_video_init_config_t config = { .csi = &csi, .cam_motor = &motor };
    err = esp_video_init(&config);
    if (err != ESP_OK) {
        return err;
    }
    cam.video = true;
    cam.fd = open(ESP_VIDEO_MIPI_CSI_DEVICE_NAME, O_RDONLY);
    if (cam.fd < 0) {
        return ESP_FAIL;
    }
    struct v4l2_format format = { .type = V4L2_BUF_TYPE_VIDEO_CAPTURE };
    if (ioctl(cam.fd, VIDIOC_G_FMT, &format) != 0) {
        return ESP_FAIL;
    }
    format.fmt.pix.pixelformat = V4L2_PIX_FMT_RGB565;
    if (ioctl(cam.fd, VIDIOC_S_FMT, &format) != 0) {
        return ESP_ERR_NOT_SUPPORTED;
    }
    cam.width = format.fmt.pix.width;
    cam.height = format.fmt.pix.height;
    struct v4l2_requestbuffers request = {
        .count = FRAMES, .type = V4L2_BUF_TYPE_VIDEO_CAPTURE, .memory = V4L2_MEMORY_MMAP,
    };
    if (ioctl(cam.fd, VIDIOC_REQBUFS, &request) != 0) {
        return ESP_ERR_NO_MEM;
    }
    for (int i = 0; i < FRAMES; i++) {
        struct v4l2_buffer buffer = { .type = V4L2_BUF_TYPE_VIDEO_CAPTURE, .memory = V4L2_MEMORY_MMAP, .index = i };
        if (ioctl(cam.fd, VIDIOC_QUERYBUF, &buffer) != 0) {
            return ESP_FAIL;
        }
        void *mem = mmap(NULL, buffer.length, PROT_READ | PROT_WRITE, MAP_SHARED, cam.fd, buffer.m.offset);
        if (mem == MAP_FAILED || !mem) {
            return ESP_ERR_NO_MEM;
        }
        cam.pixels[i] = mem;
        cam.len[i] = buffer.length;
        if (ioctl(cam.fd, VIDIOC_QBUF, &buffer) != 0) {
            return ESP_FAIL;
        }
    }
    const int type = V4L2_BUF_TYPE_VIDEO_CAPTURE;
    if (ioctl(cam.fd, VIDIOC_STREAMON, &type) != 0) {
        return ESP_FAIL;
    }
    cam.streaming = true;
    ESP_LOGI(TAG, "streaming %ux%u", cam.width, cam.height);
    return ESP_OK;
}

esp_err_t mb_camera_open(int i2c_port, mb_camera_model_t *model) {
    mb_camera_close();
    *model = mb_camera_find(i2c_port);
    if (*model == MB_CAMERA_NONE) {
        return ESP_ERR_NOT_FOUND;
    }
    esp_err_t err = start(i2c_port);
    if (err != ESP_OK) {
        mb_camera_close();
    }
    return err;
}

static esp_err_t dequeue(struct v4l2_buffer *buffer, uint32_t timeout_ms) {
    struct timeval timeout = { .tv_sec = timeout_ms / 1000, .tv_usec = timeout_ms % 1000 * 1000 };
    ioctl(cam.fd, VIDIOC_S_DQBUF_TIMEOUT, &timeout);
    *buffer = (struct v4l2_buffer) { .type = V4L2_BUF_TYPE_VIDEO_CAPTURE, .memory = V4L2_MEMORY_MMAP };
    return ioctl(cam.fd, VIDIOC_DQBUF, buffer) == 0 ? ESP_OK : ESP_ERR_TIMEOUT;
}

esp_err_t mb_camera_grab(mb_camera_frame_t *frame, uint32_t timeout_ms) {
    if (!cam.streaming) {
        return ESP_ERR_INVALID_STATE;
    }
    // The finished frames wait in a queue, so after a pause they are old: they go back unseen, and the next one the
    // camera finishes is the picture.
    struct v4l2_buffer buffer;
    for (int i = 0; i < FRAMES; i++) {
        esp_err_t err = dequeue(&buffer, timeout_ms);
        if (err != ESP_OK) {
            return err;
        }
        if (i < FRAMES - 1) {
            ioctl(cam.fd, VIDIOC_QBUF, &buffer);
        }
    }
    *frame = (mb_camera_frame_t) {
        .pixels = cam.pixels[buffer.index], .width = cam.width, .height = cam.height, .index = buffer.index,
    };
    return ESP_OK;
}

void mb_camera_release(const mb_camera_frame_t *frame) {
    if (cam.streaming) {
        struct v4l2_buffer buffer = {
            .type = V4L2_BUF_TYPE_VIDEO_CAPTURE, .memory = V4L2_MEMORY_MMAP, .index = frame->index,
        };
        ioctl(cam.fd, VIDIOC_QBUF, &buffer);
    }
}

void mb_camera_close(void) {
    if (cam.streaming) {
        const int type = V4L2_BUF_TYPE_VIDEO_CAPTURE;
        ioctl(cam.fd, VIDIOC_STREAMOFF, &type);
        cam.streaming = false;
    }
    for (int i = 0; i < FRAMES; i++) {
        if (cam.pixels[i]) {
            munmap(cam.pixels[i], cam.len[i]);
            cam.pixels[i] = NULL;
        }
    }
    if (cam.fd >= 0) {
        close(cam.fd);
        cam.fd = -1;
    }
    if (cam.video) {
        esp_video_deinit();
        cam.video = false;
    }
}
