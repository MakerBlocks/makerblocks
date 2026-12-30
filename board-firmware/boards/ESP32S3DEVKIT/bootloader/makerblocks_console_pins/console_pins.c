// Which board is this? One image runs on boards with different pins, and the editor writes a small record next to it when it
// installs the firmware (tools/board_record.py; modules/xiao.py reads and writes it too). On a board without a serial chip GPIO43
// and GPIO44 are ordinary pins on its header, but the chip starts with UART0, the console, on them. The bootloader is the first
// code of ours that runs, so it takes them off the console here, long before MicroPython does anything.
#include <stdint.h>
#include <string.h>

#include "bootloader_flash_priv.h"
#include "esp_rom_gpio.h"
#include "esp32s3/rom/rtc.h"
#include "soc/gpio_reg.h"
#include "soc/gpio_sig_map.h"
#include "soc/io_mux_reg.h"

#define RECORD_ADDR 0xF000 // the partition "phy_init" (partitions.csv), which ESP-IDF does not use as it is configured here
#define RECORD_MAGIC "MBBOARD1"
#define CONSOLE_PINS_FREE (1 << 0)

typedef struct {
    char magic[8];
    uint32_t flags;
    char board[32]; // the board's id in the editor, padded with zeros
} record_t;

void bootloader_hooks_include(void) {
}

void bootloader_after_init(void) {
    record_t record;
    if (bootloader_flash_read(RECORD_ADDR, &record, sizeof(record), false) != ESP_OK
        || memcmp(record.magic, RECORD_MAGIC, sizeof(record.magic)) != 0 || !(record.flags & CONSOLE_PINS_FREE)) {
        return;
    }
    REG_WRITE(GPIO_ENABLE1_W1TC_REG, 3 << (43 - 32));
    for (int pin = 43; pin <= 44; pin++) {
        esp_rom_gpio_pad_select_gpio(pin);
        esp_rom_gpio_connect_out_signal(pin, SIG_GPIO_OUT_IDX, false, false);
        REG_WRITE(GPIO_ENABLE1_W1TC_REG, 3 << (43 - 32));
        REG_CLR_BIT(pin == 43 ? IO_MUX_GPIO43_REG : IO_MUX_GPIO44_REG, FUN_PU | FUN_PD);
    }
    esp_rom_gpio_connect_in_signal(GPIO_MATRIX_CONST_ONE_INPUT, U0RXD_IN_IDX, false); // UART0 hears an idle line
    // The chip's own start-up text comes before any code of ours, on GPIO43. This keeps it away after a restart by the program
    // or a deep sleep; after power-on or RESET it cannot be avoided.
    rtc_suppress_rom_log();
}
