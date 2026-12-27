// makerblocks_c6: the ESP32-C6 that is the ESP32-P4 board's Wi-Fi and Bluetooth chip, reached over SDIO with Espressif's
// esp_hosted. network.WLAN and bluetooth.BLE do the work; here is what they leave out: starting the C6 before NimBLE
// does, and which firmware the C6 runs. The C6 is reset and connected when one of the two is first used, which takes
// about 2 s; a program that uses neither never wakes it.
#include "py/runtime.h"
#include "py/mperrno.h"
#include "py/mphal.h"

#include "esp_log.h"
#include "esp_hosted.h"
#include "esp_hosted_misc.h"

#include "makerblocks_c6.h"

uint8_t is_transport_tx_ready(void);  // esp_hosted's transport_drv.h, which it does not export

static bool version_asked;
static esp_hosted_coprocessor_fwver_t version;

// Asked once: a C6 whose firmware is older than 1.0.0 does not know the question, and that takes a second to find out.
// Its version stays 0.0.0.
static bool connect_and_ask(void) {
    esp_hosted_connect_to_slave();  // ESP_OK also when the C6 does not answer
    if (!is_transport_tx_ready()) {
        return false;
    }
    if (!version_asked) {
        version_asked = true;
        esp_log_level_t level = esp_log_level_get("rpc_core");
        esp_log_level_set("rpc_core", ESP_LOG_NONE);  // no answer is an answer here, and no error to show
        if (esp_hosted_get_coprocessor_fwversion(&version) != ESP_OK) {
            version = (esp_hosted_coprocessor_fwver_t) {0};
        }
        esp_log_level_set("rpc_core", level);
    }
    return true;
}

// Before NimBLE starts (patches/0011): NimBLE's own start of the link stops the chip when the C6 does not answer.
// Returns 0 or an errno.
int makerblocks_c6_before_bluetooth(void) {
    MP_THREAD_GIL_EXIT();
    bool connected = connect_and_ask();
    if (connected && ESP_HOSTED_VERSION_VAL(version.major1, version.minor1, version.patch1) >= ESP_HOSTED_VERSION_VAL(2, 5, 2)) {
        // From this version on the C6 leaves its Bluetooth controller off until it is told. Both calls fail when it is
        // on already; when it cannot be switched on, NimBLE's start times out.
        esp_hosted_bt_controller_init();
        esp_hosted_bt_controller_enable();
    }
    MP_THREAD_GIL_ENTER();
    return connected ? 0 : MP_EIO;
}

// version() -> (major, minor, patch) of the C6's firmware, (0, 0, 0) when it is older than 1.0.0. OSError when the C6
// does not answer.
static mp_obj_t makerblocks_c6_version(void) {
    MP_THREAD_GIL_EXIT();
    bool connected = connect_and_ask();
    MP_THREAD_GIL_ENTER();
    if (!connected) {
        mp_raise_OSError(MP_EIO);
    }
    mp_obj_t t[3] = {mp_obj_new_int(version.major1), mp_obj_new_int(version.minor1), mp_obj_new_int(version.patch1)};
    return mp_obj_new_tuple(3, t);
}
static MP_DEFINE_CONST_FUN_OBJ_0(makerblocks_c6_version_obj, makerblocks_c6_version);

// On import. The SD card's slot and the C6 are on one SDMMC controller; letting go of the card then logs an error, since
// the controller stays in use, and that is right.
static mp_obj_t makerblocks_c6___init__(void) {
    esp_log_level_set("SD_HOST", ESP_LOG_NONE);
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_0(makerblocks_c6___init___obj, makerblocks_c6___init__);

static const mp_rom_map_elem_t makerblocks_c6_globals_table[] = {
    { MP_ROM_QSTR(MP_QSTR___name__), MP_ROM_QSTR(MP_QSTR_makerblocks_c6) },
    { MP_ROM_QSTR(MP_QSTR___init__), MP_ROM_PTR(&makerblocks_c6___init___obj) },
    { MP_ROM_QSTR(MP_QSTR_version), MP_ROM_PTR(&makerblocks_c6_version_obj) },
};
static MP_DEFINE_CONST_DICT(makerblocks_c6_globals, makerblocks_c6_globals_table);

const mp_obj_module_t makerblocks_c6_module = {
    .base = { &mp_type_module },
    .globals = (mp_obj_dict_t *)&makerblocks_c6_globals,
};
MP_REGISTER_MODULE(MP_QSTR_makerblocks_c6, makerblocks_c6_module);
