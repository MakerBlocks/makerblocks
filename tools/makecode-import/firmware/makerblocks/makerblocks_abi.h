// MakerBlocks micro:bit firmware: the function table and the native .mpy relocations that use it.
//
// A native module (a MakeCode extension's C++ built by @makerblocks/native-build) never holds a
// firmware address. Each firmware symbol it uses is an entry of this table, found by its index:
// the table is append-only (tools/makecode-import/firmware/function-table.txt), so a module keeps
// loading on every later firmware with the same ABI.
//
// Relocation ops, read by mp_native_relocate (py/persistentcode.c) from a module's relocation
// stream, beyond MicroPython 1.18's ops 0-6 and 7+n (entry n of mp_fun_table, 81 entries):
//   op 125  uint abi    the ABI the module was built for; another ABI raises ImportError
//   op 126  uint index  add entry `index` of the table; an index past the end raises ImportError
// As in MicroPython, the byte is op << 1, plus 1 when a new location follows it.
#ifndef MAKERBLOCKS_ABI_H
#define MAKERBLOCKS_ABI_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "makerblocks_table.h"

// "MBFT", in a little-endian word: tools find the table in a hex by it.
#define MAKERBLOCKS_TABLE_MAGIC (0x5446424D)

#define MAKERBLOCKS_RELOC_ABI (125)
#define MAKERBLOCKS_RELOC_ENTRY (126)

typedef struct _makerblocks_table_t {
    uint32_t magic;
    uint16_t abi;
    uint16_t count;
    const void *const *entries;
} makerblocks_table_t;

extern const makerblocks_table_t makerblocks_table;

// Handles a MakerBlocks op of the relocation stream. Returns true with the address to add in *dest,
// or false when the op adjusts nothing (the ABI check); raises ImportError on a bad op or value.
bool makerblocks_native_reloc(unsigned int op, size_t arg, uintptr_t *dest);

#endif // MAKERBLOCKS_ABI_H
