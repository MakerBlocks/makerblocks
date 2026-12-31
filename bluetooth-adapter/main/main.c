// The Bluetooth sound adapter: an ESP32 that plays to Bluetooth headsets and speakers for a board without classic
// Bluetooth. It takes one command a line, over USB and over the wires from the other board, and answers in lines.
// SPDX-License-Identifier: MIT
#include <stdarg.h>
#include <stdio.h>
#include <stdlib.h>
#include <string.h>
#include "driver/gpio.h"
#include "driver/uart.h"
#include "esp_heap_caps.h"
#include "esp_log.h"
#include "esp_timer.h"
#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "nvs_flash.h"
#include "adapter.h"

#define VERSION "0.2"
#define USB UART_NUM_0
#define WIRE UART_NUM_1
#define WIRE_TX 32
#define WIRE_RX 33
#define LED 2 // the blue one of many boards; nothing happens without it

static SemaphoreHandle_t saying;

void say(const char *format, ...) {
    char line[160];
    va_list list;
    va_start(list, format);
    int n = vsnprintf(line, sizeof(line) - 2, format, list);
    va_end(list);
    n = n < (int)sizeof(line) - 3 ? n : (int)sizeof(line) - 3;
    for (int i = 0; i < n; i++) { // a device's name may hold anything
        if ((uint8_t)line[i] < 32) {
            line[i] = ' ';
        }
    }
    line[n++] = '\r';
    line[n++] = '\n';
    xSemaphoreTake(saying, portMAX_DELAY);
    uart_write_bytes(USB, line, n);
    uart_write_bytes(WIRE, line, n);
    xSemaphoreGive(saying);
}

static void introduce(void) {
    say("bluetooth-adapter " VERSION " free %u", (unsigned)heap_caps_get_free_size(MALLOC_CAP_8BIT));
}

static void obey(char *line) {
    char *rest = strchr(line, ' ');
    if (rest) {
        *rest++ = 0;
        while (*rest == ' ') {
            rest++;
        }
    } else {
        rest = line + strlen(line);
    }
    if (!strcmp(line, "hello")) {
        introduce();
    } else if (!strcmp(line, "find")) {
        bluetooth_find(*rest ? atoi(rest) : 10);
    } else if (!strcmp(line, "stop")) {
        bluetooth_stop_finding();
    } else if (!strcmp(line, "connect")) {
        bluetooth_connect(rest);
    } else if (!strcmp(line, "disconnect")) {
        bluetooth_disconnect();
    } else if (!strcmp(line, "forget")) {
        bluetooth_forget(rest);
    } else if (!strcmp(line, "known")) {
        bluetooth_known();
    } else if (!strcmp(line, "volume") && *rest) {
        bluetooth_volume(atoi(rest));
    } else if (!strcmp(line, "state")) {
        bluetooth_state();
    } else if (!strcmp(line, "wire")) {
        wire_look();
    } else if (!strcmp(line, "test")) {
        wire_test(atoi(rest));
    } else if (!strcmp(line, "play") && sound_play(rest)) {
        say("playing %s", rest);
    } else {
        say("what %s", line);
    }
}

static void listen(void *port) {
    uart_port_t uart = (uart_port_t)(intptr_t)port;
    char line[128];
    size_t n = 0;
    bool whole = true; // no part of this line was lost
    for (;;) {
        char c;
        if (uart_read_bytes(uart, &c, 1, portMAX_DELAY) != 1) {
            continue;
        }
        if (c == '\n' || c == '\r') {
            line[n] = 0;
            if (n && whole) {
                obey(line);
            }
            n = 0;
            whole = true;
        } else if (c == 3 && uart == USB) { // Ctrl-C: the editor looks for MicroPython, and is told what is here instead
            introduce();
            n = 0;
        } else if ((uint8_t)c < 32) { // the rest of that
        } else if (n < sizeof(line) - 1) {
            line[n++] = c;
        } else {
            whole = false;
        }
    }
}

// Every 1/8 s. On: connected. Quick blinking: it searches or connects. A short flash every two seconds: it waits.
static void light(void *arg) {
    static int tick;
    tick++;
    gpio_set_level(LED, bluetooth_connected() || (bluetooth_busy() ? tick & 1 : tick % 16 == 0));
}

static void open_port(uart_port_t uart, int tx, int rx) {
    const uart_config_t config = {.baud_rate = 115200, .data_bits = UART_DATA_8_BITS, .parity = UART_PARITY_DISABLE,
        .stop_bits = UART_STOP_BITS_1, .flow_ctrl = UART_HW_FLOWCTRL_DISABLE, .source_clk = UART_SCLK_DEFAULT};
    ESP_ERROR_CHECK(uart_driver_install(uart, 512, 1024, 0, NULL, 0));
    ESP_ERROR_CHECK(uart_param_config(uart, &config));
    ESP_ERROR_CHECK(uart_set_pin(uart, tx, rx, UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE));
}

void app_main(void) {
    esp_log_level_set("*", ESP_LOG_NONE); // the USB port carries the commands
    saying = xSemaphoreCreateMutex();
    esp_err_t e = nvs_flash_init(); // holds the paired devices
    if (e == ESP_ERR_NVS_NO_FREE_PAGES || e == ESP_ERR_NVS_NEW_VERSION_FOUND) {
        ESP_ERROR_CHECK(nvs_flash_erase());
        e = nvs_flash_init();
    }
    ESP_ERROR_CHECK(e);
    open_port(USB, UART_PIN_NO_CHANGE, UART_PIN_NO_CHANGE);
    open_port(WIRE, WIRE_TX, WIRE_RX);
    gpio_pullup_en(WIRE_RX); // nothing connected: no noise that looks like commands
    wire_start();
    bluetooth_start();
    gpio_set_direction(LED, GPIO_MODE_OUTPUT);
    const esp_timer_create_args_t blinker = {.callback = light, .name = "light"};
    esp_timer_handle_t timer;
    ESP_ERROR_CHECK(esp_timer_create(&blinker, &timer));
    ESP_ERROR_CHECK(esp_timer_start_periodic(timer, 125000));
    xTaskCreate(listen, "usb", 4096, (void *)(intptr_t)USB, 5, NULL);
    xTaskCreate(listen, "wire", 4096, (void *)(intptr_t)WIRE, 5, NULL);
    say("bluetooth-adapter " VERSION);
}
