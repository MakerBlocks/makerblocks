# makerblocks_microbit: the micro:bit's LED matrix and buttons for MakeCode extension modules on the Waveshare
# ESP32-P4-WIFI6-DEV-KIT. The firmware's CODAL-shaped runtime (cmodules/makerblocks_codal: makerblocks_display.cpp,
# makerblocks_buttons.c) calls these, as it calls modules-common/makerblocks_microbit.py on the boards with a screen.
#
# The LED matrix: nothing is drawn (a DSI screen is optional on this board); the 25 levels an extension sets are kept (CODAL reads
# its own copy) and dropped. CODAL's animations (scrolling text, ...) still need the firmware's tick, which the boards
# with a screen call from LVGL's loop: here a machine.Timer calls it every LOOP_MS from the first display call until
# the program ends (the ESP32 port stops every machine.Timer at a soft reset).
#
# The buttons: A is the BOOT button (makerblocks._CODAL_BUTTONS, GPIO35); there is no button B and no touch logo.
#
# SPDX-License-Identifier: MIT
import machine
import makerblocks

LOOP_MS = 40  # as the boards with a screen: LVGL's 25 Hz loop

_timer = None


def start_matrix(tick, shown=True):
    """No grid to draw: start calling tick() every LOOP_MS until the program ends."""
    global _timer
    if _timer is None:
        _timer = machine.Timer(-1)
        _timer.init(mode=machine.Timer.PERIODIC, period=LOOP_MS, callback=lambda t: tick())


def draw_matrix(levels):
    """The 25 LEDs' levels: no screen to show them on."""


def show_matrix(shown):
    """CODAL's display.disable() / enable(): nothing is shown either way."""


def touched():
    """No touch screen."""
    return False


def buttons(touch_input):
    """(A, B, logo) for the firmware: a GPIO or -1 (not on this board)."""
    gpios = getattr(makerblocks, "_CODAL_BUTTONS", ())
    a = gpios[0] if len(gpios) > 0 else -1
    b = gpios[1] if len(gpios) > 1 else -1
    return (a, b, -1)
