// MakerBlocks ESP32 firmware: the native .mpy relocation ops of the function table, and the `makerblocks_abi` module
// (ABI, COUNT, ARCH). See makerblocks_abi.h.
//
// SPDX-License-Identifier: MIT
#include "py/runtime.h"
#include "makerblocks_abi.h"

// Not while the qstrs are collected: that pass runs the preprocessor without the compiler's -mabi.
#if !defined(NO_QSTR) && MAKERBLOCKS_ABI_NUMBER != MAKERBLOCKS_ESP_ABI
#error "function-table.txt's @abi (plus 1000 with the hardware float ABI) differs from the board's MAKERBLOCKS_ESP_ABI (mpconfigboard.h, os.uname().machine)"
#endif

bool makerblocks_native_reloc(unsigned int op, size_t arg, uintptr_t *dest) {
    if (op == MAKERBLOCKS_RELOC_ABI) {
        if (arg != MAKERBLOCKS_ABI_NUMBER) {
            mp_raise_msg_varg(&mp_type_ImportError,
                MP_ERROR_TEXT("module is for MakerBlocks ESP ABI %u, this firmware has ABI %u"),
                (unsigned int)arg, (unsigned int)MAKERBLOCKS_ABI_NUMBER);
        }
        return false;
    }
    if (op != MAKERBLOCKS_RELOC_ENTRY) {
        mp_raise_msg_varg(&mp_type_ImportError, MP_ERROR_TEXT("unknown .mpy relocation %u"), op);
    }
    if (arg >= makerblocks_table.count) {
        mp_raise_msg_varg(&mp_type_ImportError,
            MP_ERROR_TEXT("module needs firmware entry %u, this firmware has %u: update it"),
            (unsigned int)arg, (unsigned int)makerblocks_table.count);
    }
    *dest = (uintptr_t)makerblocks_table.entries[arg];
    return true;
}

static const mp_rom_map_elem_t makerblocks_abi_module_globals_table[] = {
    { MP_ROM_QSTR(MP_QSTR___name__), MP_ROM_QSTR(MP_QSTR_makerblocks_abi) },
    { MP_ROM_QSTR(MP_QSTR_ABI), MP_ROM_INT(MAKERBLOCKS_ABI_NUMBER) },
    { MP_ROM_QSTR(MP_QSTR_COUNT), MP_ROM_INT(MAKERBLOCKS_TABLE_COUNT) },
    #if CONFIG_IDF_TARGET_ARCH_RISCV
    { MP_ROM_QSTR(MP_QSTR_ARCH), MP_ROM_QSTR(MP_QSTR_rv32imc) },
    #else
    { MP_ROM_QSTR(MP_QSTR_ARCH), MP_ROM_QSTR(MP_QSTR_xtensawin) },
    #endif
};
static MP_DEFINE_CONST_DICT(makerblocks_abi_module_globals, makerblocks_abi_module_globals_table);

const mp_obj_module_t makerblocks_abi_module = {
    .base = { &mp_type_module },
    .globals = (mp_obj_dict_t *)&makerblocks_abi_module_globals,
};

MP_REGISTER_MODULE(MP_QSTR_makerblocks_abi, makerblocks_abi_module);
