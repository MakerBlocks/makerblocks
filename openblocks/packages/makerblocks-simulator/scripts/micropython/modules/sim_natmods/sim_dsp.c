// makerblocks_dsp, from the source of the boards' native module.
#include "natmod.h"
#include "dsp/dsp.c"

static const mp_rom_map_elem_t dsp_globals_table[] = {
    { MP_ROM_QSTR(MP_QSTR___name__), MP_ROM_QSTR(MP_QSTR_makerblocks_dsp) },
    { MP_ROM_QSTR(MP_QSTR_gain), MP_ROM_PTR(&gain_obj) },
    { MP_ROM_QSTR(MP_QSTR_mix), MP_ROM_PTR(&mix_obj) },
    { MP_ROM_QSTR(MP_QSTR_level), MP_ROM_PTR(&level_obj) },
    { MP_ROM_QSTR(MP_QSTR_filter), MP_ROM_PTR(&filter_obj) },
    { MP_ROM_QSTR(MP_QSTR_echo), MP_ROM_PTR(&echo_obj) },
    { MP_ROM_QSTR(MP_QSTR_robot), MP_ROM_PTR(&robot_obj) },
    { MP_ROM_QSTR(MP_QSTR_limit), MP_ROM_PTR(&limit_obj) },
    { MP_ROM_QSTR(MP_QSTR_gate), MP_ROM_PTR(&gate_obj) },
    { MP_ROM_QSTR(MP_QSTR_resample), MP_ROM_PTR(&resample_obj) },
    { MP_ROM_QSTR(MP_QSTR_one), MP_ROM_PTR(&one_obj) },
    { MP_ROM_QSTR(MP_QSTR_two), MP_ROM_PTR(&two_obj) },
    { MP_ROM_QSTR(MP_QSTR_from32), MP_ROM_PTR(&from32_obj) },
    { MP_ROM_QSTR(MP_QSTR_pitch), MP_ROM_PTR(&pitch_obj) },
    { MP_ROM_QSTR(MP_QSTR_adpcm), MP_ROM_PTR(&adpcm_obj) },
};
static MP_DEFINE_CONST_DICT(dsp_globals, dsp_globals_table);

const mp_obj_module_t sim_dsp_module = {
    .base = { &mp_type_module },
    .globals = (mp_obj_dict_t *)&dsp_globals,
};
MP_REGISTER_MODULE(MP_QSTR_makerblocks_dsp, sim_dsp_module);
