// Lets the source of a native module be part of the interpreter: in place of MicroPython's py/dynruntime.h.
#define MICROPY_INCLUDED_PY_DYNRUNTIME_H
#include <string.h>
#include "py/objfun.h"
#include "py/runtime.h"

#pragma GCC diagnostic ignored "-Wunused-function"
#pragma GCC diagnostic ignored "-Wundefined-internal"
#pragma GCC diagnostic ignored "-Wsign-compare"
#pragma GCC diagnostic ignored "-Wunused-parameter"
#pragma GCC diagnostic ignored "-Wdouble-promotion"

static const struct {
    void *(*memmove_)(void *, const void *, size_t);
    void *(*memset_)(void *, int, size_t);
} mp_fun_table = {memmove, memset};

// The module's own ones are for the boards, where it has no C library.
#define memcpy natmod_memcpy
#define memmove natmod_memmove
#define memset natmod_memset
static void *natmod_memcpy(void *, const void *, size_t);
static void *natmod_memmove(void *, const void *, size_t);
static void *natmod_memset(void *, int, size_t);

// Its table of names is in the file that includes it.
#define MP_DYNRUNTIME_INIT_ENTRY
#define MP_DYNRUNTIME_INIT_EXIT return mp_const_none;
#define mp_store_global(name, object) (void)(object)
#define mpy_init static __attribute__((unused)) natmod_init
