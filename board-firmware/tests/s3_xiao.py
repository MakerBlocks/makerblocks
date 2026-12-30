# board: ESP32S3DEVKIT
# The XIAO ESP32S3 on the ESP32-S3 boards' firmware: use_board() gives it its pins, their names, its one-colour LED and its I2C pins,
# and takes GPIO43 and 44 from the console; the board remembers it for its next starts.
import machine
import makerblocks as sp
import makerblocks_settings
import led
import xiao

U0_INT, U0_RX = 0x6000000C, 0x60004184

# ---- before a program says so: the DevKitC-1's pins, and nothing is taken from the console -----------------------------------
xiao.boot()
print("a board that is no XIAO:", machine.mem32, 43 in sp.PIN_MAP)
try:
    sp.use_board("esp32-s3-devkitc-1")
except RuntimeError as e:
    print("RuntimeError:", e)
print("still", len(sp.PIN_MAP), "pins,", makerblocks_settings.get("board"))

# ---- the XIAO ------------------------------------------------------------------------------------------------------------------
sp.use_board("xiao-esp32s3")
print("pins", sorted(sp.PIN_MAP.items()))
print("names", [sp.PIN_NAMES[g] for g in sorted(sp.PIN_NAMES)])
print("console", [hex(machine.mem32[a]) for a in (U0_INT, U0_RX)], "remembered", makerblocks_settings.get("board"))
for gpio in (43, 44):
    sp.set_pin(gpio, 1)
    hi = machine.Pin.levels[gpio]
    sp.set_pin(gpio, 0)
    print("set_pin", gpio, "levels", hi, machine.Pin.levels[gpio])
for n in (0, 10, 21, 48):
    try:
        sp.set_pin(n, 1)
        print("set_pin", n, "was taken")
    except RuntimeError as e:
        print("RuntimeError:", e)
i2c = sp.i2c(1)
print("i2c(1)", i2c.sda, i2c.scl)
sp.enable_uart(1, "D6", "D7")
print("uart(1)", sp.uart(1).id)

# ---- its LED is lit while the pin is low, in whatever colour ---------------------------------------------------------------------
for what, do in (("off", lambda: sp.set_led(0)), ("on", lambda: sp.set_led(1)), ("black", lambda: sp.set_led_color(0)),
                 ("a colour", lambda: sp.set_led_color(0x102030)), ("off", lambda: sp.set_led(0))):
    do()
    print("LED", what, machine.Pin.levels[21], led.value())
print("no RGB LED was touched:", led._np is None, 48 in machine.Pin.levels)

# ---- the next start: the pins are free before the program, unless something like a serial chip holds pin 44 high ------------------
for level in (1, 0):
    machine.mem32.clear()
    machine.Pin.set_level(44, level)
    xiao.boot()
    print("pin 44 at", level, "at the start: console", "off" if machine.mem32 else "on")
