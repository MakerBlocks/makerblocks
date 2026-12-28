// MicroPython for the simulator: all features, and a look at the clock now and then while the program runs.
#define MICROPY_CONFIG_ROM_LEVEL (MICROPY_CONFIG_ROM_LEVEL_FULL_FEATURES)
#define MICROPY_VARIANT_ENABLE_JS_HOOK (1)
#define MICROPY_FLOAT_IMPL (MICROPY_FLOAT_IMPL_FLOAT) // the boards' floats are single precision
