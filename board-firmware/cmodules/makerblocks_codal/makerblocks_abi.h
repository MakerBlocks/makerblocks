// MakerBlocks ESP32 firmware: the function table and the native .mpy relocations that use it (the same design as the
// MakerBlocks micro:bit firmware, tools/makecode-import/firmware/makerblocks/makerblocks_abi.h).
//
// A native module (a MakeCode extension's C++ built by @makerblocks/native-build) never holds a firmware address. Each
// firmware symbol it uses is an entry of this table, found by its index: the table is append-only
// (function-table.txt next to this file), so a module keeps loading on every later firmware with the same ABI. The
// ESP32 boards have a table of their own ("MakerBlocks ESP ABI", in os.uname().machine), with the same entries on the
// boards; a module is built per board for its architecture (rv32imc for the C3 and the P4, xtensawin for the S3
// boards) and calling convention (MAKERBLOCKS_ABI_NUMBER).
//
// Relocation ops, read by mp_native_relocate (py/persistentcode.c, patch 0007) from a module's relocation stream,
// beyond MicroPython 1.29's ops 0-8 and 9+n (entry n of mp_fun_table):
//   op 125  uint abi    the ABI the module was built for; another ABI raises ImportError
//   op 126  uint index  add entry `index` of the table; an index past the end raises ImportError
// As in MicroPython, the byte is op << 1, plus 1 when a new location follows it.
#ifndef MAKERBLOCKS_ABI_H
#define MAKERBLOCKS_ABI_H

#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

#include "makerblocks_table.h"

// The ABI number modules and boards name: the function table's (@abi), plus 1000 where calls pass floating point
// numbers in FPU registers (RISC-V's ilp32f, the ESP32-P4). The table is the same, but a module built for the other
// convention would hand over and read garbage, and MicroPython names both architectures rv32imc.
#if defined(__riscv_float_abi_single)
#define MAKERBLOCKS_ABI_NUMBER (MAKERBLOCKS_ABI + 1000)
#else
#define MAKERBLOCKS_ABI_NUMBER (MAKERBLOCKS_ABI)
#endif

// "MBFT", in a little-endian word: tools find the table in an image by it.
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

// Handles a MakerBlocks op of the relocation stream. Returns true with the address to add in *dest, or false when the
// op adjusts nothing (the ABI check); raises ImportError on a bad op or value.
bool makerblocks_native_reloc(unsigned int op, size_t arg, uintptr_t *dest);

// ports/esp32/main.c calls it at a soft reset (makerblocks_codal.c).
void makerblocks_codal_soft_reset(void);

#endif // MAKERBLOCKS_ABI_H
