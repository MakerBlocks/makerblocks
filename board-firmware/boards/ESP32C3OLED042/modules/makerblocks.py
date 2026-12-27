name = "makerblocks"

# The block API of the ESP32-C3 board with a 0.42" OLED (ESP32-C3FH4: a 72x40 one-colour screen on I2C, SDA GPIO5 and SCL
# GPIO6, blue LED on GPIO8, BOOT button on GPIO9, header pads GPIO0-10, 20 and 21). The pads, the LED, the button and the
# parts that do not depend on the board are the SuperMini's (boards/MAKERGOC3SUPERMINI/modules/makerblocks.py), the
# drawing and the sprites the C3 MiniTV's; oled.py is the screen's driver.

# Global imports for most makerblocks blocks
# System/General imports
import os
import gc
import time
import utime

# HW Specific imports
import micropython
import machine

import random
import math

# Graphics imports
import lvgl as lv
import makerblocks_draw

makerblocks_draw.SWAP_GB = False  # one colour: oled.py lights a pixel by its brightness

import makerblocks_engines
import makerblocks_sound
import makerblocks_sprites

##############################################################################
##############################################################################
#
# API version (docs/design-packs-and-capabilities.md section 1)
#
# Semantic version of the block API exposed by this module. Bump rules: a new function or a new
# parameter (always with a default) bumps MINOR, a behaviour fix bumps PATCH, MAJOR never changes
# in normal operation (the API is append-only). tools/gen_api.py copies the value into api.json
# and makerblocks_api.py; generated programs start with require_api("<major>.<minor>").

API_VERSION = "1.12.0"


def _version_parts(text, what):
    parts = str(text).strip().split(".")
    if not 2 <= len(parts) <= 3 or not all(p.isdigit() for p in parts):
        raise ValueError("%s: expected MAJOR.MINOR[.PATCH], got %r" % (what, text))
    parts = [int(p) for p in parts]
    while len(parts) < 3:
        parts.append(0)
    return tuple(parts)


def api_version():
    """(major, minor, patch) of API_VERSION."""
    return _version_parts(API_VERSION, "API_VERSION")


def require_api(spec):
    """Check that this board's API satisfies spec ("1.2" or "1.2.0"): same major and at least the
    requested minor.patch. Returns True, or raises RuntimeError with a message for the user."""
    need = _version_parts(spec, "require_api")
    have = api_version()
    if have[0] == need[0] and have[1:] >= need[1:]:
        return True
    n = len(str(spec).strip().split("."))
    need_text = ".".join(str(x) for x in need[:n])
    have_text = ".".join(str(x) for x in have[:n])
    if have[0] > need[0]:
        raise RuntimeError("This program needs firmware API %s, this board has %s: "
                           "regenerate the program for this board" % (need_text, have_text))
    raise RuntimeError("This program needs firmware API %s, this board has %s: "
                       "update the firmware from the editor" % (need_text, have_text))


##############################################################################
##############################################################################
#
# System initialization
#

def board_setup():
    # As on the other boards: a soft reset leaves LVGL initialised, so force a hard reset
    if machine.reset_cause() == machine.SOFT_RESET:
        machine.reset()
    init_display()
    button_setup_event_handler()
    set_led(0)


##############################################################################
##############################################################################
#
# Timer/sleep related functions
#

# Timers in use for various tasks
timer1 = machine.Timer(-1)
timer2 = machine.Timer(-1)
timer3 = machine.Timer(-1)
timer4 = machine.Timer(-1)
timer5 = machine.Timer(-1)

# Expects gloabal timers 1..5
def set_timer( timer = 1, _period = 5000, callback_fn = None):
    # Create a one-shot timer that triggers after 5000 milliseconds (5 seconds)
    if timer == 1:
        timer1.init(mode=machine.Timer.ONE_SHOT, period=_px(_period), callback=callback_fn)
    elif timer == 2:
        timer2.init(mode=machine.Timer.ONE_SHOT, period=_px(_period), callback=callback_fn)
    elif timer == 3:
        timer3.init(mode=machine.Timer.ONE_SHOT, period=_px(_period), callback=callback_fn)
    elif timer == 4:
        timer4.init(mode=machine.Timer.ONE_SHOT, period=_px(_period), callback=callback_fn)
    elif timer == 5:
        timer5.init(mode=machine.Timer.ONE_SHOT, period=_px(_period), callback=callback_fn)

def _px(v):
    """LVGL sizes/positions and machine periods are integers; block arithmetic such as (90 / 2) yields floats."""
    return int(round(v))


def sleep( ms ):
    time.sleep_ms( _px(ms) )


##############################################################################
##############################################################################
#
# Display related functions (docs/design-display-drawing.md)
#
# One full-screen canvas per screen: every drawing block paints into it through makerblocks_draw
# (framebuf in C, or LVGL's draw API through a canvas layer) and creates no LVGL object, so a
# program that redraws forever keeps a flat heap. The Canvas is held here so the garbage collector
# never frees the buffer LVGL points at. The 25 Hz LVGL event loop refreshes the panel.

SCREEN_WIDTH = 72
SCREEN_HEIGHT = 40
_SCREEN_MONO = True  # one colour: a pixel is lit or not (makerblocks_microbit.py)

# The screen's I2C bus. Both wires are on header pads too, with 4.7K pull-ups on the board: other I2C devices share the bus
# as I2C #1.
OLED_SDA = 5
OLED_SCL = 6
OLED_FREQ = 400_000

_canvas = None
_display = None
_own_i2c = None


def _screen_i2c():
    """The board's own I2C bus: one object for the screen and for the devices that share it (I2C #1)."""
    global _own_i2c
    if _own_i2c is None:
        _own_i2c = machine.I2C(0, scl=machine.Pin(OLED_SCL), sda=machine.Pin(OLED_SDA), freq=OLED_FREQ)
    return _own_i2c


def init_display():
    """Bring up the OLED (once) and load a fresh screen with its canvas."""
    global _display
    # As on the other boards: after a soft reset (the last step of every upload from the editor) LVGL cannot be brought
    # up again, so the guard resets the board and main.py runs on the second boot.
    if machine.reset_cause() == machine.SOFT_RESET:
        machine.reset()
    if _display is None:
        import oled

        _display = oled.get(i2c=_screen_i2c())
    makerblocks_draw.guard_event_loop()  # Ctrl-C never unwinds LVGL (docs/design-sprites-and-sound.md)
    _new_screen()


def _new_screen():
    """A fresh screen with the canvas as its first child, cleared to black (every pixel off)."""
    global _canvas
    scr = lv.obj()
    lv.screen_load(scr)
    _canvas = None
    gc.collect()
    _canvas = makerblocks_draw.Canvas(scr, SCREEN_WIDTH, SCREEN_HEIGHT)
    makerblocks_sprites.configure(SCREEN_WIDTH, SCREEN_HEIGHT, sleep)
    clear_screen(0x000000)


def _surface():
    if _canvas is None:
        init_display()
    return _canvas


def rbg_to_rgb( hexcolor ):
    """Block colour -> LVGL 0xRRGGBB. The one conversion (makerblocks_draw.to_rgb decides the order, TODO 49)."""
    return makerblocks_draw.to_rgb(hexcolor)


def rgb(r, g, b):
    """Block colour 0xRRGGBB from three 0..255 components."""
    return makerblocks_draw.rgb(r, g, b)


def clear_screen( color=0x003a57 ):
    """Fill the canvas with a colour and remove every widget above it."""
    c = _surface()
    makerblocks_sprites.clear()
    screen = lv.screen_active()
    while screen.get_child_count() > 1:  # child 0 is the canvas
        screen.get_child(screen.get_child_count() - 1).delete()
    c.fill(color)
    makerblocks_sprites.backdrop_repaint(c)  # "erase all" keeps the backdrop
    screen.set_style_bg_color(lv.color_hex(rbg_to_rgb(color)), lv.PART.MAIN)


def set_screen_background_color( color ) :
    """The "fill screen with" block: paints the whole canvas, covering everything drawn so far."""
    _surface().fill(color)
    makerblocks_sprites.backdrop_forget()  # covered for good
    lv.screen_active().set_style_bg_color(lv.color_hex(rbg_to_rgb(color)), lv.PART.MAIN)


# Drawing a pixel at a given position with a given color
def draw_pixel( x=0, y=0, _color=0xff0000 ):
    _surface().pixel(x, y, _color)


# Drawing a rectangle at a given position with a given width, height and color
def draw_rectangle(x=10, y=10, width=20, height=20, _color=0x00ff00):
    _surface().rect(x, y, width, height, _color)


# Drawing a line between two points with a given color and width
def draw_line(x1=10, y1=10, x2=50, y2=50, _color=0x0000ff, width=2):
    _surface().line(x1, y1, x2, y2, _color, width)


# Draws a filled circle at a given position with a given radius and color
def draw_circle(x=10, y=10, radius=10, _color=0xff0000):
    _surface().circle(x, y, radius, _color)


def draw_rectangle_outline(x=10, y=10, width=20, height=20, _color=0x00ff00, thickness=1):
    """Rectangle border only, `thickness` pixels wide inside the given size."""
    _surface().rect_outline(x, y, width, height, _color, thickness)


def draw_circle_outline(x=10, y=10, radius=10, _color=0xff0000, thickness=1):
    """Circle border only, `thickness` pixels wide inside `radius`."""
    _surface().circle_outline(x, y, radius, _color, thickness)


def draw_rounded_rectangle(x=10, y=10, width=20, height=20, radius=4, _color=0x00ff00):
    """Filled rectangle with rounded corners of `radius` pixels."""
    _surface().rounded_rect(x, y, width, height, radius, _color)


def draw_arc(x=10, y=10, radius=10, start=0, end=90, _color=0xff0000, thickness=4):
    """Arc centred on (x, y): degrees clockwise from 3 o'clock, stroke `thickness` inside `radius`."""
    _surface().arc(x, y, radius, start, end, _color, thickness)


# Draws text at a given position with a given color and size (14, 16 or 24)
def display_text_at_position(label_text="Hello World!", x=10, y=10, color=0xffffff, size=14, font="Montserrat"):
    """Text in one of the compiled-in fonts (fonts()); an unknown family/size pair draws in Unscii-8."""
    _surface().text(label_text, x, y, color, size, font)


def fonts():
    """The font names a program can use: ("Montserrat-12", ..., "Unscii-8", "Unscii-16")."""
    return makerblocks_draw.font_names()


# For matrix displaying we need to parse the string into a 2D array
def parse_matrix(input_str):
    """
    Converts a colon-separated string of digits into an NxN matrix of integers.

    Example:
        '09090:90909:90009:09090:00900' ->
        [[0,9,0,9,0],
         [9,0,9,0,9],
         [9,0,0,0,9],
         [0,9,0,9,0],
         [0,0,9,0,0]]
    """
    rows = input_str.split(':')
    matrix = [[int(char) for char in row] for row in rows]

    # Optional: Validate it's a square matrix
    n = len(matrix)
    if not all(len(row) == n for row in matrix):
        raise ValueError("Input does not form a square NxN matrix.")

    return matrix


# Draws a NxN grid based on a 2D array of 0s and 1s (the show-image blocks)
def draw_grid(grid, border, square_color, screen_width, screen_height):
    """Fill the grid's squares over screen_width x screen_height pixels. One as high as the screen or higher (the image
    blocks', which give the size of the whole screen) is a square in the middle of it. The border goes when it would leave
    a cell under 3 pixels (a 16x16 picture has 2 pixels per cell here)."""
    w, h = _px(screen_width), _px(screen_height)
    whole = min(w, h) >= SCREEN_HEIGHT
    side = SCREEN_HEIGHT if whole else min(w, h)
    n = len(grid)
    if n == 0 or any(len(row) != n for row in grid):
        raise ValueError("Grid must be NxN")
    border = _px(border)
    while border > 0 and (side - border * (n + 1)) // n < 3:
        border -= 1
    cell = (side - border * (n + 1)) // n
    used = n * cell + border * (n + 1)
    x0 = (SCREEN_WIDTH - used) // 2 + border if whole else border
    y0 = (SCREEN_HEIGHT - used) // 2 + border if whole else border
    c = _surface()
    for r, row in enumerate(grid):
        for k, v in enumerate(row):
            if v == 1:
                c.rect(x0 + k * (cell + border), y0 + r * (cell + border), cell, cell, square_color)


def set_brightness(percent):
    """Brightness 0..100: the OLED controller's contrast (0 % is dim, not dark)."""
    if _display is None:
        init_display()
    return _display.set_brightness(percent)


##############################################################################
##############################################################################
#
# LED/PIN Handlers
#

# The blue LED on GPIO8, wired from 3.3 V to the pin, so it lights when the pin is low. GPIO8 is also a strapping pin: it
# must be high while the chip starts in download mode, which a 10K pull-up gives it.
LED_GPIO = 8
LED_ACTIVE_LOW = True
_led = None


def set_led( boolean ):
    """The on-board LED on (1) or off (0)."""
    global _led
    if _led is None:
        _led = machine.Pin(LED_GPIO, machine.Pin.OUT)
    on = int(boolean) != 0
    _led.value(0 if on == LED_ACTIVE_LOW else 1)

# The header pads, by silk name IO0..IO10, IO20, IO21; a Pins block's pin id is the GPIO number. The engine functions
# (makerblocks_engines) take a silk name or the same id.
# - IO2, IO8 and IO9 are the ESP32-C3's strapping pins: they decide how the chip starts, so nothing should hold them
#   low (IO2, IO8) or press BOOT (IO9) while the board resets. IO8 also drives the LED and IO9 is the BOOT button.
# - IO20 (U0RXD) and IO21 (U0TXD): the ROM bootloader prints its banner on IO21 at every reset and listens on IO20;
#   the REPL itself is on USB-Serial-JTAG, so nothing of ours drives the two pads.
# - IO5 (SDA) and IO6 (SCL) are the screen's I2C bus: other I2C devices may share them, nothing else can use them.
# Levels are plain (1 = pad high).
PIN_MAP = {0: 0, 1: 1, 2: 2, 3: 3, 4: 4, 5: 5, 6: 6, 7: 7, 8: 8, 9: 9, 10: 10, 20: 20, 21: 21}
PIN_NAMES = {g: "IO%d" % g for g in PIN_MAP.values()}
PIN_INVERT = False
# Pins with an ADC channel: ESP32-C3 ADC1 covers GPIO0..4 only (GPIO5 is ADC2, unusable next to Wi-Fi).
ADC_PINS = (0, 1, 2, 3, 4)
PWM_FREQ = 1000

_pwm = {}  # gpio -> machine.PWM while a pin is under PWM

# The one hardware I2C is the screen's bus and also I2C #1; I2C #1 on other pads and I2C #2 and #3 are software. UART1 then
# UART0 (the console pads), the one free hardware SPI (SPI2, machine.SPI(1)), six LEDC channels, one I2S controller for the
# PDM sound output.
makerblocks_engines.configure(pin_names=PIN_NAMES, pin_map=PIN_MAP, hw={"i2c": (), "uart": (1, 0), "spi": (1,), "pdm": (0,)},
                           defaults={"i2c": {1: {"sda": "IO5", "scl": "IO6", "freq": OLED_FREQ}}},
                           builtin_outputs={}, pwm_channels=6, own_i2c=(OLED_SDA, OLED_SCL, _screen_i2c))


def _gpio(pin_number):
    gpio = PIN_MAP.get(pin_number)
    if gpio is None:
        raise RuntimeError("pin %s: this board has pins %s" % (pin_number, sorted(PIN_MAP)))
    if gpio in (OLED_SDA, OLED_SCL):
        raise RuntimeError("pin %s is a wire of the screen's I2C bus" % pin_number)
    return gpio


def _pwm_release(gpio):
    p = _pwm.pop(gpio, None)
    if p is not None:
        p.deinit()


def _level(level):
    v = 1 if int(level) != 0 else 0
    return 1 - v if PIN_INVERT else v


# Sets a pin high (1) or low (0)
def set_pin(pin_number, level):
    gpio = _gpio(pin_number)
    _pwm_release(gpio)
    machine.Pin(gpio, machine.Pin.OUT).value(_level(level))


def set_pwm(pin_number, duty_0_1023, freq=PWM_FREQ):
    """PWM on a pin: duty 0..1023 (1023 = always high), frequency in Hz (default 1 kHz)."""
    gpio = _gpio(pin_number)
    duty = max(0, min(1023, int(duty_0_1023)))
    if PIN_INVERT:
        duty = 1023 - duty
    u16 = duty * 65535 // 1023
    p = _pwm.get(gpio)
    if p is None:
        p = machine.PWM(machine.Pin(gpio), freq=int(freq), duty_u16=u16)
        _pwm[gpio] = p
    else:
        p.freq(int(freq))
        p.duty_u16(u16)
    return duty


def read_pin(pin_number):
    """Digital level of a pin as 0/1 (the pin is switched to an input, PIN_INVERT applied)."""
    gpio = _gpio(pin_number)
    _pwm_release(gpio)
    v = machine.Pin(gpio, machine.Pin.IN).value()
    return _level(v)


def read_analog(pin_number):
    """ADC reading 0..4095 (0..3.3 V) of a pin listed in ADC_PINS."""
    gpio = _gpio(pin_number)
    if pin_number not in ADC_PINS:
        raise RuntimeError("pin %s (GPIO%d) has no ADC on this board; analog pins: %s"
                           % (pin_number, gpio, list(ADC_PINS)))
    _pwm_release(gpio)
    adc = machine.ADC(machine.Pin(gpio), atten=machine.ADC.ATTN_11DB)
    return min(4095, adc.read_u16() >> 4)


def pin_touched(pin_number):
    """Capacitive touch state of a pin: the ESP32-C3 has no touch peripheral."""
    _gpio(pin_number)
    raise RuntimeError("no touch pads on this board")


##############################################################################
##############################################################################
#
# Button related functions
#
# One button: BOOT on GPIO9 (button 1). It is active low with the pad's pull-up (the board pulls it up for the
# strapping as well). The C3 MiniTV's handler, for one button: both edges raise the interrupt; the handler waits
# BUTTON_SETTLE_MS for the contact to settle, reads the pad and reports a change of state only (pressed, released);
# edges within BUTTON_DEBOUNCE_MS of an accepted change are bounce. get_button(n, event) hands each event out once.
# Button 2 does not exist here: get_button(2) is always 0.

BUTTON_GPIO = 9
BUTTON_PULL = machine.Pin.PULL_UP
BUTTON_ACTIVE_LEVEL = 0
BUTTON_EDGE = machine.Pin.IRQ_FALLING | machine.Pin.IRQ_RISING
BUTTON_DEBOUNCE_MS = 50
BUTTON_SETTLE_MS = 5
# MakeCode extensions (makerblocks_microbit.py): the micro:bit's button A is BOOT; there is no button B or logo.
_CODAL_BUTTONS = (BUTTON_GPIO,)

_button = None  # machine.Pin once the interrupt is registered
_button_user_callback = None
_button_down = False
_button_pressed = False
_button_released = False
_last_edge_ms = 0


def _buttons():
    if _button is None:
        button_setup_event_handler()


def get_button( button_number, event="pressed" ):
    """1 once per event of button 1 (BOOT): "pressed" (the pad went down) or "released" (it came back up), both
    debounced; else 0. Not a live read of the pad."""
    global _button_pressed, _button_released
    _buttons()
    if button_number != 1:
        return 0
    if event == "pressed":
        tval = _button_pressed
        _button_pressed = False
    elif event == "released":
        tval = _button_released
        _button_released = False
    else:
        tval = False
    return 1 if tval else 0


def set_button_callback(button_number, _callback):
    """Call _callback() on each press of button 1 (BOOT); other numbers are ignored (no second button)."""
    global _button_user_callback
    if button_number == 1:
        _button_user_callback = _callback
    _buttons()


# This is called from the IRQ via schedule
def safe_button_handler(pin):
    global _button_down, _button_pressed, _button_released, _last_edge_ms
    current_ms = utime.ticks_ms()
    if utime.ticks_diff(current_ms, _last_edge_ms) < BUTTON_DEBOUNCE_MS:
        return
    utime.sleep_ms(BUTTON_SETTLE_MS)
    down = pin.value() == BUTTON_ACTIVE_LEVEL
    if down == _button_down:
        return
    _button_down = down
    _last_edge_ms = current_ms
    if not down:
        _button_released = True
        return
    if _button_user_callback is not None:
        _button_pressed = False
        _button_user_callback()
        return
    _button_pressed = True


# ISR cant allocate memory so we use schedule to call a function later
def button1_handler(pin):
    micropython.schedule(safe_button_handler, pin)


def button_setup_event_handler():
    global _button, _button_pressed, _button_released
    _button_pressed = False
    _button_released = False
    _button = machine.Pin(BUTTON_GPIO, machine.Pin.IN, BUTTON_PULL)
    _button.irq(trigger=BUTTON_EDGE, handler=button1_handler)



##############################################################################
##############################################################################
#
# Wireless: ESP-NOW broadcast on the Wi-Fi radio (radio_on/off/send/receive/set_channel/config).
#
# Every frame is one group byte followed by the payload (so RADIO_MAX_LEN - 1 payload bytes);
# frames from another group are ignored, which lets several classes share a channel. Received
# messages queue up to RADIO_QUEUE_LEN entries (oldest dropped, counted by radio_dropped()).
# The channel can only be changed while the station interface is not joined to an access point:
# ESP-NOW peers must share the channel and a joined station follows its AP.
# MakeCode extensions reach the same radio and queue through CODAL's uBit.radio (board-firmware/compat,
# makerblocks_compat_radio.h): while one has it enabled, _radio_hook raises its datagram event for each message
# queued, messages that are not text stay queued for it (_radio_take), and radio_receive() skips them.
#

RADIO_MAX_LEN = 250  # ESP-NOW payload limit (espnow.MAX_DATA_LEN)
RADIO_QUEUE_LEN = 16
RADIO_BROADCAST = b"\xff\xff\xff\xff\xff\xff"

_radio = None  # espnow.ESPNow while on
_radio_sta = None  # network.WLAN(STA_IF)
_radio_sta_started = False  # radio_on() activated the interface (radio_off() deactivates it)
_radio_queue = []
_radio_group = 0
_radio_channel = None
_radio_dropped = 0
_radio_hook = None  # set by the firmware while an extension has uBit.radio enabled


def _radio_push(msg, rssi=0):
    global _radio_dropped
    if len(msg) < 1 or msg[0] != _radio_group:
        return
    try:
        text = str(msg[1:], "utf-8")
    except UnicodeError:
        if _radio_hook is None:
            _radio_dropped += 1
            return
        text = bytes(msg[1:])
    if len(_radio_queue) >= RADIO_QUEUE_LEN:
        _radio_queue.pop(0)
        _radio_dropped += 1
    _radio_queue.append((text, rssi))
    if _radio_hook is not None:
        _radio_hook()


def _radio_rssi(e, mac):
    try:
        return e.peers_table[mac][0]
    except (AttributeError, KeyError, IndexError, TypeError):
        return 0


def _radio_drain(e):
    # Called from the ESP-NOW irq (via micropython.schedule) and before every radio_receive().
    while e.any():
        mac, msg = e.recv(0)
        if mac is None:
            break
        _radio_push(msg, _radio_rssi(e, mac))


def _radio_sta_get():
    global _radio_sta
    if _radio_sta is None:
        import makerblocks_net
        import network

        makerblocks_net._take_wifi()
        _radio_sta = network.WLAN(network.STA_IF)
    return _radio_sta


def radio_on(channel=None):
    """Start ESP-NOW broadcast on the Wi-Fi station interface; channel 1..13 optional."""
    global _radio, _radio_sta_started
    import espnow

    sta = _radio_sta_get()
    if not sta.active():
        sta.active(True)
        _radio_sta_started = True
    if channel is not None:
        radio_set_channel(channel)
    elif _radio_channel is not None and not sta.isconnected():
        sta.config(channel=_radio_channel)
    if _radio is None:
        e = espnow.ESPNow()
        e.active(True)
        try:
            e.add_peer(RADIO_BROADCAST)
        except OSError:
            pass  # already registered
        e.irq(_radio_drain)
        _radio = e
    else:
        _radio.active(True)
    return True


def radio_off():
    """Stop ESP-NOW and, when radio_on() activated it, the station interface."""
    global _radio, _radio_sta_started
    if _radio is not None:
        try:
            _radio.irq(None)
        except (OSError, TypeError, ValueError):
            pass
        _radio.active(False)
        _radio = None
    if _radio_sta_started and _radio_sta is not None:
        _radio_sta.active(False)
    _radio_sta_started = False
    del _radio_queue[:]
    return True


def radio_send(text):
    """Broadcast a str or bytes (at most RADIO_MAX_LEN - 1 bytes, longer is truncated with a
    warning). Returns True when the frame went out."""
    if _radio is None:
        raise RuntimeError("radio is off: call radio_on() first")
    data = text if isinstance(text, (bytes, bytearray)) else str(text).encode("utf-8")
    limit = RADIO_MAX_LEN - 1
    if len(data) > limit:
        print("radio_send: message of %d bytes truncated to %d" % (len(data), limit))
        data = data[:limit]
    return bool(_radio.send(RADIO_BROADCAST, bytes([_radio_group]) + bytes(data), True))


def radio_receive():
    """The oldest queued message as a str, or "" when nothing arrived."""
    if _radio is not None:
        _radio_drain(_radio)
    global _radio_dropped
    while _radio_queue:
        text = _radio_queue.pop(0)[0]
        if isinstance(text, str):
            return text
        _radio_dropped += 1  # not text: an extension's
    return ""


def _radio_take():
    """The oldest queued message as (bytes, rssi), or None: uBit.radio.datagram.recv() of an extension."""
    if _radio is not None:
        _radio_drain(_radio)
    if not _radio_queue:
        return None
    text, rssi = _radio_queue.pop(0)
    return (text.encode("utf-8") if isinstance(text, str) else text, rssi)


def radio_set_channel(n):
    """Wi-Fi channel 1..13 for ESP-NOW; fails while the board is joined to an access point.
    Before radio_on() the value is remembered and applied then."""
    n = int(n)
    if not 1 <= n <= 13:
        raise ValueError("radio channel must be 1..13, got %d" % n)
    global _radio_channel
    _radio_channel = n
    sta = _radio_sta_get()
    if sta.active():
        if sta.isconnected():
            raise RuntimeError("cannot change the radio channel while joined to a Wi-Fi network")
        sta.config(channel=n)
    return n


def radio_config(group=0):
    """Group byte 0..255 that prefixes every frame; only frames of the same group are received."""
    global _radio_group
    group = int(group)
    if not 0 <= group <= 255:
        raise ValueError("radio group must be 0..255, got %d" % group)
    _radio_group = group
    return group


def radio_dropped():
    """Messages lost so far because the receive queue was full (or undecodable)."""
    return _radio_dropped


##############################################################################
##############################################################################
#
# Helper functions for vfs operations
#

# Remove a file if it exists
def fs_rm( filename="main.py" ):
    try:
        os.remove(filename)
    except OSError:
        pass

# Create a file from stdin
def fs_write( filename="main.py" ):
    print("Enter your input line by line. Press Ctrl+D (or Ctrl+Z on Windows) to finish:")
    try:
        with open(filename, "w") as f:
            while True:
                try:
                    line = input()
                    f.write(line + "\n")
                except EOFError:
                    break
        print("All lines written to ", filename)
    except Exception as e:
        print(f"An error occurred: {e}")

# List files in the current directory with sizes and modification dates
def fs_ls():
    try:
        files = os.listdir()
        for file in files:
            if os.stat(file)[0] & 0x8000:  # Check if it's a regular file
                stat = os.stat(file)
                size = stat[6]
                # Some MicroPython ports support mtime in stat[8]
                try:
                    mtime = stat[8]
                    print(f"{file} — {size} bytes — Last modified: {mtime}")
                except IndexError:
                    print(f"{file} — {size} bytes")
        print("End of file list.")
    except Exception as e:
        print("Error:", e)

# Dump a text file to stdout
def fs_cat(filename):
    try:
        with open(filename, 'r') as f:
            for line in f:
                print(line, end='')  # Avoid double newlines
    except Exception as e:
        print("Error reading file:", e)

# Show memory usage
def freemem():
    import gc
    print("Allocated memory:", gc.mem_alloc())
    print("Free memory:", gc.mem_free())


##############################################################################
##############################################################################
#
# Sprites and shapes (docs/design-sprites-and-sound.md): widgets above the canvas, named by string.
# Sprites take Scratch coordinates (centre origin, y up) and costumes from /assets/sprites/<name>/;
# shapes and text take panel coordinates like the drawing blocks. makerblocks_sprites does the work.

def sprite_create(name, costume=1):
    """Create (or recreate) a sprite from its costumes on the board, at Scratch (0, 0)."""
    makerblocks_sprites.sprite_create(name, costume)


def sprite_costume(name, costume):
    """Switch a sprite's costume by name or 1-based number."""
    makerblocks_sprites.sprite_costume(name, costume)


def sprite_next_costume(name):
    makerblocks_sprites.sprite_next_costume(name)


def sprite_costume_number(name):
    return makerblocks_sprites.sprite_costume_number(name)


def sprite_costume_name(name):
    return makerblocks_sprites.sprite_costume_name(name)


def sprite_go_to(name, x, y):
    makerblocks_sprites.sprite_go_to(name, x, y)


def sprite_move(name, steps):
    makerblocks_sprites.sprite_move(name, steps)


def sprite_glide(name, x, y, ms):
    """Glide to (x, y) over ms milliseconds; returns when the glide is done, like Scratch."""
    makerblocks_sprites.sprite_glide(name, x, y, ms)


def sprite_show(name, visible=1):
    makerblocks_sprites.sprite_show(name, visible)


def sprite_remove(name):
    makerblocks_sprites.sprite_remove(name)


def sprite_x(name):
    return makerblocks_sprites.sprite_x(name)


def sprite_y(name):
    return makerblocks_sprites.sprite_y(name)


def switch_backdrop(backdrop):
    """Paint a backdrop of the project (a name or a 1-based number) over the whole canvas; the
    editor converts the stage's backdrops to the display's size and uploads them with the program
    (/assets/backdrops/). Pen blocks draw over it, sprites stay above; clear_screen keeps it."""
    makerblocks_sprites.backdrop_switch(_surface(), backdrop)


def next_backdrop():
    """Paint the backdrop after the current one."""
    makerblocks_sprites.backdrop_next(_surface())


def backdrop_name():
    """The name of the backdrop on the canvas, '' before the first switch."""
    return makerblocks_sprites.backdrop_name()


def sprite_touching(name, other):
    return makerblocks_sprites.sprite_touching(name, other)


def shape_create(name, kind, x, y, width, height, color):
    """A filled 'rectangle' or 'circle' widget at panel (x, y)."""
    makerblocks_sprites.shape_create(name, kind, x, y, width, height, color)


def shape_text(name, text, x, y, color, size=14, font="Montserrat"):
    """A movable text widget at panel (x, y) in a compiled-in font (fonts())."""
    makerblocks_sprites.shape_text(name, text, x, y, color, size, font)


def shape_move(name, x, y):
    makerblocks_sprites.shape_move(name, x, y)


def shape_glide(name, x, y, ms):
    makerblocks_sprites.shape_glide(name, x, y, ms)


def shape_show(name, visible=1):
    makerblocks_sprites.shape_show(name, visible)


def shape_remove(name):
    makerblocks_sprites.shape_remove(name)


def shape_x(name):
    return makerblocks_sprites.shape_x(name)


def shape_y(name):
    return makerblocks_sprites.shape_y(name)


def shape_fade(name, opacity, ms):
    """Fade a shape to an opacity in percent over ms milliseconds."""
    makerblocks_sprites.shape_fade(name, opacity, ms)


##############################################################################
##############################################################################
#
# Engines: numbered I2C / UART / SPI / PWM instances and sound outputs on the header pins
# (makerblocks_engines, docs/design-engines-and-packs.md). Pins by silk name ("IO6") or GPIO.
#

def pin_gpio(pin):
    """GPIO number of a header pad ("IO6" or 6); RuntimeError for a pad that is not on the header."""
    return makerblocks_engines.pin_gpio(pin)


def pin_name(gpio):
    return makerblocks_engines.pin_name(gpio)


def engines():
    return makerblocks_engines.engines()


def disable(kind, n=1):
    """Release an engine ("i2c", "uart", "spi", "pwm", "buzzer" or a pack's kind) and its pins."""
    makerblocks_engines.disable(kind, n)


def enable_i2c(n, sda, scl, freq=100000):
    """I2C #n on two header pins, in software, or on SDA IO5 / SCL IO6 the screen's bus (at its own speed); freq in Hz or kHz."""
    return makerblocks_engines.enable_i2c(n, sda, scl, freq)


def i2c(n=1):
    """The shared machine.I2C of I2C #n; #1 is the screen's bus, SDA IO5 / SCL IO6, without an enable."""
    return makerblocks_engines.i2c(n)


def i2c_scan(n=1):
    """Addresses answering on I2C #n as hex text ("0x38 0x76")."""
    return makerblocks_engines.i2c_scan(n)


def i2c_write(n, addr, data):
    """Write bytes (hex text "0x01 ff", a number, or bytes) to a device on I2C #n."""
    return makerblocks_engines.i2c_write(n, addr, data)


def i2c_read(n, addr, nbytes=1):
    """Read nbytes from a device on I2C #n as hex text."""
    return makerblocks_engines.i2c_read(n, addr, nbytes)


def enable_uart(n, tx, rx, baud=115200):
    """UART #n on two header pins: #1 is UART1, #2 is UART0 (the console pads IO20/IO21)."""
    return makerblocks_engines.enable_uart(n, tx, rx, baud)


def uart(n=1):
    return makerblocks_engines.uart(n)


def uart_write(n, data):
    return makerblocks_engines.uart_write(n, data)


def uart_read(n, max_bytes=256):
    return makerblocks_engines.uart_read(n, max_bytes)


def uart_readline(n):
    return makerblocks_engines.uart_readline(n)


def uart_any(n):
    return makerblocks_engines.uart_any(n)


def enable_spi(n, sck, mosi, miso=None, baud=1000000):
    """SPI #n on header pins: #1 is the hardware SPI (SPI2), #2 software."""
    return makerblocks_engines.enable_spi(n, sck, mosi, miso, baud)


def spi(n=1):
    return makerblocks_engines.spi(n)


def spi_write(n, data):
    return makerblocks_engines.spi_write(n, data)


def spi_read(n, nbytes, write=0):
    return makerblocks_engines.spi_read(n, nbytes, write)


def enable_pwm(n, pin, freq=1000):
    """PWM #n on a header pin at freq Hz (duty 0 until pwm_set)."""
    return makerblocks_engines.enable_pwm(n, pin, freq)


def pwm(n=1):
    return makerblocks_engines.pwm(n)


def pwm_set(n, duty_0_1023, freq=None):
    return makerblocks_engines.pwm_set(n, duty_0_1023, freq)


def pwm_freq(n, freq):
    return makerblocks_engines.pwm_freq(n, freq)


def enable_buzzer(n, pin):
    """A passive buzzer on a header pin as sound output #n (tones and notes through PWM)."""
    return makerblocks_engines.enable_buzzer(n, pin)


def enable_pdm(n, pin, clk=None):
    """PDM output #n on a header pin (DATA), optionally a CLK pin for PDM-input amplifiers: sampled sound and sine tones."""
    return makerblocks_engines.enable_pdm(n, pin, clk)


def sound_play(name, wait=False):
    """Play /assets/sounds/<name>.wav on the sound output; wait=True blocks until it has drained."""
    makerblocks_sound.sound_play(name, wait)


def sound_stop():
    """Stop the playing sound now."""
    makerblocks_sound.sound_stop()


def sound_playing():
    """True while a sound is playing or draining."""
    return makerblocks_sound.sound_playing()


def register_sound_output(kind, n, backend):
    """Packs: register an output object (tone / set_volume / start / write / stop) as <kind> #n."""
    return makerblocks_engines.register_sound_output(kind, n, backend)


def set_sound_output(kind, n=1):
    makerblocks_engines.set_sound_output(kind, n)


def sound_output():
    return makerblocks_engines.sound_output()


def sound_output_name():
    return makerblocks_engines.sound_output_name()


def set_volume(percent):
    """Volume 0..100 of the sound output."""
    return makerblocks_engines.set_volume(percent)


def set_speaker_mute(mute=1):
    """Mute (1) or unmute (0) the speaker: the sound output's volume is held at 0 while muted, the set
    volume comes back on unmute (API 1.8.0)."""
    return makerblocks_engines.set_mute(int(mute) != 0)


def play_tone(freq, ms):
    """A tone of freq Hz for ms milliseconds on the sound output (blocking)."""
    makerblocks_engines.play_tone(freq, ms)


def play_note(note, ms):
    """A note by name (C4, F#5, Bb3, R) for ms milliseconds."""
    makerblocks_engines.play_note(note, ms)


def tone_start(freq):
    makerblocks_engines.tone_start(freq)


def tone_stop():
    makerblocks_engines.tone_stop()


def stop_all_sounds():
    makerblocks_engines.stop_all_sounds()


def note_frequency(note):
    return makerblocks_engines.note_frequency(note)
