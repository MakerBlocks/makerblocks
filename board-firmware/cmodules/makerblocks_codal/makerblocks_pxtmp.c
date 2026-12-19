// MakerBlocks ESP32 firmware: the MicroPython half of MakeCode's runtime helpers (makerblocks_pxtrt.h), ported from the
// micro:bit firmware's (tools/makecode-import/firmware/makerblocks/makerblocks_pxtmp.c) to MicroPython 1.29. MakeCode
// values to Python objects and back, the roots that keep MakeCode objects and Actions alive for the garbage
// collector, and Actions run as Python callables.
//
// Module code only runs in MicroPython's threads (its own and the fibers, which hold the GIL), so an Action that
// MakeCode code calls runs at once and returns its result. An event handler's Action (registerWithDal) is queued and
// run by mp_sched_schedule, between two Python bytecodes, as MicroPython runs its own callbacks. An exception raised
// by a queued Action is printed, as CODAL's event handlers do with errors, and the next ones still run.
//
// SPDX-License-Identifier: MIT
#include <math.h>
#include <stdarg.h>
#include <stdio.h>
#include <string.h>

#include "py/bc.h"
#include "py/mphal.h"
#include "py/objfun.h"
#include "py/objlist.h"
#include "py/objstr.h"
#include "py/runtime.h"
#include "makerblocks_pxtrt.h"

MP_REGISTER_ROOT_POINTER(struct _makerblocks_pxt_state_t *makerblocks_pxt);

#define MAKERBLOCKS_BINDINGS (16)
#define MAKERBLOCKS_PENDING (8)

typedef struct _makerblocks_pxt_state_t {
    // registerWithDal: one Action per (source, value)
    struct {
        mp_int_t source, value;
        mp_obj_t action;
    } bind[MAKERBLOCKS_BINDINGS];
    // Actions waiting to run; source < 0 when not from an event
    struct {
        mp_obj_t action;
        void *arg[3];
        mp_int_t source, value;
        uint64_t timestamp;
    } pending[MAKERBLOCKS_PENDING];
    volatile uint8_t head, count, scheduled;
    // registerGCPtr's pointers and the Actions handed to extensions
    mp_obj_t keep;
} makerblocks_pxt_state_t;

// Created on first use from MicroPython; dropped before the heap is reset (soft reboot).
#define STATE ((makerblocks_pxt_state_t *)MP_STATE_PORT(makerblocks_pxt))

static makerblocks_pxt_state_t *state(void) {
    if (!STATE) {
        makerblocks_pxt_state_t *s = m_new0(makerblocks_pxt_state_t, 1);
        s->keep = mp_obj_new_list(0, NULL);
        MP_STATE_PORT(makerblocks_pxt) = s;
    }
    return STATE;
}

void makerblocks_pxt_deinit(void) {
    MP_STATE_PORT(makerblocks_pxt) = NULL;
}

void *makerblocks_mp_alloc(size_t size) {
    return m_malloc(size);
}

void makerblocks_pxt_keep(void *ptr, int keep) {
    if (!ptr) {
        return;
    }
    mp_obj_list_t *list = MP_OBJ_TO_PTR(state()->keep);
    for (size_t i = 0; i < list->len; i++) {
        if (list->items[i] == ptr) {
            if (!keep) {
                mp_obj_list_remove(state()->keep, ptr);
            }
            return;
        }
    }
    if (keep) {
        mp_obj_list_append(state()->keep, ptr);
    }
}

double makerblocks_mp_to_double(void *obj) {
    return mp_obj_get_float(obj);
}

int makerblocks_mp_is_callable(void *obj) {
    return mp_obj_is_callable(obj);
}

// MakeCode value -> Python object.
void *makerblocks_pxt_to_mp(void *v) {
    const void *data = NULL;
    size_t len = 0;
    double num = 0;
    switch (makerblocks_pxt_kind(v, &data, &len, &num)) {
        case MAKERBLOCKS_PXT_UNDEFINED:
            return mp_const_none;
        case MAKERBLOCKS_PXT_FALSE:
            return mp_const_false;
        case MAKERBLOCKS_PXT_TRUE:
            return mp_const_true;
        case MAKERBLOCKS_PXT_INT:
            return mp_obj_new_int((mp_int_t)num);
        case MAKERBLOCKS_PXT_NUMBER:
            if (num == floor(num) && num >= -2147483648.0 && num <= 2147483647.0) {
                return mp_obj_new_int((mp_int_t)num);
            }
            return mp_obj_new_float((mp_float_t)num);
        case MAKERBLOCKS_PXT_STRING:
            return mp_obj_new_str(data, len);
        case MAKERBLOCKS_PXT_BUFFER:
            return mp_obj_new_bytearray(len, (void *)data);
        case MAKERBLOCKS_PXT_ARRAY: {
            // the items are read again after each conversion: converting one allocates, which may run the collector
            mp_obj_t list = mp_obj_new_list(0, NULL);
            for (size_t i = 0; i < len; i++) {
                makerblocks_pxt_kind(v, &data, &len, &num);
                if (i >= len) {
                    break;
                }
                mp_obj_list_append(list, makerblocks_pxt_to_mp(((void *const *)data)[i]));
            }
            return list;
        }
        default:
            return v;
    }
}

// Python object -> MakeCode value of the kind the C++ function takes.
void *makerblocks_pxt_from_mp(void *obj, int kind) {
    if (obj == mp_const_none) {
        return NULL;
    }
    switch (kind) {
        case MAKERBLOCKS_ARG_ACTION:
            if (!mp_obj_is_callable(obj)) {
                mp_raise_TypeError(MP_ERROR_TEXT("expected a function"));
            }
            // kept for good: an extension may store it where the collector does not look
            makerblocks_pxt_keep(obj, 1);
            return obj;
        case MAKERBLOCKS_ARG_STRING: {
            size_t len;
            const char *s = mp_obj_str_get_data(obj, &len);
            return makerblocks_pxt_new_string(s, len);
        }
        case MAKERBLOCKS_ARG_BUFFER: {
            mp_buffer_info_t info;
            mp_get_buffer_raise(obj, &info, MP_BUFFER_READ);
            return makerblocks_pxt_new_buffer(info.buf, info.len);
        }
        case MAKERBLOCKS_ARG_NUMBER:
            if (mp_obj_is_float(obj)) {
                return makerblocks_pxt_new_number(mp_obj_get_float(obj));
            }
            return makerblocks_pxt_new_number(mp_obj_get_int(obj));
        default:
            if (obj == mp_const_false || obj == mp_const_true) {
                return makerblocks_pxt_new_bool(obj == mp_const_true);
            }
            if (mp_obj_is_int(obj)) {
                return makerblocks_pxt_new_number(mp_obj_get_int(obj));
            }
            if (mp_obj_is_float(obj)) {
                return makerblocks_pxt_new_number(mp_obj_get_float(obj));
            }
            if (mp_obj_is_str(obj)) {
                return makerblocks_pxt_from_mp(obj, MAKERBLOCKS_ARG_STRING);
            }
            if (mp_obj_is_type(obj, &mp_type_bytes) || mp_obj_is_type(obj, &mp_type_bytearray)) {
                return makerblocks_pxt_from_mp(obj, MAKERBLOCKS_ARG_BUFFER);
            }
            return obj;
    }
}

// A list or tuple as a MakeCode array, each item converted as a TValue; None is an empty array (a C++ function may
// take the array by reference).
void *makerblocks_pxt_array_from_mp(void *obj) {
    void *array = makerblocks_pxt_new_array();
    if (obj == mp_const_none) {
        return array;
    }
    if (!mp_obj_is_type(obj, &mp_type_list) && !mp_obj_is_type(obj, &mp_type_tuple)) {
        mp_raise_TypeError(MP_ERROR_TEXT("expected a list"));
    }
    size_t len;
    mp_obj_t *items;
    mp_obj_get_array(obj, &len, &items);
    for (size_t i = 0; i < len; i++) {
        makerblocks_pxt_array_push(array, makerblocks_pxt_from_mp(items[i], MAKERBLOCKS_ARG_ANY));
    }
    return array;
}

// After the call: a list passed as an array gets the array's items, as the C++ code left them.
void makerblocks_pxt_array_back(void *obj, void *array) {
    if (!array || !mp_obj_is_type(obj, &mp_type_list)) {
        return;
    }
    mp_obj_t items = makerblocks_pxt_to_mp(array);
    if (!mp_obj_is_type(items, &mp_type_list)) {
        return;
    }
    size_t len;
    mp_obj_t *values;
    mp_obj_list_get(items, &len, &values);
    mp_obj_list_set_len(obj, 0);
    for (size_t i = 0; i < len; i++) {
        mp_obj_list_append(obj, values[i]);
    }
}

// After the call: a bytearray passed as a Buffer gets what the C++ code wrote into its copy.
void makerblocks_pxt_buffer_back(void *obj, void *buffer) {
    const void *data;
    size_t len;
    double num;
    if (buffer && mp_obj_is_type(obj, &mp_type_bytearray)
        && makerblocks_pxt_kind(buffer, &data, &len, &num) == MAKERBLOCKS_PXT_BUFFER) {
        mp_buffer_info_t info;
        mp_get_buffer_raise(obj, &info, MP_BUFFER_WRITE);
        memcpy(info.buf, data, len < info.len ? len : info.len);
    }
}

void *makerblocks_pxt_to_string(void *v) {
    mp_obj_t obj = makerblocks_pxt_to_mp(v);
    if (mp_obj_is_str(obj)) {
        return makerblocks_pxt_from_mp(obj, MAKERBLOCKS_ARG_STRING);
    }
    vstr_t vstr;
    mp_print_t print;
    vstr_init_print(&vstr, 16, &print);
    mp_obj_print_helper(&print, obj, PRINT_STR);
    void *s = makerblocks_pxt_new_string(vstr.buf, vstr.len);
    vstr_clear(&vstr);
    return s;
}

// The positional arguments a Python callable takes: (required, most); most is SIZE_MAX with *args.
// Bound methods and closures are told by their type's name: py/objboundmeth.c and objclosure.c
// keep their types and structures private (the structures are copied here).
typedef struct { mp_obj_base_t base; mp_obj_t meth; mp_obj_t self; } makerblocks_bound_meth_t;
typedef struct { mp_obj_base_t base; mp_obj_t fun; size_t n_closed; mp_obj_t closed[]; } makerblocks_closure_t;

static void arity(mp_obj_t f, size_t *required, size_t *most) {
    *required = 0;
    *most = SIZE_MAX;
    if (mp_obj_is_type(f, &mp_type_fun_bc)) {
        const byte *ip = ((mp_obj_fun_bc_t *)MP_OBJ_TO_PTR(f))->bytecode;
        MP_BC_PRELUDE_SIG_DECODE(ip);
        *required = n_pos_args - n_def_pos_args;
        if (!(scope_flags & MP_SCOPE_FLAG_VARARGS)) {
            *most = n_pos_args;
        }
    } else if (mp_obj_get_type(f)->name == MP_QSTR_bound_method) {
        arity(((makerblocks_bound_meth_t *)MP_OBJ_TO_PTR(f))->meth, required, most);
        *required -= *required > 0;
        *most -= *most > 0 && *most != SIZE_MAX;
    } else if (mp_obj_get_type(f)->name == MP_QSTR_closure) {
        makerblocks_closure_t *c = MP_OBJ_TO_PTR(f);
        arity(c->fun, required, most);
        *required -= c->n_closed < *required ? c->n_closed : *required;
        if (*most != SIZE_MAX) {
            *most -= c->n_closed < *most ? c->n_closed : *most;
        }
    }
}

// Calls an Action as MakeCode does: missing arguments are undefined (None), extra ones dropped.
static mp_obj_t call_action(mp_obj_t action, void *const *arg) {
    size_t given = 3;
    while (given > 0 && arg[given - 1] == NULL) {
        given--;
    }
    size_t required, most;
    arity(action, &required, &most);
    size_t n = given < most ? given : most;
    if (n < required) {
        n = required < 3 ? required : 3;
    }
    mp_obj_t args[3];
    for (size_t i = 0; i < n; i++) {
        args[i] = makerblocks_pxt_to_mp(arg[i]);
    }
    return mp_call_function_n_kw(action, n, 0, args);
}

static mp_obj_t makerblocks_pxt_run_pending(mp_obj_t unused) {
    (void)unused;
    makerblocks_pxt_state_t *s = STATE;
    while (s) {
        mp_uint_t irq = MICROPY_BEGIN_ATOMIC_SECTION();
        if (s->count == 0) {
            s->scheduled = 0;
            MICROPY_END_ATOMIC_SECTION(irq);
            break;
        }
        mp_obj_t action = s->pending[s->head].action;
        void *arg[3] = {s->pending[s->head].arg[0], s->pending[s->head].arg[1], s->pending[s->head].arg[2]};
        mp_int_t source = s->pending[s->head].source, value = s->pending[s->head].value;
        uint64_t timestamp = s->pending[s->head].timestamp;
        s->pending[s->head].action = MP_OBJ_NULL;
        s->head = (s->head + 1) % MAKERBLOCKS_PENDING;
        s->count--;
        MICROPY_END_ATOMIC_SECTION(irq);
        if (source >= 0) {
            makerblocks_pxt_set_last_event(source, value, timestamp);
        }
        nlr_buf_t nlr;
        if (nlr_push(&nlr) == 0) {
            call_action(action, arg);
            nlr_pop();
        } else {
            mp_obj_print_exception(&mp_plat_print, MP_OBJ_FROM_PTR(nlr.ret_val));
        }
        s = STATE;
    }
    return mp_const_none;
}
static MP_DEFINE_CONST_FUN_OBJ_1(makerblocks_pxt_run_pending_obj, makerblocks_pxt_run_pending);

// From any context, an interrupt included: no allocation.
static void queue(mp_obj_t action, void *a0, void *a1, void *a2, mp_int_t source, mp_int_t value, uint64_t timestamp) {
    makerblocks_pxt_state_t *s = STATE;
    if (!s || !action) {
        return;
    }
    mp_uint_t irq = MICROPY_BEGIN_ATOMIC_SECTION();
    if (s->count == MAKERBLOCKS_PENDING) {
        MICROPY_END_ATOMIC_SECTION(irq); // full: dropped, as CODAL drops an event for a busy listener
        return;
    }
    int i = (s->head + s->count) % MAKERBLOCKS_PENDING;
    s->pending[i].action = action;
    s->pending[i].arg[0] = a0;
    s->pending[i].arg[1] = a1;
    s->pending[i].arg[2] = a2;
    s->pending[i].source = source;
    s->pending[i].value = value;
    s->pending[i].timestamp = timestamp;
    s->count++;
    bool schedule = !s->scheduled;
    s->scheduled = 1;
    MICROPY_END_ATOMIC_SECTION(irq);
    if (schedule && !mp_sched_schedule(MP_OBJ_FROM_PTR(&makerblocks_pxt_run_pending_obj), mp_const_none)) {
        s->scheduled = 0; // the scheduler is full: the next queued Action tries again
    }
}

void *makerblocks_pxt_run_action(void *action, void *a0, void *a1, void *a2, int direct) {
    if (action == NULL) {
        return NULL;
    }
    if (!direct) {
        queue(action, a0, a1, a2, -1, 0, 0);
        return NULL;
    }
    void *arg[3] = {a0, a1, a2};
    return makerblocks_pxt_from_mp(call_action(action, arg), MAKERBLOCKS_ARG_ANY);
}

void makerblocks_pxt_bind(int source, int value, void *action) {
    makerblocks_pxt_state_t *s = state();
    int free_slot = -1;
    for (int i = 0; i < MAKERBLOCKS_BINDINGS; i++) {
        if (s->bind[i].action && s->bind[i].source == source && s->bind[i].value == value) {
            s->bind[i].action = action; // NULL removes it
            return;
        }
        if (!s->bind[i].action && free_slot < 0) {
            free_slot = i;
        }
    }
    if (!action) {
        return;
    }
    if (free_slot < 0) {
        mp_raise_msg(&mp_type_RuntimeError, MP_ERROR_TEXT("too many event handlers"));
    }
    s->bind[free_slot].source = source;
    s->bind[free_slot].value = value;
    s->bind[free_slot].action = action;
}

// A CODAL event (DEVICE_EVT_ANY is 0): queue the Action of each binding it matches, with the
// event's value as its argument.
void makerblocks_pxt_event(int source, int value, uint64_t timestamp) {
    makerblocks_pxt_state_t *s = STATE;
    if (!s) {
        return;
    }
    for (int i = 0; i < MAKERBLOCKS_BINDINGS; i++) {
        mp_obj_t action = s->bind[i].action;
        if (action && (s->bind[i].source == source || s->bind[i].source == 0)
            && (s->bind[i].value == value || s->bind[i].value == 0)) {
            queue(action, (void *)(((uintptr_t)value << 1) | 1), NULL, NULL, source, value, timestamp);
        }
    }
}
