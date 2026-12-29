// MicroPython for the simulator: all features, and a look at the clock now and then while the program runs.
#define MICROPY_CONFIG_ROM_LEVEL (MICROPY_CONFIG_ROM_LEVEL_FULL_FEATURES)
#define MICROPY_VARIANT_ENABLE_JS_HOOK (1)
#define MICROPY_FLOAT_IMPL (MICROPY_FLOAT_IMPL_FLOAT) // the boards' floats are single precision
// FAT as on the ESP32, but without a clock for the times of files
#define MICROPY_FATFS_ENABLE_LFN (1)
#define MICROPY_FATFS_RPATH (2)
#define MICROPY_FATFS_MAX_SS (4096)
#define MICROPY_FATFS_LFN_CODE_PAGE 437
#define MICROPY_FATFS_NORTC (1)
// What viper code has beside Python (modules/sim_viper)
extern const struct _mp_obj_fun_builtin_fixed_t sim_ptr8_obj, sim_ptr16_obj, sim_ptr32_obj, sim_uint_obj;
#define MICROPY_PORT_EXTRA_BUILTINS \
    { MP_ROM_QSTR(MP_QSTR_ptr8), MP_ROM_PTR(&sim_ptr8_obj) }, \
    { MP_ROM_QSTR(MP_QSTR_ptr16), MP_ROM_PTR(&sim_ptr16_obj) }, \
    { MP_ROM_QSTR(MP_QSTR_ptr32), MP_ROM_PTR(&sim_ptr32_obj) }, \
    { MP_ROM_QSTR(MP_QSTR_uint), MP_ROM_PTR(&sim_uint_obj) },
