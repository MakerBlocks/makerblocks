// makerblocks_dsi: MicroPython user C module for the ESP32-P4's MIPI DSI connector and Waveshare's 7-DSI-TOUCH-A
// (ILI9881C, 720x1280) and 10.1-DSI-TOUCH-A (JD9365, 800x1280) panels, over ESP-IDF's esp_lcd.
//
//   import makerblocks_dsi
//   d = makerblocks_dsi.Display(makerblocks_dsi.PANEL_7)
//   d.init()                            # after the panel's power is switched on (dsi_panel.py, over I2C)
//   buf = d.alloc_buffer(720 * 64 * 2)  # a draw buffer the 2D DMA can read
//   d.flush(0, 0, 719, 63, buf)         # RGB565, native byte order; returns once buf may be reused
//
// The panel is refreshed from a frame buffer in PSRAM by hardware. There is one display: the driver outlives a soft
// reset (its frame buffer is not on MicroPython's heap), and Display() then takes it over.
//
// Not in this module: the panel's power and backlight (a controller at I2C address 0x45) and its touch chip, which
// share the board's I2C bus with MicroPython's machine.I2C.

#include <string.h>

#include "py/mphal.h"
#include "py/objarray.h"
#include "py/runtime.h"

#include "freertos/FreeRTOS.h"
#include "freertos/semphr.h"
#include "freertos/task.h"
#include "esp_cache.h"
#include "esp_heap_caps.h"
#include "esp_lcd_mipi_dsi.h"
#include "esp_lcd_panel_io.h"
#include "esp_lcd_panel_ops.h"
#include "esp_ldo_regulator.h"

#include "panel_tables.h"

// LDO_VO3 of the chip feeds the DSI and CSI PHYs (the board's schematic: VDD_MIPI_DPHY).
#define DPHY_LDO_CHAN 3
#define DPHY_LDO_MV   2500

#define CMD_SWRESET 0x01
#define CMD_SLPOUT  0x11
#define CMD_DISPON  0x29
#define CMD_MADCTL  0x36
#define CMD_COLMOD  0x3A
#define COLMOD_RGB565 0x55

typedef struct {
    uint16_t width, height;
    uint16_t lane_mbps;
    uint8_t clock_mhz;
    uint8_t hbp, hsw, hfp, vbp, vsw, vfp;
    uint8_t reset_ms;
    const uint8_t *init;
    size_t init_len;
} panel_info_t;

enum { PANEL_7, PANEL_10_1, PANEL_COUNT };

static const panel_info_t panels[PANEL_COUNT] = {
    [PANEL_7] = {
        720, 1280, 1000, 80, 239, 50, 33, 20, 30, 2, 20, ili9881c_720x1280_init, sizeof(ili9881c_720x1280_init),
    },
    [PANEL_10_1] = {
        800, 1280, 1500, 80, 20, 20, 40, 10, 4, 30, 120, jd9365_800x1280_init, sizeof(jd9365_800x1280_init),
    },
};

// The one display. It is kept across soft resets: the DSI hardware goes on refreshing from its frame buffer.
static struct {
    int panel_id; // -1: none
    esp_ldo_channel_handle_t ldo;
    esp_lcd_dsi_bus_handle_t bus;
    esp_lcd_panel_io_handle_t io;
    esp_lcd_panel_handle_t panel;
    SemaphoreHandle_t done;
    bool running;
} dsi = { .panel_id = -1 };

typedef struct {
    mp_obj_base_t base;
    int panel_id;
} dsi_display_obj_t;

static bool IRAM_ATTR copy_done(esp_lcd_panel_handle_t panel, esp_lcd_dpi_panel_event_data_t *event, void *ctx) {
    BaseType_t woken = pdFALSE;
    xSemaphoreGiveFromISR(dsi.done, &woken);
    return woken == pdTRUE;
}

static void dsi_free(void) {
    if (dsi.panel) {
        esp_lcd_panel_del(dsi.panel);
        dsi.panel = NULL;
    }
    if (dsi.io) {
        esp_lcd_panel_io_del(dsi.io);
        dsi.io = NULL;
    }
    if (dsi.bus) {
        esp_lcd_del_dsi_bus(dsi.bus);
        dsi.bus = NULL;
    }
    // The LDO also feeds the camera's PHY and is counted by the driver: only this module's hold on it ends.
    if (dsi.ldo) {
        esp_ldo_release_channel(dsi.ldo);
        dsi.ldo = NULL;
    }
    dsi.running = false;
    dsi.panel_id = -1;
}

static esp_err_t send(uint8_t cmd, const void *data, size_t len) {
    return esp_lcd_panel_io_tx_param(dsi.io, cmd, data, len);
}

// What each panel's driver sends before the start-up table: two data lanes, RGB order, 16 bits per pixel.
static esp_err_t send_preamble(int id) {
    const uint8_t rgb = 0x00, colmod = COLMOD_RGB565;
    esp_err_t err;
    if (id == PANEL_7) {
        static const uint8_t page1[] = {0x98, 0x81, 0x01}, page0[] = {0x98, 0x81, 0x00}, two_lanes = 0x03;
        if ((err = send(0xFF, page1, 3)) || (err = send(0xB7, &two_lanes, 1)) || (err = send(0xFF, page0, 3))
            || (err = send(CMD_SLPOUT, NULL, 0))) {
            return err;
        }
        mp_hal_delay_ms(120);
    } else {
        static const uint8_t user_page = 0x00;
        if ((err = send(0xE0, &user_page, 1))) {
            return err;
        }
    }
    if ((err = send(CMD_MADCTL, &rgb, 1)) || (err = send(CMD_COLMOD, &colmod, 1))) {
        return err;
    }
    if (id == PANEL_10_1) {
        static const uint8_t two_lanes = 0x01;
        err = send(0x80, &two_lanes, 1);
    }
    return err;
}

static esp_err_t dsi_start(int id) {
    const panel_info_t *p = &panels[id];
    esp_err_t err;
    if (!dsi.done) {
        dsi.done = xSemaphoreCreateBinary();
        if (!dsi.done) {
            return ESP_ERR_NO_MEM;
        }
    }
    dsi.panel_id = id;
    esp_ldo_channel_config_t ldo = { .chan_id = DPHY_LDO_CHAN, .voltage_mv = DPHY_LDO_MV };
    if ((err = esp_ldo_acquire_channel(&ldo, &dsi.ldo))) {
        return err;
    }
    esp_lcd_dsi_bus_config_t bus = { .bus_id = 0, .num_data_lanes = 2, .lane_bit_rate_mbps = p->lane_mbps };
    if ((err = esp_lcd_new_dsi_bus(&bus, &dsi.bus))) {
        return err;
    }
    esp_lcd_dbi_io_config_t dbi = { .virtual_channel = 0, .lcd_cmd_bits = 8, .lcd_param_bits = 8 };
    if ((err = esp_lcd_new_panel_io_dbi(dsi.bus, &dbi, &dsi.io))) {
        return err;
    }
    esp_lcd_dpi_panel_config_t dpi = {
        .dpi_clk_src = MIPI_DSI_DPI_CLK_SRC_DEFAULT,
        .dpi_clock_freq_mhz = p->clock_mhz,
        .in_color_format = LCD_COLOR_FMT_RGB565,
        .num_fbs = 1,
        .video_timing = {
            .h_size = p->width,
            .v_size = p->height,
            .hsync_back_porch = p->hbp,
            .hsync_pulse_width = p->hsw,
            .hsync_front_porch = p->hfp,
            .vsync_back_porch = p->vbp,
            .vsync_pulse_width = p->vsw,
            .vsync_front_porch = p->vfp,
        },
    };
    if ((err = esp_lcd_new_panel_dpi(dsi.bus, &dpi, &dsi.panel))
        || (err = esp_lcd_dpi_panel_enable_dma2d(dsi.panel))) {
        return err;
    }
    esp_lcd_dpi_panel_event_callbacks_t cbs = { .on_color_trans_done = copy_done };
    if ((err = esp_lcd_dpi_panel_register_event_callbacks(dsi.panel, &cbs, NULL))) {
        return err;
    }
    if ((err = send(CMD_SWRESET, NULL, 0))) {
        return err;
    }
    mp_hal_delay_ms(p->reset_ms);
    if ((err = send_preamble(id))) {
        return err;
    }
    for (const uint8_t *row = p->init, *end = p->init + p->init_len; row < end; row += 3 + row[1]) {
        if ((err = send(row[0], row[1] ? row + 3 : NULL, row[1]))) {
            return err;
        }
        if (row[2]) {
            mp_hal_delay_ms(row[2]);
        }
    }
    if ((err = esp_lcd_panel_init(dsi.panel))) {
        return err;
    }
    void *fb = NULL;
    if ((err = esp_lcd_dpi_panel_get_frame_buffer(dsi.panel, 1, &fb))) {
        return err;
    }
    size_t len = (size_t)p->width * p->height * 2;
    memset(fb, 0, len);
    esp_cache_msync(fb, len, ESP_CACHE_MSYNC_FLAG_DIR_C2M | ESP_CACHE_MSYNC_FLAG_UNALIGNED);
    if ((err = send(CMD_DISPON, NULL, 0))) {
        return err;
    }
    dsi.running = true;
    return ESP_OK;
}

static mp_obj_t dsi_display_make_new(const mp_obj_type_t *type, size_t n_args, size_t n_kw, const mp_obj_t *args) {
    mp_arg_check_num(n_args, n_kw, 1, 1, false);
    int id = mp_obj_get_int(args[0]);
    if (id < 0 || id >= PANEL_COUNT) {
        mp_raise_ValueError(MP_ERROR_TEXT("unknown panel"));
    }
    dsi_display_obj_t *self = mp_obj_malloc(dsi_display_obj_t, type);
    self->panel_id = id;
    return MP_OBJ_FROM_PTR(self);
}

static void need_running(dsi_display_obj_t *self) {
    if (!dsi.running || dsi.panel_id != self->panel_id) {
        mp_raise_msg(&mp_type_RuntimeError, MP_ERROR_TEXT("the display is not started: init() first"));
    }
}

// init(): starts the panel; does nothing when it runs already (after a soft reset).
static mp_obj_t dsi_display_init(mp_obj_t self_in) {
    dsi_display_obj_t *self = MP_OBJ_TO_PTR(self_in);
    if (dsi.running && dsi.panel_id == self->panel_id) {
        return mp_const_none;
    }
    dsi_free();
    esp_err_t err = dsi_start(self->panel_id);
    if (err) {
        dsi_free();
    }
    check_esp_err(err);
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_1(dsi_display_init_obj, dsi_display_init);

static mp_obj_t dsi_display_deinit(mp_obj_t self_in) {
    dsi_free();
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_1(dsi_display_deinit_obj, dsi_display_deinit);

// flush(x1, y1, x2, y2, buf): copies an RGB565 area (corners included) to the frame buffer with the 2D DMA.
static mp_obj_t dsi_display_flush(size_t n_args, const mp_obj_t *args) {
    dsi_display_obj_t *self = MP_OBJ_TO_PTR(args[0]);
    need_running(self);
    const panel_info_t *p = &panels[self->panel_id];
    int x1 = mp_obj_get_int(args[1]), y1 = mp_obj_get_int(args[2]);
    int x2 = mp_obj_get_int(args[3]), y2 = mp_obj_get_int(args[4]);
    mp_buffer_info_t buf;
    mp_get_buffer_raise(args[5], &buf, MP_BUFFER_READ);
    if (x1 < 0 || y1 < 0 || x2 < x1 || y2 < y1 || x2 >= p->width || y2 >= p->height) {
        mp_raise_ValueError(MP_ERROR_TEXT("area outside the display"));
    }
    if (buf.len < (size_t)(x2 - x1 + 1) * (y2 - y1 + 1) * 2) {
        mp_raise_ValueError(MP_ERROR_TEXT("buffer too small for the area"));
    }
    xSemaphoreTake(dsi.done, 0);
    check_esp_err(esp_lcd_panel_draw_bitmap(dsi.panel, x1, y1, x2 + 1, y2 + 1, buf.buf));
    MP_THREAD_GIL_EXIT();
    BaseType_t ok = xSemaphoreTake(dsi.done, pdMS_TO_TICKS(500));
    MP_THREAD_GIL_ENTER();
    if (ok != pdTRUE) {
        check_esp_err(ESP_ERR_TIMEOUT);
    }
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_VAR_BETWEEN(dsi_display_flush_obj, 6, 6, dsi_display_flush);

// alloc_buffer(size): a bytearray outside MicroPython's heap, aligned for the cache; it is never freed.
static mp_obj_t dsi_display_alloc_buffer(mp_obj_t self_in, mp_obj_t size_in) {
    const size_t align = 128; // the P4's longest L2 cache line
    size_t size = mp_obj_get_int(size_in);
    size_t room = (size + align - 1) & ~(align - 1);
    void *mem = heap_caps_aligned_calloc(align, 1, room, MALLOC_CAP_SPIRAM | MALLOC_CAP_DMA);
    if (!mem) {
        m_malloc_fail(room);
    }
    return mp_obj_new_bytearray_by_ref(size, mem);
}
static MP_DEFINE_CONST_FUN_OBJ_2(dsi_display_alloc_buffer_obj, dsi_display_alloc_buffer);

static mp_obj_t dsi_display_size(mp_obj_t self_in) {
    const panel_info_t *p = &panels[((dsi_display_obj_t *)MP_OBJ_TO_PTR(self_in))->panel_id];
    mp_obj_t wh[] = { MP_OBJ_NEW_SMALL_INT(p->width), MP_OBJ_NEW_SMALL_INT(p->height) };
    return mp_obj_new_tuple(2, wh);
}
static MP_DEFINE_CONST_FUN_OBJ_1(dsi_display_size_obj, dsi_display_size);

// pattern(n): the DSI host's own test picture (1 vertical bars, 2 horizontal bars, 0 off): shows whether the link and
// the panel work without the frame buffer.
static mp_obj_t dsi_display_pattern(mp_obj_t self_in, mp_obj_t n_in) {
    need_running(MP_OBJ_TO_PTR(self_in));
    static const mipi_dsi_pattern_type_t patterns[] = {
        MIPI_DSI_PATTERN_NONE, MIPI_DSI_PATTERN_BAR_VERTICAL, MIPI_DSI_PATTERN_BAR_HORIZONTAL,
    };
    int n = mp_obj_get_int(n_in);
    if (n < 0 || n >= (int)MP_ARRAY_SIZE(patterns)) {
        mp_raise_ValueError(NULL);
    }
    check_esp_err(esp_lcd_dpi_panel_set_pattern(dsi.panel, patterns[n]));
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_2(dsi_display_pattern_obj, dsi_display_pattern);

static const mp_rom_map_elem_t dsi_display_locals_table[] = {
    { MP_ROM_QSTR(MP_QSTR_init), MP_ROM_PTR(&dsi_display_init_obj) },
    { MP_ROM_QSTR(MP_QSTR_deinit), MP_ROM_PTR(&dsi_display_deinit_obj) },
    { MP_ROM_QSTR(MP_QSTR_flush), MP_ROM_PTR(&dsi_display_flush_obj) },
    { MP_ROM_QSTR(MP_QSTR_alloc_buffer), MP_ROM_PTR(&dsi_display_alloc_buffer_obj) },
    { MP_ROM_QSTR(MP_QSTR_size), MP_ROM_PTR(&dsi_display_size_obj) },
    { MP_ROM_QSTR(MP_QSTR_pattern), MP_ROM_PTR(&dsi_display_pattern_obj) },
};
static MP_DEFINE_CONST_DICT(dsi_display_locals, dsi_display_locals_table);

static MP_DEFINE_CONST_OBJ_TYPE(
    dsi_display_type, MP_QSTR_Display, MP_TYPE_FLAG_NONE,
    make_new, dsi_display_make_new,
    locals_dict, &dsi_display_locals
    );

static const mp_rom_map_elem_t dsi_module_globals_table[] = {
    { MP_ROM_QSTR(MP_QSTR___name__), MP_ROM_QSTR(MP_QSTR_makerblocks_dsi) },
    { MP_ROM_QSTR(MP_QSTR_Display), MP_ROM_PTR(&dsi_display_type) },
    { MP_ROM_QSTR(MP_QSTR_PANEL_7), MP_ROM_INT(PANEL_7) },
    { MP_ROM_QSTR(MP_QSTR_PANEL_10_1), MP_ROM_INT(PANEL_10_1) },
};
static MP_DEFINE_CONST_DICT(dsi_module_globals, dsi_module_globals_table);

const mp_obj_module_t makerblocks_dsi_module = {
    .base = { &mp_type_module },
    .globals = (mp_obj_dict_t *)&dsi_module_globals,
};

MP_REGISTER_MODULE(MP_QSTR_makerblocks_dsi, makerblocks_dsi_module);
