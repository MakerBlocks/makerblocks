// `@micropython.viper` code without a native emitter: it is compiled to bytecode (simulator.patch), and what viper has beside
// Python are functions here (mpconfigvariant.h puts them among the built-in ones). ptr8, ptr16 and ptr32 look at the memory of an
// object, or at an address, as numbers of that size.
#include <stdint.h>
#include "py/objarray.h"
#include "py/runtime.h"

static mp_obj_t look(mp_obj_t from, byte typecode, size_t size) {
    byte *at;
    size_t length;
    if (mp_obj_is_int(from)) {
        at = (byte *)(uintptr_t)mp_obj_get_int_truncated(from);
        length = 0x7fffffff;
    } else {
        mp_buffer_info_t buffer;
        mp_get_buffer_raise(from, &buffer, MP_BUFFER_READ);
        at = buffer.buf;
        length = buffer.len;
    }
    return mp_obj_new_memoryview(typecode | MP_OBJ_ARRAY_TYPECODE_FLAG_RW, length / size, at);
}

static mp_obj_t sim_ptr8(mp_obj_t from) {
    return look(from, 'B', 1);
}
MP_DEFINE_CONST_FUN_OBJ_1(sim_ptr8_obj, sim_ptr8);

static mp_obj_t sim_ptr16(mp_obj_t from) {
    return look(from, 'H', 2);
}
MP_DEFINE_CONST_FUN_OBJ_1(sim_ptr16_obj, sim_ptr16);

static mp_obj_t sim_ptr32(mp_obj_t from) {
    return look(from, 'i', 4);
}
MP_DEFINE_CONST_FUN_OBJ_1(sim_ptr32_obj, sim_ptr32);

static mp_obj_t sim_uint(mp_obj_t from) {
    return mp_obj_new_int_from_uint((uint32_t)mp_obj_get_int_truncated(from));
}
MP_DEFINE_CONST_FUN_OBJ_1(sim_uint_obj, sim_uint);
