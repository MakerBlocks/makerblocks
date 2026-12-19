// MakerBlocks ESP32 firmware: between the micro:bit's display and buttons for MakeCode extension modules
// (makerblocks_display.cpp, makerblocks_buttons.c) and MicroPython (makerblocks_codal.c, which calls makerblocks_microbit.py).
//
// SPDX-License-Identifier: MIT
#ifndef MAKERBLOCKS_DISPLAY_H
#define MAKERBLOCKS_DISPLAY_H

#include <stdint.h>

#ifdef __cplusplus
extern "C" {
#endif

// The LED grid on the screen (makerblocks_microbit.py): shown (or made hidden) from now on, with an LVGL timer calling
// makerblocks_display_tick() in the loop that draws the screen; the 25 LEDs' levels (0..255, row by row); hidden or
// shown again.
void makerblocks_matrix_start(int shown);
void makerblocks_matrix_draw(const uint8_t *levels);
void makerblocks_matrix_enable(int shown);
void makerblocks_display_tick(void);
void makerblocks_display_soft_reset(void);

// The board's buttons for CODAL (makerblocks_microbit.buttons()): A's and B's GPIO (active low, pulled up), or
// MAKERBLOCKS_BUTTON_TOUCH for the touch screen, or MAKERBLOCKS_BUTTON_NONE; the logo is the touch screen or none.
#define MAKERBLOCKS_BUTTON_NONE (-1)
#define MAKERBLOCKS_BUTTON_TOUCH (-2)
typedef struct {
    int a, b, logo;
} makerblocks_board_buttons_t;
void makerblocks_board_buttons(makerblocks_board_buttons_t *buttons);
// The touch screen, from MicroPython's thread (an LVGL timer of makerblocks_microbit.py): pressed or not.
void makerblocks_buttons_touch(int pressed);
// One poll of every button (the 6 ms timer).
void makerblocks_buttons_poll(void);
// A listener for this source: the board's buttons start polling for one of theirs, and for DEVICE_ID_BUTTON_AB A
// and B leave their clicks to A+B, as on the micro:bit.
void makerblocks_buttons_listened(int id);
void makerblocks_buttons_soft_reset(void);
// The poll timer: started with the first button, stopped at a soft reset.
void makerblocks_buttons_timer(int on);
// A GPIO's level, and a pin button's GPIO set up as an input with that pull (0 none, 1 down, 2 up).
int makerblocks_gpio_level(int gpio);
void makerblocks_gpio_input(int gpio, int pull);

#ifdef __cplusplus
}
#endif

#endif // MAKERBLOCKS_DISPLAY_H
