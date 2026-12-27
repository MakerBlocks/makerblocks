// The flash back at full speed on the modules without PSRAM (as on the T-Dongle S3, boards/LILYGOTDONGLES3).
//
// The image looks for octal PSRAM at start. For that ESP-IDF slows the flash to 20 MHz (esp_psram_impl_octal.c,
// esp_psram_impl_enable()), and when there is no PSRAM it returns without setting the 80 MHz again (6.1.1,
// CONFIG_SPIRAM_IGNORE_NOTFOUND). All code that is not in the cache then loads four times slower: drawing took two to three
// times as long, and the interrupt that feeds a WS2812 strip came too late, so that the strip showed wrong colours
// (measured on a T-Dongle S3, 2026-12-27).
#include <stdbool.h>

#include "esp_psram.h"
#include "esp_private/mspi_timing_tuning.h"

void boardctrl_startup(void);

void makerblocks_board_startup(void) {
    if (!esp_psram_is_initialized()) {
        mspi_timing_change_speed_mode_cache_safe(false);
    }
    boardctrl_startup();
}
