# makerblocks_microbit: the micro:bit's LED matrix and buttons for MakeCode extension modules on the Waveshare
# ESP32-P4-WIFI6-DEV-KIT. The firmware's CODAL-shaped runtime (cmodules/makerblocks_codal: makerblocks_display.cpp,
# makerblocks_buttons.c) calls these. With a panel on the DISPLAY connector they are the ones of the boards with a
# screen (makerblocks_microbit_screen, modules-common/makerblocks_microbit.py). Without one nothing is drawn, a
# machine.Timer steps CODAL's animations, and only button A (BOOT, GPIO35) exists.
#
# SPDX-License-Identifier: MIT
import machine
import makerblocks

LOOP_MS = 40  # LVGL's 25 Hz loop

_screen = None  # makerblocks_microbit_screen, False without a panel, None until something asks
_timer = None


def _find():
    global _screen
    if _screen is None:
        try:
            makerblocks.screen()
            import makerblocks_microbit_screen

            _screen = makerblocks_microbit_screen
        except RuntimeError:
            _screen = False
    return _screen


def start_matrix(tick, shown=True):
    """Draw the grid and call tick() every LOOP_MS until the program ends."""
    global _timer
    if _find():
        _screen.start_matrix(tick, shown)
    elif _timer is None:
        _timer = machine.Timer(-1)
        _timer.init(mode=machine.Timer.PERIODIC, period=LOOP_MS, callback=lambda t: tick())


def draw_matrix(levels):
    if _screen:
        _screen.draw_matrix(levels)


def show_matrix(shown):
    if _screen:
        _screen.show_matrix(shown)


def touched():
    return _screen.touched() if _screen else False


def buttons(touch_input):
    """(A, B, logo) for the firmware: a GPIO, -1 (not on this board) or -2 (the touch screen)."""
    if _find():
        return _screen.buttons(touch_input)
    return (makerblocks.BUTTON_GPIO, -1, -1)
