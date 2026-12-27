name = "makerblocks"

# MakerBlocks block API for the Waveshare ESP32-S3-Touch-LCD-1.69: the T-Dongle S3's (a colour screen, engines on the header)
# with this board's parts: lcd169 (ST7789 display + backlight), cst820 (the CST816 touch panel), button (BOOT and PWR), battery,
# power (power hold), a buzzer, and the motion sensor and the clock chip (makerblocks_motion, makerblocks_clock).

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

# The ST7789 (lcd169.py) shows 0xRRGGBB block colours as sent; the manifest's display.swapGB is false to match.
makerblocks_draw.SWAP_GB = False
import makerblocks_clock
import makerblocks_engines
import makerblocks_motion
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
    # As on the C3: a soft reset leaves the SPI bus and LVGL initialised, so force a hard reset
    # instead of fighting the state.
    if machine.reset_cause() == machine.SOFT_RESET:
        machine.reset()
    init_display()
    clear_screen(0x0000ff)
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

BOARD = "waveshare-s3-touch-lcd-169"
SCREEN_WIDTH = 240
SCREEN_HEIGHT = 280
# MakeCode extensions (makerblocks_microbit.py): the micro:bit's buttons A and B on these GPIOs (active low), the BOOT and
# the PWR button; the logo is the touch screen.
_CODAL_BUTTONS = (0, 40)

# The board's own I2C bus: the touch panel (0x15), the motion sensor (0x6B) and the clock chip (0x51). Both wires are on the
# header too, with 2.2K pull-ups on the board: other I2C devices share the bus as I2C #1.
I2C_SDA = 11
I2C_SCL = 10
I2C_FREQ = 400000
TOUCH_RST = 13
TOUCH_INT = 14
BUZZER_PIN = 42


_display = None
_canvas = None
_touch = None
_own_i2c = None


def _board_i2c():
    """The board's own I2C bus: one object for its chips and for the devices that share it (I2C #1)."""
    global _own_i2c
    if _own_i2c is None:
        _own_i2c = machine.I2C(0, scl=machine.Pin(I2C_SCL), sda=machine.Pin(I2C_SDA), freq=I2C_FREQ)
    return _own_i2c


# Seen from the screen's side the sensor's x points to the top edge, its y to the right and its z away from you (the arrows on
# the back of the board, not tried yet).
makerblocks_motion.configure(lambda: makerblocks_motion.QMI8658(_board_i2c()), axes=(-2, -1, -3))
makerblocks_clock.configure(lambda: makerblocks_clock.PCF85063(_board_i2c()))


def init_display():
    """Bring up the screen (once) and its touch panel, and load a fresh screen with its canvas."""
    global _display, _touch
    # As on the other boards: after a soft reset (the last step of every upload from the editor) LVGL cannot be
    # brought up again. A generated program calls init_display() and never board_setup(), so the guard lives here:
    # machine.reset() reports HARD_RESET and main.py runs normally on the second boot.
    if machine.reset_cause() == machine.SOFT_RESET:
        machine.reset()
    if _display is None:
        import lcd169

        _display = lcd169.get()
        try:
            import cst820

            t = cst820.CST820(_board_i2c(), rst=TOUCH_RST, irq=TOUCH_INT, width=SCREEN_WIDTH, height=SCREEN_HEIGHT,
                              mirror=False)
            _board_i2c().writeto_mem(cst820.ADDR, 0xFE, b"\x01")  # never sleeps: asleep it does not answer
            _touch = t
            _display.attach_touch(t)
        except OSError as e:
            print("touch init failed:", e)
    makerblocks_draw.guard_event_loop()  # Ctrl-C never unwinds LVGL (docs/design-sprites-and-sound.md)
    _new_screen()


def _new_screen():
    """A fresh screen with the canvas as its first child, cleared to the boot colour."""
    global _canvas
    scr = lv.obj()
    lv.screen_load(scr)
    _canvas = None
    gc.collect()  # the canvas is the largest single allocation: take it from a compacted heap
    _canvas = makerblocks_draw.Canvas(scr, SCREEN_WIDTH, SCREEN_HEIGHT)
    makerblocks_sprites.configure(SCREEN_WIDTH, SCREEN_HEIGHT, sleep)
    clear_screen(0x0000ff)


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
    """Fill the grid's squares over screen_width x screen_height pixels. One as wide as the screen or wider (the image
    blocks', which give the size of the whole screen) is a square in the middle of it."""
    w, h, x, y = _px(screen_width), _px(screen_height), 0, 0
    side = min(SCREEN_WIDTH, SCREEN_HEIGHT)
    if min(w, h) >= side or (w, h) == (128, 128):  # 128 x 128 is what older programs give, the C3 MiniTV's whole screen
        w = h = side
        x, y = (SCREEN_WIDTH - side) // 2, (SCREEN_HEIGHT - side) // 2
    _surface().grid(grid, border, square_color, w, h, left=x, top=y)


def set_brightness(percent):
    """Backlight brightness 0..100 (the PWM on GPIO15)."""
    if _display is None:
        init_display()
    return _display.set_brightness(percent)


##############################################################################
##############################################################################
#
# Pins
#
# The header: IO2, IO3, IO17 and IO18 for anything (IO2 and IO3 read analog and touch), IO11 (SDA) and IO10 (SCL) of the board's
# own I2C bus, and IO43 (TX) and IO44 (RX), where the ROM bootloader prints its banner at every reset and listens for a
# download request; the REPL is on USB-Serial-JTAG. The pins' ids are their GPIO numbers. Levels are plain (1 = pad high).
PIN_MAP = {2: 2, 3: 3, 10: 10, 11: 11, 17: 17, 18: 18, 43: 43, 44: 44}
PIN_NAMES = {2: "IO2", 3: "IO3", 10: "SCL", 11: "SDA", 17: "IO17", 18: "IO18", 43: "TX", 44: "RX"}
PIN_INVERT = False
ADC_PINS = (2, 3)
TOUCH_PINS = (2, 3)
TOUCH_RISE = 4  # touched: the reading is more than a quarter above the pin's lowest one
PWM_FREQ = 1000

_pwm = {}  # gpio -> machine.PWM while a pin is under PWM
_touch_low = {}  # gpio -> [machine.TouchPad, lowest reading so far]

# The first I2C controller is the board's bus and also I2C #1; #1 on other pins gets the second, more are software. UART1 and
# UART2, the SPI controller the screen leaves free (SPI3), an I2S controller for the PDM sound output, and seven LEDC channels
# next to the backlight's. The buzzer on the board is the sound output until a program adds another.
makerblocks_engines.configure(pin_names=PIN_NAMES, pin_map=PIN_MAP, hw={"i2c": (1,), "uart": (1, 2), "spi": (2,), "pdm": (0,)},
                           defaults={"i2c": {1: {"sda": "SDA", "scl": "SCL", "freq": I2C_FREQ}},
                                     "uart": {1: {"tx": "TX", "rx": "RX"}}},
                           builtin_outputs={"buzzer": lambda: makerblocks_engines.Buzzer(BUZZER_PIN)}, pwm_channels=6,
                           own_i2c=(I2C_SDA, I2C_SCL, _board_i2c))


def _gpio(pin_number):
    gpio = PIN_MAP.get(pin_number)
    if gpio is None:
        raise RuntimeError("pin %s: this board has pins %s" % (pin_number, sorted(PIN_MAP)))
    if gpio in (I2C_SDA, I2C_SCL):
        raise RuntimeError("%s is a wire of the board's own I2C bus" % PIN_NAMES[gpio])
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
    """1 when a finger is on the pin (IO2, IO3) or on what is connected to it, else 0. The reading depends on the wire, so
    it is compared with the lowest one of this pin since the program started."""
    gpio = _gpio(pin_number)
    if gpio not in TOUCH_PINS:
        raise RuntimeError("pin %s has no touch sensor; touch pins: %s" % (pin_number, list(TOUCH_PINS)))
    _pwm_release(gpio)
    t = _touch_low.get(gpio)
    pad = machine.TouchPad(machine.Pin(gpio)) if t is None else t[0]
    if t is None:
        # A new touch channel can answer a stale value before its first measurement (the LCD BOX's pin_touched)
        time.sleep_ms(20)
        _touch_low[gpio] = t = [pad, pad.read()]
    v = pad.read()
    if v < t[1]:
        t[1] = v
    return 1 if v > t[1] + t[1] // TOUCH_RISE else 0


##############################################################################
##############################################################################
#
# Button related functions
#
# Two physical buttons, BOOT (GPIO0) and PWR (GPIO40). Mapping onto the block API:
#   button 1      = click on BOOT
#   button 2      = long press on BOOT (>= 0.8 s)
#   button 3      = double click on BOOT
#   button 4      = click on PWR (held for 3 s it switches the board off: power.py)
#

_buttons = None  # (BOOT, PWR)
_button_callbacks = {}


def _btn():
    """The buttons' detectors, polling from the first use: a generated program calls init_display(),
    never board_setup(), so get_button() / set_button_callback() start the 10 ms timers themselves."""
    global _buttons
    if _buttons is None:
        import button
        import power

        boot, pwr = button.Button(), button.Button(power.KEY_PIN)
        boot.on_click(lambda: _button_event(1))
        boot.on_long(lambda: _button_event(2))
        boot.on_double(lambda: _button_event(3))
        pwr.on_click(lambda: _button_event(4))
        boot.start()
        pwr.start()
        _buttons = (boot, pwr)
    return _buttons


def _button_event(n):
    fn = _button_callbacks.get(n)
    if fn is not None:
        fn()


# Returns 1 once per event (the flag is consumed), else 0, as on the C3.
# event "released": the debounced release of the button, BOOT for 1 to 3.
def get_button(button_number, event="pressed"):
    boot, pwr = _btn()
    if event == "released":
        v = (pwr if button_number == 4 else boot).released()
    elif event != "pressed":
        v = False
    elif button_number == 1:
        v = boot.pressed()
    elif button_number == 2:
        v = boot.long_pressed()
    elif button_number == 4:
        v = pwr.pressed()
    else:
        v = boot.double_clicked()
    return 1 if v else 0


# Allow setting of callbacks from the main user program
def set_button_callback(button_number, _callback):
    _button_callbacks[button_number] = _callback
    _btn()


def button_setup_event_handler():
    _btn()


##############################################################################
##############################################################################
#
# Touch, battery and board info
#

def touch_get():
    """(pressed, x, y, gesture) from the touch panel; (False, 0, 0, 0) without an answer from it."""
    if _touch is None:
        return (False, 0, 0, 0)
    try:
        return _touch.read()
    except OSError:
        return (False,) + tuple(_touch.last[1:3]) + (0,)


def set_touch_callback(fn):
    """fn(pressed, x, y, gesture) on every touch interrupt; None disables."""
    if _touch is None:
        init_display()
    if _touch is not None:
        _touch.irq(fn)


def battery_voltage():
    """Battery voltage in volts (float)."""
    import battery

    return battery.voltage()


def battery_percent():
    import battery

    return battery.percent()


def board_info():
    """One JSON line describing the board (see makerblocks_board.info())."""
    import makerblocks_board

    return makerblocks_board.info()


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
# Images (makerblocks_image.Image): pictures from the network or a file, handed from block to block and painted on the
# canvas. Pixel positions start at 0, as on the screen.

def load_image(path):
    """The picture (JPEG or BMP) in a file as an image."""
    import makerblocks_image

    with open(str(path), "rb") as f:
        return makerblocks_image.decode(f.read())


def _image(image):
    import makerblocks_image

    if not isinstance(image, makerblocks_image.Image):
        raise TypeError("this block needs an image: put a picture, or a variable with one, in it")
    return image


def image_resize(image, width=96, height=96):
    """The whole image in another size (stretched when the shape differs)."""
    return _image(image).resize(width, height)


def image_crop(image, x=0, y=0, width=100, height=100):
    """The part of an image with its top left corner at x, y."""
    return _image(image).crop(x, y, width, height)


def image_flip(image, left_right=True, top_bottom=False):
    return _image(image).flip(left_right, top_bottom)


def image_gray(image):
    return _image(image).gray()


def image_threshold(image, level=128):
    """White where the image is at least as bright as level (0 to 255), else black."""
    return _image(image).threshold(level)


def image_width(image):
    return _image(image).width


def image_height(image):
    return _image(image).height


def image_colour(image, x=0, y=0):
    """The colour of a pixel, 0xRRGGBB; 0 outside the image."""
    return _image(image).get(x, y)


def image_brightness(image):
    """The average brightness, 0 to 255."""
    return _image(image).average()


def image_motion(image, before):
    """How much of an image changed since an earlier one of the same size, in per cent."""
    return _image(image).motion(_image(before))


def image_cells(image, columns=16, rows=12):
    """The brightness of an image as a 2D array: the average, 0 to 255, of each cell of a grid laid over it."""
    return _image(image).cells(columns, rows)


def image_find_colour(image, colour, tolerance=10, smallest=20):
    """The patches of a colour as a 2D array, the largest first: [[x, y, width, height, pixels], ...], x and y the
    middle of the patch."""
    return _image(image).find_color(colour, tolerance, smallest)


def show_image(image, x=0, y=0):
    """Paint an image on the screen with its top left corner at x, y."""
    import framebuf
    import makerblocks_image

    _image(image)
    c = _surface()
    if image.format != makerblocks_image.RGB565:
        image = image.rgb()
    c.fb.blit(framebuf.FrameBuffer(image, image.width, image.height, framebuf.RGB565), _px(x), _px(y))
    c.obj.invalidate()


def show_image_full(image):
    """Paint an image over the whole screen: the middle of it, scaled, nothing stretched."""
    _image(image)
    _surface()
    show_image(image.rgb().fit(SCREEN_WIDTH, SCREEN_HEIGHT))


def save_image(image, path):
    """Save an image as a BMP file ("photo.bmp")."""
    _image(image)
    with open(str(path), "wb") as f:
        f.write(image.bmp())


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
# (makerblocks_engines, docs/design-engines-and-packs.md). Pins by silk name ("IO17") or GPIO.
#

def pin_gpio(pin):
    """GPIO number of a header pad ("IO17" or 17); RuntimeError for a pad that is not on the header."""
    return makerblocks_engines.pin_gpio(pin)


def pin_name(gpio):
    return makerblocks_engines.pin_name(gpio)


def engines():
    return makerblocks_engines.engines()


def disable(kind, n=1):
    """Release an engine ("i2c", "uart", "spi", "pwm", "buzzer" or a pack's kind) and its pins."""
    makerblocks_engines.disable(kind, n)


def enable_i2c(n, sda, scl, freq=100000):
    """I2C #n on two header pins (#1 is the board's own bus on SDA / SCL); freq in Hz or kHz."""
    return makerblocks_engines.enable_i2c(n, sda, scl, freq)


def i2c(n=1):
    """The shared machine.I2C of I2C #n; #1 is the board's own bus (SDA, SCL) without an enable."""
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
    """UART #n on two header pins."""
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
    """SPI #n on header pins: software SPI on this board, which has two pins only."""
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
