// MakerBlocks micro:bit firmware: MakeCode's runtime helpers for C++ extension modules, the C
// interface between their two halves.
//
// makerblocks_pxt.cpp (C++, compiled against MakeCode's own pxt.h) defines the MakeCode functions
// an extension calls (pxt::mkString, pxt::mkBuffer, pxt::registerWithDal, the runAction entry of
// pxt::bytecode, ...) and owns the layout of MakeCode's objects. makerblocks_pxtmp.c (C, compiled
// against MicroPython) turns them into Python objects and back, keeps them alive for MicroPython's
// garbage collector, and runs Python callables for MakeCode's Actions through mp_sched_schedule.
//
// How MakeCode values map to Python:
//   number (tagged int or BoxedNumber)  <-> int or float
//   String (BoxedString, ASCII layout)   <-> str (copied; UTF-8 bytes)
//   Buffer (BoxedBuffer)                 <-> bytes, bytearray or memoryview in, bytearray out
//                                            (copied; a bytearray argument gets the changes back)
//   Action                               <-> any Python callable (the object itself)
//   true/false, undefined/null           <-> True/False, None
#ifndef MAKERBLOCKS_PXTRT_H
#define MAKERBLOCKS_PXTRT_H

#include <stddef.h>

#ifdef __cplusplus
extern "C" {
#endif

// What a MakeCode value (TValue) is, for makerblocks_pxt_kind.
enum {
    MAKERBLOCKS_PXT_UNDEFINED, // undefined or null
    MAKERBLOCKS_PXT_FALSE,
    MAKERBLOCKS_PXT_TRUE,
    MAKERBLOCKS_PXT_INT,       // *num holds it
    MAKERBLOCKS_PXT_NUMBER,    // a boxed number; *num holds it
    MAKERBLOCKS_PXT_STRING,    // *data, *len
    MAKERBLOCKS_PXT_BUFFER,    // *data, *len
    MAKERBLOCKS_PXT_OTHER,     // not a MakeCode object: a Python object (an Action, for one)
};

// What a Python argument is turned into, for makerblocks_pxt_from_mp (the generated glue's types).
enum {
    MAKERBLOCKS_ARG_ANY,       // TValue
    MAKERBLOCKS_ARG_STRING,    // String
    MAKERBLOCKS_ARG_BUFFER,    // Buffer
    MAKERBLOCKS_ARG_ACTION,    // Action
    MAKERBLOCKS_ARG_NUMBER,    // TNumber
};

// makerblocks_pxt.cpp
int makerblocks_pxt_kind(void *v, const void **data, size_t *len, double *num);
void *makerblocks_pxt_new_string(const char *data, size_t len);
void *makerblocks_pxt_new_buffer(const void *data, size_t len);
void *makerblocks_pxt_new_number(double num);
void *makerblocks_pxt_new_bool(int b);
void makerblocks_pxt_set_last_event(int source, int value);
void makerblocks_pxt_boot(void);

// makerblocks_pxtmp.c
void *makerblocks_mp_alloc(size_t size);
void *makerblocks_pxt_run_action(void *action, void *a0, void *a1, void *a2, int direct);
void makerblocks_pxt_bind(int source, int value, void *action);
void makerblocks_pxt_event(int source, int value);
void makerblocks_pxt_keep(void *ptr, int keep);
double makerblocks_mp_to_double(void *obj);
int makerblocks_mp_is_callable(void *obj);
void *makerblocks_pxt_to_string(void *v);
void makerblocks_pxt_deinit(void);
// The generated glue's conversions (function table entries).
void *makerblocks_pxt_to_mp(void *v);
void *makerblocks_pxt_from_mp(void *obj, int kind);
void makerblocks_pxt_buffer_back(void *obj, void *buffer);

#ifdef __cplusplus
}
#endif

#endif // MAKERBLOCKS_PXTRT_H
