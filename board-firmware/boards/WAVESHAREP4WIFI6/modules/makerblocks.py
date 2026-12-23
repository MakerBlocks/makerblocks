name = "makerblocks"

# The block API of the Waveshare ESP32-P4-WIFI6-DEV-KIT (ESP32-P4 v3.x, 40-pin header, BOOT button on GPIO35). The
# sections that do not depend on the board are the other boards' word for word (API version, timers, pins, files,
# engines). There is no LED to set and no radio: the on-board ESP32-C6 is not used. The pins come from the board's
# schematic and pinout and from Waveshare's esp32_p4_platform board support package.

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

makerblocks_draw.SWAP_GB = False  # the panels take 0xRRGGBB as it is
import makerblocks_sprites
import makerblocks_engines
import makerblocks_sound

##############################################################################
##############################################################################
#
# API version (docs/design-packs-and-capabilities.md section 1)
#
# Semantic version of the block API exposed by this module. Bump rules: a new function or a new
# parameter (always with a default) bumps MINOR, a behaviour fix bumps PATCH, MAJOR never changes
# in normal operation (the API is append-only). tools/gen_api.py copies the value into api.json
# and makerblocks_api.py; generated programs start with require_api("<major>.<minor>").

API_VERSION = "1.11.0"

I2C_ID = 0  # the hardware controller of I2C #1, the board's own bus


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
    """Nothing to bring up: the button's interrupt is registered by the first button block, the LED by set_led()."""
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
# PIN Handlers
#

# The header's GPIOs, by name IO0..IO54; a Pins block's pin id is the GPIO number. The engine functions
# (makerblocks_engines) take a name or the same id. Not in the map: GPIO37 and GPIO38 (header pins 8 and 10), the
# console on the "USB TO UART" socket: a program that took them would cut the editor off.
# - IO7 (SDA) and IO8 (SCL) are the board's I2C bus, with its own pull-ups: the ES8311 audio chip (0x18), the
#   DISPLAY and CAMERA connectors and the I2C socket are on it.
# - IO53 also switches the speaker amplifier (high is on). IO24 and IO25 are the chip's full-speed USB lines.
# Levels are plain (1 = pin high).
PIN_MAP = {g: g for g in (0, 1, 2, 3, 4, 5, 6, 7, 8, 20, 21, 22, 23, 24, 25, 26, 27, 32, 33, 36, 45, 46, 47, 48, 53,
                         54)}
PIN_NAMES = {g: "IO%d" % g for g in PIN_MAP.values()}
PIN_INVERT = False
# Header pins with an ADC channel (ESP32-P4: ADC1 is GPIO16..23, ADC2 GPIO49..54).
ADC_PINS = (20, 21, 22, 23, 53, 54)
PWM_FREQ = 1000

_pwm = {}  # gpio -> machine.PWM while a pin is under PWM

def _gpio(pin_number):
    gpio = PIN_MAP.get(pin_number)
    if gpio is None:
        raise RuntimeError("pin %s: this board has pins %s" % (pin_number, sorted(PIN_MAP)))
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
    """Capacitive touch state of a pin: not supported on this board yet."""
    _gpio(pin_number)
    raise RuntimeError("no touch pads on this board")


##############################################################################
##############################################################################
#
# Button related functions
#
# One button: BOOT on GPIO35 (button 1). It is active low with the pad's pull-up (the board pulls it up for the
# strapping as well). The C3 MiniTV's handler, for one button: both edges raise the interrupt; the handler waits
# BUTTON_SETTLE_MS for the contact to settle, reads the pad and reports a change of state only (pressed, released);
# edges within BUTTON_DEBOUNCE_MS of an accepted change are bounce. get_button(n, event) hands each event out once.
# Button 2 does not exist here: get_button(2) is always 0.

BUTTON_GPIO = 35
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
# Display related functions
#

# Waveshare's 7-DSI-TOUCH-A (720x1280) or 10.1-DSI-TOUCH-A (800x1280) on the DISPLAY connector (dsi_panel.py), found
# when the display starts. SCREEN_WIDTH and SCREEN_HEIGHT are the smaller panel's until then.
SCREEN_WIDTH = 720
SCREEN_HEIGHT = 1280
SCALE_LEGACY_GRID = True
LEGACY_GRID_SIZE = 128

_display = None
_touch = None


class _FirstTouch:
    """The first finger as the other boards' touch screens give it: read() -> (pressed, x, y, gesture). After a lift x
    and y stay where the finger was."""

    def __init__(self, panel):
        self.panel = panel
        self.last = (False, 0, 0, 0)

    def read(self):
        points = self.panel.touches()
        self.last = (True, points[0][1], points[0][2], 0) if points else (False, self.last[1], self.last[2], 0)
        return self.last


def init_display():
    """Bring up the panel (once) and load a fresh screen with its canvas; RuntimeError when no panel is connected.

    Drawing follows docs/design-display-drawing.md, shared with the other boards through makerblocks_draw: one
    full-screen RGB565 canvas (1.8 or 2 MB, in PSRAM) that every drawing block paints into."""
    global _display, _touch, SCREEN_WIDTH, SCREEN_HEIGHT
    # As on the other boards: LVGL cannot be brought up again after a soft reset (the last step of every upload), so
    # the program starts once more from a hard reset.
    if machine.reset_cause() == machine.SOFT_RESET:
        machine.reset()
    if _display is None:
        import dsi_panel

        panel = dsi_panel.DSIPanel(i2c(1))
        SCREEN_WIDTH, SCREEN_HEIGHT = panel.width, panel.height
        _touch = _FirstTouch(panel)
        _display = panel
    makerblocks_draw.guard_event_loop()  # Ctrl-C never unwinds LVGL (docs/design-sprites-and-sound.md)
    _new_screen()


def screen_width():
    """The panel's width in pixels."""
    screen()
    return SCREEN_WIDTH


def screen_height():
    """The panel's height in pixels."""
    screen()
    return SCREEN_HEIGHT


_canvas = None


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


def rbg_to_rgb(hexcolor):
    """Block colour -> LVGL 0xRRGGBB. The one conversion (makerblocks_draw.to_rgb decides the order, TODO 49)."""
    return makerblocks_draw.to_rgb(hexcolor)


def rgb(r, g, b):
    """Block colour 0xRRGGBB from three 0..255 components."""
    return makerblocks_draw.rgb(r, g, b)


def clear_screen(color=0x003a57):
    """Fill the canvas with a colour and remove every widget above it."""
    c = _surface()
    makerblocks_sprites.clear()
    screen = lv.screen_active()
    while screen.get_child_count() > 1:  # child 0 is the canvas
        screen.get_child(screen.get_child_count() - 1).delete()
    c.fill(color)
    makerblocks_sprites.backdrop_repaint(c)  # "erase all" keeps the backdrop
    screen.set_style_bg_color(lv.color_hex(rbg_to_rgb(color)), lv.PART.MAIN)


def set_screen_background_color(color):
    """The "fill screen with" block: paints the whole canvas, covering everything drawn so far."""
    _surface().fill(color)
    makerblocks_sprites.backdrop_forget()  # covered for good
    lv.screen_active().set_style_bg_color(lv.color_hex(rbg_to_rgb(color)), lv.PART.MAIN)


# Drawing a pixel at a given position with a given color
def draw_pixel(x=0, y=0, _color=0xff0000):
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


def _grid_size(screen_width, screen_height):
    """The legacy generator always passes 128x128 (the C3 panel); scale that to the whole screen."""
    if SCALE_LEGACY_GRID and screen_width == LEGACY_GRID_SIZE and screen_height == LEGACY_GRID_SIZE:
        return SCREEN_WIDTH, SCREEN_HEIGHT
    return screen_width, screen_height


def grid_geometry(n, border, screen_width, screen_height):
    """(square_width, square_height) for an NxN grid; the C3 formula, plus legacy scaling."""
    screen_width, screen_height = _grid_size(screen_width, screen_height)
    return makerblocks_draw.grid_geometry(n, border, screen_width, screen_height)


# Draws a NxN grid based on a 2D array of 0s and 1s (the show-image block)
def draw_grid(grid, border, square_color, screen_width, screen_height):
    screen_width, screen_height = _grid_size(_px(screen_width), _px(screen_height))
    _surface().grid(grid, border, square_color, screen_width, screen_height)



def set_brightness(percent):
    """The display's backlight, 0 to 100 %."""
    if _display is None:
        init_display()
    return _display.set_brightness(percent)


##############################################################################
##############################################################################
#
# Touch: every finger on the screen
#

def screen():
    """The display on the DISPLAY connector, started on first use; RuntimeError when there is none."""
    if _display is None:
        init_display()
    return _display


def touches():
    """Every finger on the screen now, one row each: [[id, x, y, size], ...]; [] when nobody touches it. A finger
    keeps its id while it stays on the screen. The 7-DSI-TOUCH-A reports up to ten."""
    return screen().touches()


def touch_count():
    """How many fingers are on the screen."""
    return len(touches())


def touch_finger(n, what="x"):
    """Finger n (from 1) of the ones on the screen: its "x", "y", "size" or "id"; 0 when there are fewer fingers."""
    points = touches()
    n = int(n)
    return points[n - 1][("id", "x", "y", "size").index(what)] if 1 <= n <= len(points) else 0


def touch_max():
    """The most fingers this screen reports at once."""
    return screen().max_touches


def touch_get():
    """(pressed, x, y, gesture) of the first finger, as on the other boards; there are no gestures (0)."""
    screen()
    return _touch.read()


##############################################################################
##############################################################################
#
# Audio: the ES8311 does both directions: DAC -> NS4150B amplifier (switched by IO53) -> speaker or headphones on I2S0
# DOUT (GPIO9), the on-board microphone through its ADC on I2S0 DIN (GPIO11). One machine.I2S object runs one
# direction, so playback and recording are exclusive; switching direction tears the other down.
#

I2S_ID = 0
I2S_SCK = 12
I2S_WS = 10
I2S_SDOUT = 9
I2S_SDIN = 11
I2S_MCK = 13
AMPLIFIER = 53  # NS4150B enable, high is on; also a header pin (IO53)
MIC_GAIN_DB = 30  # ES8311 analog microphone gain (0..42 dB in 6 dB steps)

_codec = None
_mic = None
_i2s_tx = None
_i2s_rx = None
_i2s_tx_rate = 0
_i2s_tx_channels = 0
_i2s_rx_rate = 0
_volume = 60


def _amplifier(on):
    machine.Pin(AMPLIFIER, machine.Pin.OUT).value(1 if on else 0)


def _codec_get(rate):
    global _codec
    if _codec is None:
        import es8311

        _codec = es8311.ES8311(i2c(), pa=_amplifier)
        _codec.init(rate, 16, volume=_volume)
    elif _codec.rate != rate or not _codec.running:
        _codec.init(rate, 16, volume=_volume)
    return _codec


def _mic_get(rate):
    """The microphones are the ES8311's own ADC (analog mic input, DAC+ADC "both" mode): the same
    codec object as playback, with the mic gain applied."""
    global _mic
    _mic = _codec_get(rate)
    _mic.set_mic_gain(MIC_GAIN_DB)
    return _mic


def _i2s_release():
    global _i2s_tx, _i2s_rx
    if _i2s_tx is not None:
        _i2s_tx.deinit()
        _i2s_tx = None
    if _i2s_rx is not None:
        _i2s_rx.deinit()
        _i2s_rx = None


def _i2s_out(rate=16000, channels=2):
    global _i2s_tx, _i2s_tx_rate, _i2s_tx_channels
    if _i2s_rx is not None or (_i2s_tx is not None and (rate != _i2s_tx_rate or channels != _i2s_tx_channels)):
        _i2s_release()
    if _i2s_tx is None:
        I2S = machine.I2S
        _i2s_tx = I2S(I2S_ID, sck=machine.Pin(I2S_SCK), ws=machine.Pin(I2S_WS), sd=machine.Pin(I2S_SDOUT),
                      mck=machine.Pin(I2S_MCK), mode=I2S.TX, bits=16,
                      format=I2S.STEREO if channels == 2 else I2S.MONO, rate=rate, ibuf=8192)
        _i2s_tx_rate = rate
        _i2s_tx_channels = channels
    _codec_get(rate)
    return _i2s_tx


# After the microphone is switched on its level swings: up to 12000 of 32767 in the first 40 ms, a quiet room's 200 to 300
# after 200 ms (measured on the BOX, 2026-12-23). A recording that starts with that can't be made louder.
_MIC_SETTLE_MS = 200


def _i2s_in(rate=16000):
    global _i2s_rx, _i2s_rx_rate
    if _i2s_tx is not None or (_i2s_rx is not None and rate != _i2s_rx_rate):
        _i2s_release()
    if _i2s_rx is None:
        I2S = machine.I2S
        _i2s_rx = I2S(I2S_ID, sck=machine.Pin(I2S_SCK), ws=machine.Pin(I2S_WS), sd=machine.Pin(I2S_SDIN),
                      mck=machine.Pin(I2S_MCK), mode=I2S.RX, bits=16, format=I2S.STEREO, rate=rate, ibuf=16384)
        _i2s_rx_rate = rate
        _mic_get(rate)
        # the first samples are not sound yet
        settle = bytearray(2048)
        left = rate * 4 * _MIC_SETTLE_MS // 1000
        while left > 0:
            n = _i2s_rx.readinto(settle)
            if not n:
                break
            left -= n
        return _i2s_rx
    _mic_get(rate)
    return _i2s_rx


def tone_samples(freq_hz, rate=16000, amplitude=30000, min_samples=1024):
    """Whole periods of a 16-bit stereo tone, at least min_samples frames long: a softened square wave near full
    scale (bench 2026-12-13, the user chose it: a pure sine at 12000 was barely audible below ~500 Hz on the small
    speaker, a square's harmonics land where it plays). Each edge ramps over a sixteenth of the period, which takes
    off the click; the volume block still sets the loudness (the codec's DAC volume)."""
    from array import array

    period = max(2, rate // max(1, freq_hz))
    periods = max(1, (min_samples + period - 1) // period)
    n = period * periods
    half = period // 2
    ramp = max(1, period // 16)
    buf = array("h", bytearray(n * 4))
    for i in range(n):
        k = i % period
        if k < ramp:
            v = -amplitude + 2 * amplitude * k // ramp
        elif k < half:
            v = amplitude
        elif k < half + ramp:
            v = amplitude - 2 * amplitude * (k - half) // ramp
        else:
            v = -amplitude
        buf[2 * i] = v
        buf[2 * i + 1] = v
    return buf


def play_tone(freq_hz=440, ms=200, rate=16000):
    """A tone for ms milliseconds (blocking) on the sound output: the codec unless a program routed
    the Sound blocks elsewhere (set_sound_output)."""
    out = makerblocks_engines.sound_output()
    if isinstance(out, _CodecOutput):
        codec_play_tone(freq_hz, ms, rate)
    else:
        makerblocks_engines.play_tone(freq_hz, ms)


def codec_play_tone(freq_hz=440, ms=200, rate=16000):
    """A sine tone through the ES8311 codec for ms milliseconds (blocking)."""
    i2s = _i2s_out(rate, 2)
    buf = tone_samples(freq_hz, rate)
    frames = len(buf) // 2
    total = rate * ms // 1000
    done = 0
    while done < total:
        i2s.write(buf)
        done += frames


def wav_info(f):
    """(channels, rate, bits, data_offset, data_size) from an open RIFF/WAVE file."""
    import struct

    riff = f.read(12)
    if len(riff) < 12 or riff[0:4] != b"RIFF" or riff[8:12] != b"WAVE":
        raise ValueError("not a WAV file")
    channels = rate = bits = None
    while True:
        hdr = f.read(8)
        if len(hdr) < 8:
            raise ValueError("WAV without data chunk")
        cid, size = struct.unpack("<4sI", hdr)
        if cid == b"fmt ":
            fmt = f.read(size)
            _, channels, rate, _, _, bits = struct.unpack("<HHIIHH", fmt[:16])
        elif cid == b"data":
            if channels is None:
                raise ValueError("WAV data before fmt")
            return channels, rate, bits, f.tell(), size
        else:
            f.seek(size + (size & 1), 1)


def play_wav(path):
    """Play a WAV file until it ends: 16-bit PCM (mono or stereo, any rate the codec table supports), or the mono
    IMA ADPCM the editor stores a project's sounds as (/assets/sounds/<name>.wav; TODO 124)."""
    with open(_file(path), "rb") as f:
        channels, rate, bits, offset, size = wav_info(f)
        if bits == 4:
            import makerblocks_sound

            return makerblocks_sound.play_adpcm(_file(path), _i2s_out)
        if bits != 16 or channels not in (1, 2):
            raise ValueError("play_wav: only 16-bit mono/stereo PCM (got %d-bit, %d ch)" % (bits, channels))
        i2s = _i2s_out(rate, channels)
        f.seek(offset)
        buf = bytearray(4096)
        mv = memoryview(buf)
        left = size
        while left > 0:
            n = f.readinto(buf) if left >= len(buf) else f.readinto(mv[:left])
            if not n:
                break
            i2s.write(mv[:n])
            left -= n
    return size


def set_volume(percent):
    """Volume 0..100 of the sound output (the codec's DAC volume, esp_codec_dev curve)."""
    return makerblocks_engines.set_volume(percent)


def set_speaker_mute(mute=1):
    """Mute (1) or unmute (0) the speaker: the sound output's volume is held at 0 while muted and the
    amplifier is switched off; unmute brings the set volume and the amplifier back (API 1.8.0)."""
    return makerblocks_engines.set_mute(int(mute) != 0)


def codec_volume(percent):
    """Speaker volume 0..100 of the ES8311 (applied now when the codec is up)."""
    global _volume
    _volume = max(0, min(100, int(percent)))
    if _codec is not None:
        _codec.set_volume(_volume)
    return _volume


def rms_level(samples, full_scale=8000):
    """0..100 loudness of an array of 16-bit samples (RMS relative to full_scale)."""
    n = len(samples)
    if n == 0:
        return 0
    acc = 0
    for s in samples:
        acc += s * s
    rms = math.sqrt(acc / n)
    return min(100, int(rms * 100 // full_scale))


def mic_level(rate=16000):
    """0..100 microphone loudness from one 1024-sample capture."""
    from array import array

    i2s = _i2s_in(rate)
    buf = array("h", bytearray(2048))
    n = i2s.readinto(buf)
    if not n:
        return 0
    return rms_level(memoryview(buf)[: n // 2])


def wav_header(data_size, channels=2, rate=16000, bits=16):
    import struct

    block = channels * bits // 8
    return struct.pack("<4sI4s4sIHHIIHH4sI", b"RIFF", 36 + data_size, b"WAVE", b"fmt ", 16, 1,
                       channels, rate, rate * block, block, bits, b"data", data_size)


_REC_PEAK = 29000  # what record_wav raises a recording's loudest sample to (of 32767)
_REC_MAX_GAIN = 1600  # percent: a quiet room's noise stays quiet


def record_wav(path, ms=2000, rate=16000):
    """Record the microphone (stereo, 16-bit) for ms milliseconds into a WAV file. The sound goes into memory first
    and the file is written at the end: a flash write of a 4 KB chunk (64 ms of sound) took 92 ms on the BOX, so
    writing as it came let the input overflow and the recording had gaps (TODO 117, bench 2026-12-13). In between, a quiet
    recording is made louder: its loudest sample goes up to _REC_PEAK, by at most _REC_MAX_GAIN (TODO 118)."""
    i2s = _i2s_in(rate)
    total = rate * 4 * ms // 1000
    data = bytearray(total)
    mv = memoryview(data)
    got = 0
    while got < total:
        n = i2s.readinto(mv[got:got + min(4096, total - got)])
        if not n:
            break
        got += n
    import makerblocks_adpcm

    makerblocks_adpcm.normalize(mv[:got], _REC_PEAK, _REC_MAX_GAIN)
    with open(_file(path), "wb") as f:
        f.write(wav_header(got, 2, rate, 16))
        f.write(mv[:got])
    return got


def audio_off():
    """Stop I2S, mute the amplifier and suspend the codec."""
    global _codec, _mic
    _i2s_release()
    if _codec is not None:
        try:
            _codec.suspend()
        except OSError:
            pass
    _amplifier(False)
    _codec = None
    _mic = None


##############################################################################
##############################################################################
#
# The microSD slot (4 bits wide; the firmware knows its pins and power): the card's files are under /sd
#

SD_DIR = "/sd"
_sd = None


def sd_mount():
    """Make the card's files available under /sd. True when they are; False without a card, or with one that is not
    FAT (exFAT is not read)."""
    global _sd
    if _sd is not None:
        return True
    try:
        card = machine.SDCard()
    except OSError:
        return False
    try:
        os.mount(card, SD_DIR)
    except OSError:
        card.deinit()
        return False
    _sd = card
    return True


def sd_unmount():
    """Before the card is taken out."""
    global _sd
    if _sd is not None:
        os.umount(SD_DIR)
        _sd.deinit()
        _sd = None


def _file(path):
    """A path as a program writes it: a name alone is in the board's own files, "/sd/..." on the card."""
    path = str(path)
    if path.startswith(SD_DIR + "/") and not sd_mount():
        raise RuntimeError("no SD card in the slot")
    return path


##############################################################################
##############################################################################
#
# The camera on the CAMERA connector (a Raspberry Pi Camera Module 1, 2 or 3) and the pictures it gives
# (makerblocks_image.Image: the blocks' image type)
#

CAMERA_PORT = "CAMERA"
CAMERA_NAMES = {1: "Camera Module 1", 2: "Camera Module 2", 3: "Camera Module 3"}
CAMERA_SETTLE = 12  # the first frames, while the exposure and the white balance find their level

_cameras = {}  # the blocks' camera number -> the Camera Module's (this board has one connector, so one camera)


def camera_setup(n=1, model=0, port=CAMERA_PORT):
    """Start the camera on a connector as camera n of the blocks; model 1, 2 or 3 insists on that Camera Module, 0
    takes the one that is there. Returns the model."""
    import makerblocks_camera

    n, model = int(n), int(model)
    if port != CAMERA_PORT:
        raise RuntimeError("this board has no camera connector %s" % port)
    if n not in _cameras:
        for other in _cameras:
            raise RuntimeError("the %s connector is camera %d already" % (port, other))
        i2c(1)  # the connector's control lines are the board's I2C bus
        found = makerblocks_camera.find(I2C_ID)
        if not found:
            raise RuntimeError("no camera on the %s connector" % port)
        if not model or found == model:
            makerblocks_camera.open(I2C_ID)
            _cameras[n] = found
            for _ in range(CAMERA_SETTLE):
                makerblocks_camera.capture(16, 16)
    else:
        found = _cameras[n]
    if model and found != model:
        raise RuntimeError("the camera on the %s connector is a %s" % (port, CAMERA_NAMES[found]))
    return found


def camera_picture(n=1, width=320, height=240):
    """What camera n sees now, as an image: the middle of its view, scaled, nothing stretched."""
    import makerblocks_camera

    if int(n) not in _cameras:
        raise RuntimeError("camera %d is not set up: use its 'set up camera' block first" % int(n))
    return makerblocks_camera.capture(int(width), int(height))


def camera_stop(n=1):
    if _cameras.pop(int(n), None):
        import makerblocks_camera

        makerblocks_camera.close()


def load_image(path):
    """The picture (JPEG or BMP) in a file as an image ("/sd/..." on the SD card)."""
    import makerblocks_image

    with open(_file(path), "rb") as f:
        return makerblocks_image.decode(f.read())


def _image(image):
    import makerblocks_image

    if not isinstance(image, makerblocks_image.Image):
        raise TypeError("this block needs an image: put a picture from the camera, or a variable with one, in it")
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


def image_faces(image):
    """The faces in an image as a 2D array, the surest first: [[x, y, width, height, certainty], ...], x and y the
    middle of the face, the certainty in per cent. The first call loads the model, which takes a moment."""
    import makerblocks_vision

    return makerblocks_vision.faces(_image(image).rgb())


def image_hands(image):
    """The hands in an image as a 2D array, the surest first: [[x, y, width, height, certainty, gesture], ...]."""
    import makerblocks_vision

    return makerblocks_vision.hands(_image(image).rgb())


def image_gesture(image):
    """The gesture of the surest hand in an image: "1" to "5" fingers, "thumb up", "thumb down", "ok", "call me" or
    "none"; "" without a hand."""
    hands = image_hands(image)
    return hands[0][5] if hands else ""


def image_qr(image):
    """The text of a QR code in an image; "" when none can be read."""
    import makerblocks_vision

    texts = makerblocks_vision.qr(_image(image))
    return texts[0] if texts else ""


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
    screen()
    show_image(image.rgb().fit(SCREEN_WIDTH, SCREEN_HEIGHT))


def save_image(image, path):
    """Save an image as a BMP file ("photo.bmp", or "/sd/photo.bmp" on the SD card)."""
    _image(image)
    with open(_file(path), "wb") as f:
        f.write(image.bmp())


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
# Engines: numbered I2C / UART / SPI / PWM instances and sound outputs on the header pins
# (makerblocks_engines, docs/design-engines-and-packs.md). Pins by silk name ("IO6") or GPIO.
#

class _CodecOutput:
    """The ES8311 + NS4150B as a sound output: tones, volume and sampled PCM over I2S."""

    sampled = True
    TONE_RATE = 16000
    TONE_TICK_MS = 20
    TONE_SLICE_BYTES = 1600  # 25 ms of 16 kHz stereo 16-bit: a little more than a tick, so the DMA never runs dry

    def __init__(self):
        self._tone = None  # the running tone_start()'s samples (bytes), fed by the timer
        self._tone_pos = 0
        self._tone_timer = None

    def tone(self, freq, ms):
        self.tone_stop()
        codec_play_tone(int(freq), int(ms))

    def tone_start(self, freq):
        """Start a tone and return (\"start tone\"; tone_stop() ends it): a 20 ms soft timer writes the next slice
        each tick, as sampled sound is fed (the output had no tone_start before and the engines fell back to a
        blocking 10 s tone). Not I2S's irq mode: in MicroPython 1.24 irq(None) deletes its background task even
        inside i2s_channel_write, the lock stays taken and the next deinit hangs the board (bench 2026-12-13)."""
        freq = int(freq)
        self.tone_stop()
        if freq <= 0:
            return
        _i2s_out(self.TONE_RATE, 2)
        self._tone = memoryview(bytes(tone_samples(freq, self.TONE_RATE)))
        self._tone_pos = 0
        self._tone_feed(None)
        self._tone_feed(None)  # two slices queued before the first tick
        t = machine.Timer(-1)
        t.init(mode=machine.Timer.PERIODIC, period=self.TONE_TICK_MS, callback=self._tone_feed)
        self._tone_timer = t

    def _tone_feed(self, _):
        tone = self._tone
        if tone is None or _i2s_tx is None:
            return
        left = self.TONE_SLICE_BYTES
        while left > 0:
            n = min(left, len(tone) - self._tone_pos)
            _i2s_tx.write(tone[self._tone_pos:self._tone_pos + n])
            self._tone_pos = (self._tone_pos + n) % len(tone)
            left -= n

    def tone_stop(self):
        if self._tone_timer is not None:
            self._tone_timer.deinit()
            self._tone_timer = None
        if self._tone is None:
            return
        self._tone = None
        _i2s_release()

    def set_volume(self, percent):
        codec_volume(percent)

    def start(self, rate, channels=1):
        self.tone_stop()
        return _i2s_out(int(rate), int(channels))

    def write(self, buf):
        return _i2s_tx.write(buf) if _i2s_tx is not None else 0

    def stop(self):
        self.tone_stop()
        _i2s_release()


def _mute_hook(on):
    """set_speaker_mute(): the amplifier follows the mute state (IO53)."""
    _amplifier(not on)


# Two hardware I2C controllers, UART1 to UART4 (UART0 is the console), two hardware SPIs, eight LEDC channels, one I2S
# controller for the PDM sound output. I2C #1 is the board's own bus.
makerblocks_engines.configure(pin_names=PIN_NAMES, pin_map=PIN_MAP,
                              hw={"i2c": (0, 1), "uart": (1, 2, 3, 4), "spi": (1, 2), "pdm": (0,)},
                              defaults={"i2c": {1: {"sda": "IO7", "scl": "IO8", "freq": 400000}}},
                              builtin_outputs={"codec": _CodecOutput}, pwm_channels=8, mute_hook=_mute_hook)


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
    """I2C #n on two header pins (#1 and #2 are hardware controllers, #3.. software); freq in Hz or kHz."""
    return makerblocks_engines.enable_i2c(n, sda, scl, freq)


def i2c(n=1):
    """The shared machine.I2C of I2C #n; #1 is the board's own bus, SDA IO7 / SCL IO8, without an enable."""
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
    """UART #n (1 to 4) on two header pins."""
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
