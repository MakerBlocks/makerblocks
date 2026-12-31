// The Bluetooth sound adapter's parts. SPDX-License-Identifier: MIT
#pragma once
#include <stdbool.h>
#include <stddef.h>
#include <stdint.h>

// main.c: a line of text to whoever gives the commands (USB and the other board), without its line end
void say(const char *format, ...) __attribute__((format(printf, 1, 2)));

// bluetooth.c
void bluetooth_start(void);
void bluetooth_find(int seconds);
void bluetooth_stop_finding(void);
void bluetooth_connect(const char *who); // a number of the list, a name or its start, or "": the last one paired
void bluetooth_disconnect(void);
void bluetooth_forget(const char *who); // as above, or "all"
void bluetooth_known(void);
void bluetooth_volume(int percent);
void bluetooth_state(void);
bool bluetooth_connected(void);
bool bluetooth_busy(void); // searches or connects

// sound.c: 44100 Hz, 16 bits, two channels
void sound_fill(int16_t *out, size_t frames);
bool sound_play(const char *what); // "melody", "tune", "tone [Hz] [ms]", "off"; false: not understood
void sound_gain(int percent);      // for a headset that cannot change its own volume
void sound_connected(bool yes);
uint32_t sound_asked(void); // frames played so far: 44100 a second while connected

// wire.c: the other board's sound (I2S; it gives the clock)
void wire_start(void);
void wire_test(int rate); // sends itself a 440 Hz tone at this speed over the same pins; 0: stop
void wire_look(void);     // says what comes in
