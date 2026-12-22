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

API_VERSION = "1.9.0"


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
PIN_MAP = {g: g for g in (0, 1, 2, 3, 4, 5, 6, 7, 8, 20, 21, 22, 23, 24, 25, 26, 27, 32, 33, 36, 45, 46, 47, 48, 53, 54)}
PIN_NAMES = {g: "IO%d" % g for g in PIN_MAP.values()}
PIN_INVERT = False
# Header pins with an ADC channel (ESP32-P4: ADC1 is GPIO16..23, ADC2 GPIO49..54).
ADC_PINS = (20, 21, 22, 23, 53, 54)
PWM_FREQ = 1000

_pwm = {}  # gpio -> machine.PWM while a pin is under PWM

# Two hardware I2C controllers, UART1 to UART4 (UART0 is the console), two hardware SPIs, eight LEDC channels, one I2S
# controller for the PDM sound output. I2C #1 is the board's own bus.
makerblocks_engines.configure(pin_names=PIN_NAMES, pin_map=PIN_MAP,
                              hw={"i2c": (0, 1), "uart": (1, 2, 3, 4), "spi": (1, 2), "pdm": (0,)},
                              defaults={"i2c": {1: {"sda": "IO7", "scl": "IO8", "freq": 400000}}},
                              builtin_outputs={}, pwm_channels=8)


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
# The DSI display and its touch screen (dsi_panel.py): Waveshare's 7-DSI-TOUCH-A or 10.1-DSI-TOUCH-A
#

_screen = None


def screen():
    """The display on the DISPLAY connector, started on first use; RuntimeError when there is none."""
    global _screen
    if _screen is None:
        import dsi_panel

        _screen = dsi_panel.DSIPanel(i2c(1))
    return _screen


def touches():
    """Every finger on the screen now, one row each: [[id, x, y, size], ...]; [] when nobody touches it. A finger
    keeps its id while it stays on the screen. The panels report up to ten."""
    return screen().touches()


def touch_count():
    """How many fingers are on the screen."""
    return len(touches())


def touch_max():
    """The most fingers this screen reports at once."""
    return screen().max_touches


def set_brightness(percent):
    """The display's backlight, 0 to 100 %."""
    return screen().set_brightness(percent)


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
