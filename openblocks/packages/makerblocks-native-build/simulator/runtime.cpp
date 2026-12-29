// What an extension's module for the simulator has of its own, where a board's firmware has it: MakeCode's objects live
// in the module's memory, and nothing collects them (a page of a simulated program is short-lived).
// SPDX-License-Identifier: MIT
#include <stdlib.h>
#include <string.h>

#include "MicroBit.h"
#include "makerblocks_pxtrt.h"

extern "C" {

void *makerblocks_mp_alloc(size_t size) { return calloc(1, size); }

void makerblocks_pxt_keep(void *, int) {}

// uBit is made with its display's image; the simulator says so when something is shown on it.
void *spcodal_display_data(void) {
    static uint32_t image[(sizeof(codal::ImageData) + 25 + 3) / 4];
    codal::ImageData *data = (codal::ImageData *)(void *)image;
    data->refCount = 0xffff;
    data->width = data->height = 5;
    return data;
}

uint32_t spcodal_disable_irq(void) { return 0; }
void spcodal_enable_irq(uint32_t) {}
static int irq_depth;
void spcodal_irq_off(void) { irq_depth++; }
void spcodal_irq_on(void) {
    if (irq_depth > 0)
        irq_depth--;
}
int spcodal_irq_is_off(void) { return irq_depth > 0; }

// CODAL's own names for some of these, which a few extensions call.
void target_disable_irq(void) { spcodal_irq_off(); }
void target_enable_irq(void) { spcodal_irq_on(); }
void target_wait_us(uint32_t us) { spcodal_wait_us(us); }
void target_wait(uint32_t ms) { spcodal_wait_us(ms * 1000); }
void target_panic(int code) { spcodal_panic(code); }
void target_reset(void) { spcodal_reset(); }

int spcodal_serial_vprintf(const char *format, va_list args) {
    va_list copy;
    va_copy(copy, args);
    int n = vsnprintf(NULL, 0, format, copy);
    va_end(copy);
    if (n <= 0)
        return n;
    char *text = (char *)malloc(n + 1);
    vsnprintf(text, n + 1, format, args);
    spcodal_serial_write((const uint8_t *)text, n);
    free(text);
    return n;
}
}
