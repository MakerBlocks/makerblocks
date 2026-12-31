// The other board's sound: to it, this is an I2S amplifier. SPDX-License-Identifier: MIT
#include <math.h>
#include "driver/gpio.h"
#include "driver/i2s_std.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/task.h"
#include "adapter.h"
#include "stream.h"

#define BCLK 26
#define WS 25
#define DATA 27
#define FRAMES 240

static i2s_chan_handle_t in, out;
static volatile int test_rate;

static i2s_std_config_t config(int rate) {
    return (i2s_std_config_t) {
        .clk_cfg = I2S_STD_CLK_DEFAULT_CONFIG(rate),
        .slot_cfg = I2S_STD_PHILIPS_SLOT_DEFAULT_CONFIG(I2S_DATA_BIT_WIDTH_16BIT, I2S_SLOT_MODE_STEREO),
        .gpio_cfg = {.mclk = I2S_GPIO_UNUSED, .bclk = BCLK, .ws = WS, .dout = I2S_GPIO_UNUSED, .din = I2S_GPIO_UNUSED},
    };
}

static void take(void *arg) {
    static int16_t frames[FRAMES][2];
    size_t bytes;
    bool first = true; // after a pause the clock may start in the middle of a sample
    for (;;) {
        esp_err_t e = i2s_channel_read(in, frames, sizeof(frames), &bytes, 100);
        if (bytes && first) {
            first = false;
        } else if (bytes) {
            stream_put(frames[0], bytes / 4, esp_timer_get_time());
        }
        if (e == ESP_ERR_TIMEOUT) {
            stream_stop();
            first = true;
        }
    }
}

void wire_start(void) {
    i2s_chan_config_t channel = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_0, I2S_ROLE_SLAVE);
    channel.dma_desc_num = 4;
    channel.dma_frame_num = FRAMES;
    ESP_ERROR_CHECK(i2s_new_channel(&channel, NULL, &in));
    i2s_std_config_t c = config(48000); // the most it has to follow
    c.gpio_cfg.din = DATA;
    ESP_ERROR_CHECK(i2s_channel_init_std_mode(in, &c));
    gpio_pulldown_en(BCLK); // nothing connected: no clock
    gpio_pulldown_en(WS);
    ESP_ERROR_CHECK(i2s_channel_enable(in));
    xTaskCreate(take, "wire in", 3072, NULL, 20, NULL);
}

static void send(void *arg) {
    static int16_t frames[FRAMES][2];
    int rate = test_rate;
    float phase = 0;
    while (test_rate == rate) {
        for (int i = 0; i < FRAMES; i++) {
            frames[i][0] = lrintf(10000 * sinf(phase));
            frames[i][1] = frames[i][0] / 2;
            phase += 6.2831853f * 440 / rate;
            phase -= phase > 6.2831853f ? 6.2831853f : 0;
        }
        size_t bytes;
        i2s_channel_write(out, frames, sizeof(frames), &bytes, portMAX_DELAY);
    }
    i2s_channel_disable(out);
    i2s_del_channel(out);
    out = NULL;
    vTaskDelete(NULL);
}

void wire_test(int rate) {
    test_rate = 0;
    while (out) {
        vTaskDelay(1);
    }
    if (rate < 8000 || rate > 48000) {
        say("test off");
        return;
    }
    i2s_chan_config_t channel = I2S_CHANNEL_DEFAULT_CONFIG(I2S_NUM_1, I2S_ROLE_MASTER);
    ESP_ERROR_CHECK(i2s_new_channel(&channel, &out, NULL));
    i2s_std_config_t c = config(rate);
    c.gpio_cfg.dout = DATA;
    ESP_ERROR_CHECK(i2s_channel_init_std_mode(out, &c));
    // the pins are the receiver's inputs too: driving them must not take that away
    gpio_input_enable(BCLK);
    gpio_input_enable(WS);
    gpio_input_enable(DATA);
    ESP_ERROR_CHECK(i2s_channel_enable(out));
    test_rate = rate;
    xTaskCreate(send, "wire test", 3072, NULL, 6, NULL);
    say("test %d", rate);
}

void wire_look(void) {
    stream_info_t i;
    stream_look(&i);
    say("wire rate %d peak %d tone %d waiting %u gaps %u", i.rate, i.peak, i.hz, (unsigned)i.level, (unsigned)i.gaps);
}
