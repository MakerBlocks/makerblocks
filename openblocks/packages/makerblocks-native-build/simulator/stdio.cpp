// The C library's printing goes to uBit.serial, as on the boards: the linker puts these in place of its functions (--wrap,
// make-simulator.ts), whose files also hold what vsnprintf is made of. A file of its own: only a module that prints has it.
// SPDX-License-Identifier: MIT
#include <stdarg.h>
#include <stdio.h>
#include <string.h>

#include "makerblocks_codal.h"

extern "C" {

int __wrap_vprintf(const char *format, va_list args) { return spcodal_serial_vprintf(format, args); }

int __wrap_printf(const char *format, ...) {
    va_list args;
    va_start(args, format);
    int n = spcodal_serial_vprintf(format, args);
    va_end(args);
    return n;
}

int __wrap_fprintf(FILE *, const char *format, ...) {
    va_list args;
    va_start(args, format);
    int n = spcodal_serial_vprintf(format, args);
    va_end(args);
    return n;
}

int __wrap_fputs(const char *text, FILE *) { return spcodal_serial_write((const uint8_t *)text, strlen(text)); }

int __wrap_puts(const char *text) {
    __wrap_fputs(text, NULL);
    return __wrap_fputs("\r\n", NULL);
}

int __wrap_fputc(int c, FILE *) {
    uint8_t byte = c;
    spcodal_serial_write(&byte, 1);
    return byte;
}

int __wrap_putchar(int c) { return __wrap_fputc(c, NULL); }

size_t __wrap_fwrite(const void *data, size_t size, size_t n, FILE *) {
    spcodal_serial_write((const uint8_t *)data, size * n);
    return n;
}
}
