// makerblocks_mp3, from the source of the boards' native module.
#include "natmod.h"
#include "mp3/mp3.c"

static const mp_rom_map_elem_t mp3_globals_table[] = {
    { MP_ROM_QSTR(MP_QSTR___name__), MP_ROM_QSTR(MP_QSTR_makerblocks_mp3) },
    { MP_ROM_QSTR(MP_QSTR_decode), MP_ROM_PTR(&decode_obj) },
    { MP_ROM_QSTR(MP_QSTR_STATE), MP_ROM_INT(sizeof(mp3dec_t) + sizeof(mp3dec_scratch_t)) },
};
static MP_DEFINE_CONST_DICT(mp3_globals, mp3_globals_table);

const mp_obj_module_t sim_mp3_module = {
    .base = { &mp_type_module },
    .globals = (mp_obj_dict_t *)&mp3_globals,
};
MP_REGISTER_MODULE(MP_QSTR_makerblocks_mp3, sim_mp3_module);
