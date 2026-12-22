// See makerblocks_vision.h.
//
// The models need more stack than MicroPython's task has to spare, so each question runs in a task of its own while the
// caller waits.
//
// SPDX-License-Identifier: MIT

#include "makerblocks_vision.h"

#include <cstring>
#include <list>
#include <new>
#include <vector>

#include "esp_heap_caps.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"

#include "hand_detect.hpp"
#include "hand_gesture_recognition.hpp"
#include "human_face_detect.hpp"
extern "C" {
#include "quirc.h"
}

namespace {

constexpr uint32_t TASK_STACK = 16 * 1024;
// The least sure a hand or a face may be, per cent.
constexpr int LEAST_CERTAIN = 50;
// quirc looks at every pixel: a larger picture is read at half size or less, which is plenty for a code held to a camera.
constexpr int QR_SIDE = 640;

struct Job {
    esp_err_t (*run)(Job &);
    const mb_picture_t *picture;
    mb_seen_t *seen;
    int max;
    int count;
    mb_text_t **texts; // where the next text goes
    esp_err_t result;
    SemaphoreHandle_t done;
};

void job_task(void *arg) {
    Job *job = static_cast<Job *>(arg);
    job->result = job->run(*job);
    xSemaphoreGive(job->done);
    vTaskDelete(nullptr);
}

esp_err_t run(Job &job) {
    job.count = 0;
    job.result = ESP_FAIL;
    job.done = xSemaphoreCreateBinary();
    if (!job.done) {
        return ESP_ERR_NO_MEM;
    }
    // The task's end is after its last use of the job; the semaphore is the caller's to delete.
    if (xTaskCreate(job_task, "mb_vision", TASK_STACK, &job, uxTaskPriorityGet(nullptr), nullptr) != pdPASS) {
        vSemaphoreDelete(job.done);
        return ESP_ERR_NO_MEM;
    }
    xSemaphoreTake(job.done, portMAX_DELAY);
    vSemaphoreDelete(job.done);
    return job.result;
}

dl::image::img_t image_of(const mb_picture_t &p) {
    dl::image::img_t img = {};
    img.data = const_cast<void *>(p.pixels);
    img.width = static_cast<uint16_t>(p.width);
    img.height = static_cast<uint16_t>(p.height);
    img.pix_type = p.gray ? dl::image::DL_IMAGE_PIX_TYPE_GRAY : dl::image::DL_IMAGE_PIX_TYPE_RGB565LE;
    return img;
}

// Adds what a model saw, keeping the surest first and the boxes inside the picture.
void add(Job &job, dl::detect::result_t &r, const char *label) {
    int certainty = static_cast<int>(r.score * 100 + 0.5f);
    if (certainty < LEAST_CERTAIN || r.box.size() < 4) {
        return;
    }
    r.limit_box(job.picture->width, job.picture->height);
    int at = job.count;
    while (at > 0 && job.seen[at - 1].certainty < certainty) {
        at--;
    }
    if (at >= job.max) {
        return;
    }
    int last = job.count < job.max ? job.count++ : job.max - 1;
    for (int i = last; i > at; i--) {
        job.seen[i] = job.seen[i - 1];
    }
    job.seen[at] = { r.box[0], r.box[1], r.box[2] + 1, r.box[3] + 1, certainty, label };
}

esp_err_t find_faces(Job &job) {
    static HumanFaceDetect *model = nullptr;
    if (!model) {
        model = new (std::nothrow) HumanFaceDetect();
        if (!model) {
            return ESP_ERR_NO_MEM;
        }
    }
    for (auto &face : model->run(image_of(*job.picture))) {
        add(job, face, nullptr);
    }
    return ESP_OK;
}

// The gestures' names as the blocks have them; what is seen as a hand but is none is left out.
const char *gesture_of(const char *name) {
    static const char *const names[][2] = {
        { "one", "1" }, { "two", "2" }, { "three", "3" }, { "four", "4" }, { "five", "5" }, { "like", "thumb up" },
        { "dislike", "thumb down" }, { "ok", "ok" }, { "call", "call me" }, { "no_gesture", "none" },
    };
    for (const auto &n : names) {
        if (std::strcmp(name, n[0]) == 0) {
            return n[1];
        }
    }
    return nullptr;
}

esp_err_t find_hands(Job &job) {
    static HandDetect *hands = nullptr;
    static HandGestureCls *gestures = nullptr;
    if (!hands) {
        hands = new (std::nothrow) HandDetect();
    }
    if (!gestures) {
        gestures = new (std::nothrow) HandGestureCls();
    }
    if (!hands || !gestures) {
        return ESP_ERR_NO_MEM;
    }
    dl::image::img_t img = image_of(*job.picture);
    for (auto &hand : hands->run(img)) {
        if (hand.box.size() < 4 || hand.score * 100 + 0.5f < LEAST_CERTAIN) {
            continue;
        }
        hand.limit_box(img.width, img.height);
        if (hand.box[2] - hand.box[0] < 8 || hand.box[3] - hand.box[1] < 8) {
            continue; // too small to tell a gesture
        }
        auto seen = gestures->run_crop(img, { hand.box[0], hand.box[1], hand.box[2], hand.box[3] });
        const char *label = seen.empty() ? "none" : gesture_of(seen[0].cat_name);
        if (label) {
            add(job, hand, label);
        }
    }
    return ESP_OK;
}

uint8_t gray_at(const mb_picture_t &p, int x, int y) {
    size_t i = static_cast<size_t>(y) * p.width + x;
    if (p.gray) {
        return static_cast<const uint8_t *>(p.pixels)[i];
    }
    uint16_t c = static_cast<const uint16_t *>(p.pixels)[i];
    return static_cast<uint8_t>((77 * (c >> 11 << 3) + 150 * ((c >> 5 & 0x3F) << 2) + 29 * ((c & 0x1F) << 3)) >> 8);
}

esp_err_t find_codes(Job &job) {
    const mb_picture_t &p = *job.picture;
    int step = 1;
    while (p.width / step > QR_SIDE || p.height / step > QR_SIDE) {
        step++;
    }
    struct quirc *q = quirc_new();
    if (!q) {
        return ESP_ERR_NO_MEM;
    }
    // Both are several KB: not on the stack.
    auto *code = static_cast<quirc_code *>(heap_caps_malloc(sizeof(quirc_code), MALLOC_CAP_SPIRAM));
    auto *data = static_cast<quirc_data *>(heap_caps_malloc(sizeof(quirc_data), MALLOC_CAP_SPIRAM));
    esp_err_t err = ESP_ERR_NO_MEM;
    if (code && data && quirc_resize(q, p.width / step, p.height / step) == 0) {
        int w, h;
        uint8_t *to = quirc_begin(q, &w, &h);
        for (int y = 0; y < h; y++) {
            for (int x = 0; x < w; x++) {
                *to++ = gray_at(p, x * step, y * step);
            }
        }
        quirc_end(q);
        for (int i = 0, n = quirc_count(q); i < n; i++) {
            quirc_extract(q, i, code);
            quirc_decode_error_t bad = quirc_decode(code, data);
            if (bad == QUIRC_ERROR_DATA_ECC) { // a mirrored code, as a camera's flipped picture has
                quirc_flip(code);
                bad = quirc_decode(code, data);
            }
            if (bad == QUIRC_SUCCESS) {
                size_t len = data->payload_len;
                auto *text = static_cast<mb_text_t *>(heap_caps_malloc(sizeof(mb_text_t) + len, MALLOC_CAP_SPIRAM));
                if (text) {
                    text->next = nullptr;
                    text->len = len;
                    std::memcpy(text->text, data->payload, len);
                    *job.texts = text;
                    job.texts = &text->next;
                }
            }
        }
        err = ESP_OK;
    }
    heap_caps_free(code);
    heap_caps_free(data);
    quirc_destroy(q);
    return err;
}

esp_err_t look(esp_err_t (*what)(Job &), const mb_picture_t *picture, mb_seen_t *seen, int max, int *count) {
    Job job = {};
    job.run = what;
    job.picture = picture;
    job.seen = seen;
    job.max = max;
    esp_err_t err = run(job);
    *count = job.count;
    return err;
}

} // namespace

extern "C" esp_err_t mb_vision_faces(const mb_picture_t *picture, mb_seen_t *seen, int max, int *count) {
    return look(find_faces, picture, seen, max, count);
}

extern "C" esp_err_t mb_vision_hands(const mb_picture_t *picture, mb_seen_t *seen, int max, int *count) {
    return look(find_hands, picture, seen, max, count);
}

extern "C" esp_err_t mb_vision_qr(const mb_picture_t *picture, mb_text_t **texts) {
    *texts = nullptr;
    Job job = {};
    job.run = find_codes;
    job.picture = picture;
    job.texts = texts;
    return run(job);
}

extern "C" void mb_vision_free(mb_text_t *texts) {
    while (texts) {
        mb_text_t *next = texts->next;
        heap_caps_free(texts);
        texts = next;
    }
}
