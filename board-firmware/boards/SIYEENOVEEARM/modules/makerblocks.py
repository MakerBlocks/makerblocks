name = "makerblocks"

# The block API of the siyeenove eArm (E1R0000: an ESP32-C3-MINI-1 board with four servos, two joysticks, a buzzer and no
# display). Built from the ESP32-C3 SuperMini's module (boards/MAKERGOC3SUPERMINI/modules/makerblocks.py): the pin map,
# the buttons (the joysticks', pressed in) and the buzzer are this board's, and the arm is in arm.py. The pins come from the maker's
# schematic.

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
    """Nothing to bring up: the arm moves with its first move only, the joysticks are read when they are asked."""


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
# LED/PIN Handlers
#

# The pads by GPIO number, which is also a Pins block's pin id. The engine functions (makerblocks_engines) take a name or the id.
# - IO4 to IO7 are the arm's servos, IO0, IO1 and IO10 joystick 1, IO2, IO3 and IO8 joystick 2: free only while those are
#   unplugged. IO18 and IO19 are free, on the servo header with 5 V beside them.
# - IO2 and IO8 decide how the chip starts: nothing may hold them low while the board resets.
# - IO9 is the buzzer. IO20 and IO21 are the USB socket's serial line, which is the console.
# Levels are plain (1 = pad high).
PIN_MAP = {g: g for g in (0, 1, 2, 3, 4, 5, 6, 7, 8, 10, 18, 19)}
PIN_NAMES = {g: "IO%d" % g for g in PIN_MAP}
PIN_INVERT = False
# Pins with an ADC channel: ESP32-C3 ADC1 covers GPIO0..4 only (GPIO5 is ADC2, unusable next to Wi-Fi).
ADC_PINS = (0, 1, 2, 3, 4)
PWM_FREQ = 1000

_pwm = {}  # gpio -> machine.PWM while a pin is under PWM


class _BoardBuzzer(makerblocks_engines.Buzzer):
    """The buzzer behind two transistors that turn the signal over: it has current while the pin is low, so at rest the pin is
    let go and pulled up."""

    def tone_start(self, freq):
        freq = int(freq)
        if freq <= 0 or self.volume <= 0:
            self.tone_stop()
            return
        duty = 65535 - makerblocks_engines.TONE_DUTY * min(100, self.volume) // 100
        if self._pwm is None:
            self._pwm = machine.PWM(machine.Pin(self.gpio), freq=freq, duty_u16=duty)
        else:
            self._pwm.freq(freq)
            self._pwm.duty_u16(duty)

    def tone_stop(self):
        self.deinit()
        machine.Pin(self.gpio, machine.Pin.IN, machine.Pin.PULL_UP)


BUZZER_PIN = 9
# One hardware I2C (I2C0), UART1 (UART0 is the console), the one free hardware SPI and one I2S controller for the PDM sound
# output. The chip has six PWM channels: four for the servos and one for the buzzer leave one. The buzzer on the board (beeper) is
# the sound output until a program adds another.
makerblocks_engines.configure(pin_names=PIN_NAMES, pin_map=PIN_MAP, hw={"i2c": (0,), "uart": (1,), "spi": (1,), "pdm": (0,)},
                           defaults={"i2c": {1: {"sda": "IO18", "scl": "IO19", "freq": 100000}}},
                           builtin_outputs={"beeper": lambda: _BoardBuzzer(BUZZER_PIN)}, pwm_channels=6)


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
    """Capacitive touch state of a pin: the ESP32-C3 has no touch peripheral."""
    _gpio(pin_number)
    raise RuntimeError("no touch pads on this board")


##############################################################################
##############################################################################
#
# Button related functions
#
# The two joysticks, pressed in: button 1 is the left one's (IO10), 2 the right one's (IO8), active low with a pull-up. Both edges
# raise the interrupt; the handler waits BUTTON_SETTLE_MS for the contact to settle, reads the pad and reports a change of state
# only (pressed, released); edges within BUTTON_DEBOUNCE_MS of an accepted change are bounce. get_button(n, event) hands each
# event out once.

BUTTON_GPIOS = (10, 8)
BUTTON_DEBOUNCE_MS = 50
BUTTON_SETTLE_MS = 5
# MakeCode extensions (makerblocks_microbit.py): the micro:bit's buttons A and B are the joysticks; there is no logo.
_CODAL_BUTTONS = BUTTON_GPIOS

_buttons = None  # per button: [machine.Pin, down, pressed, released, time of the last change, callback]


def _btns():
    if _buttons is None:
        button_setup_event_handler()
    return _buttons


def get_button( button_number, event="pressed" ):
    """1 once per event of joystick 1 (left) or 2 (right): "pressed" (pushed in) or "released", both debounced; else 0. Not a
    live read of the pad."""
    b = _btns()
    slot = {"pressed": 2, "released": 3}.get(event)
    if button_number not in (1, 2) or slot is None:
        return 0
    b = b[button_number - 1]
    v = b[slot]
    b[slot] = False
    return 1 if v else 0


def set_button_callback(button_number, _callback):
    """Call _callback() each time joystick 1 or 2 is pressed in."""
    if button_number in (1, 2):
        _btns()[button_number - 1][5] = _callback


# This is called from the IRQ via schedule
def safe_button_handler(pin):
    now = utime.ticks_ms()
    for b in _buttons:
        if b[0] is pin or b[0] == pin:
            if utime.ticks_diff(now, b[4]) < BUTTON_DEBOUNCE_MS:
                return
            utime.sleep_ms(BUTTON_SETTLE_MS)
            down = pin.value() == 0
            if down == b[1]:
                return
            b[1] = down
            b[4] = now
            if not down:
                b[3] = True
            elif b[5] is not None:
                b[2] = False
                b[5]()
            else:
                b[2] = True


# ISR cant allocate memory so we use schedule to call a function later
def button1_handler(pin):
    try:
        micropython.schedule(safe_button_handler, pin)
    except RuntimeError:
        pass  # the queue is full


def button_setup_event_handler():
    global _buttons
    t = utime.ticks_add(utime.ticks_ms(), -BUTTON_DEBOUNCE_MS)
    pins = [machine.Pin(g, machine.Pin.IN, machine.Pin.PULL_UP) for g in BUTTON_GPIOS]
    _buttons = [[p, p.value() == 0, False, False, t, None] for p in pins]
    for p in pins:
        p.irq(trigger=machine.Pin.IRQ_FALLING | machine.Pin.IRQ_RISING, handler=button1_handler)


##############################################################################
##############################################################################
#
# The arm (arm.py): joint 1 the base, 2 the rear arm, 3 the forearm, 4 the gripper; angles 0 to 180, 90 in the middle.
#

def move_joint(joint, angle, ms=1000):
    """Move a joint (1..4) to an angle (0..180) over ms milliseconds; returns when it is there."""
    import arm

    arm.move({joint: angle}, ms)


def move_arm(base, rear, fore, gripper, ms=1000):
    """Move all four joints together over ms milliseconds."""
    import arm

    arm.move({1: base, 2: rear, 3: fore, 4: gripper}, ms)


def joint_angle(joint):
    """The angle last asked of a joint (90 before its first move)."""
    import arm

    return arm.angle(joint)


def relax_arm(joint=0):
    """Stop driving a joint (1..4) or all of them (0): it holds nothing any more, and the arm may sink."""
    import arm

    arm.relax(joint)


def joystick(n, axis="x"):
    """How far joystick 1 (left) or 2 (right) is pushed: "x" -100 (left) to 100 (right), "y" -100 (down) to 100 (up)."""
    import arm

    return arm.joystick(n, axis)


def steer_arm():
    """Let the joysticks move the arm a little; for a loop."""
    import arm

    arm.steer()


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
# Engines: numbered I2C / UART / SPI / PWM instances and sound outputs on the header pins
# (makerblocks_engines, docs/design-engines-and-packs.md). Pins by silk name ("IO18") or GPIO.
#

def pin_gpio(pin):
    """GPIO number of a header pad ("IO18" or 18); RuntimeError for a pad that is not on the header."""
    return makerblocks_engines.pin_gpio(pin)


def pin_name(gpio):
    return makerblocks_engines.pin_name(gpio)


def engines():
    return makerblocks_engines.engines()


def disable(kind, n=1):
    """Release an engine ("i2c", "uart", "spi", "pwm", "buzzer" or a pack's kind) and its pins."""
    makerblocks_engines.disable(kind, n)


def enable_i2c(n, sda, scl, freq=100000):
    """I2C #n on two header pins (#1 is the hardware controller, #2.. software); freq in Hz or kHz."""
    return makerblocks_engines.enable_i2c(n, sda, scl, freq)


def i2c(n=1):
    """The shared machine.I2C of I2C #n; #1 exists on SDA IO18 / SCL IO19 without an enable."""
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
    """UART #n on two header pins: #1 is UART1."""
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
