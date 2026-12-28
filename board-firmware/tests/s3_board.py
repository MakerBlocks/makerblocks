# board: ESP32S3DEVKIT
# The firmware of the ESP32-S3-DevKitC-1 and the Freenove ESP32-S3 WROOM Lite: info(), the header pins by GPIO number, ADC on
# IO1..IO10, touch on IO1..IO14, the WS2812 on GPIO48 or 38, BOOT as button 1, the engines' hardware, MakeCode's buttons.
import json
import machine
import utime
import makerblocks as sp
import makerblocks_board as sb
import makerblocks_microbit as mb

d = sb.info_dict("ESP32-S3-DevKitC-1 / Freenove ESP32-S3 WROOM Lite (version 51c793e3bd) with ESP32S3", "1.29.0")
print(d["board"], d["version"], d["micropython"], sorted(d.keys()))
print("features", d["features"])
print("pins as many as said", "pins-%d" % len(sp.PIN_MAP) in d["features"])
api = json.loads(sb.api())
f = api["modules"]["makerblocks"]["functions"]
print("api", api["board"], api["apiVersion"] == sp.API_VERSION, "no drawing", [n for n in ("draw_line", "init_display") if n in f])

# ---- pins: the pin id is the GPIO number; not the USB's (19, 20), the PSRAM's (35..37) and the console's (43, 44) ----
print("PIN_MAP", sorted(sp.PIN_MAP.items()))
print("adc", sp.ADC_PINS, "touch", sp.TOUCH_PINS)
for gpio in (0, 18, 21, 38, 48):
    sp.set_pin(gpio, 1)
    hi = machine.Pin.levels[gpio]
    sp.set_pin(gpio, 0)
    print("set_pin", gpio, "levels", hi, machine.Pin.levels[gpio])
for n in (19, 20, 22, 35, 36, 37, 43, 44, 49):
    try:
        sp.set_pin(n, 1)
        print("set_pin", n, "was taken")
    except RuntimeError:
        print("set_pin", n, "refused")
machine.ADC.values[10] = 65535
print("read_analog(10) full", sp.read_analog(10))
for n in (0, 11):
    try:
        sp.read_analog(n)
    except RuntimeError as e:
        print("read_analog(%d) RuntimeError:" % n, e)

# ---- touch: against the lowest reading of the pin, whatever wire is on it --------------------------------------------
machine.TouchPad.values[4] = 30000
print("untouched", sp.pin_touched(4), sp.pin_touched(4))
machine.TouchPad.values[4] = 36000
print("a little more", sp.pin_touched(4))
machine.TouchPad.values[4] = 60000
print("touched", sp.pin_touched(4), sp.pin_touched(4))
machine.TouchPad.values[4] = 29000
print("released", sp.pin_touched(4))
machine.TouchPad.values[5] = 90000
print("a finger on it from the start", sp.pin_touched(5))
machine.TouchPad.values[5] = 40000
print("released", sp.pin_touched(5))
machine.TouchPad.values[5] = 90000
print("touched", sp.pin_touched(5))
for n in (0, 15, 19):
    try:
        sp.pin_touched(n)
    except RuntimeError as e:
        print("pin_touched(%d) RuntimeError:" % n, e)

# ---- the LED: GPIO48, or 38 by the board setting ---------------------------------------------------------------------
import led
import makerblocks_settings

print("LED on", led.pin())
for value in ("38", "7", "x", "48"):
    makerblocks_settings.set("led-pin", value)
    print("setting", value, "LED on", led.pin())
makerblocks_settings.set("led-pin", "38")
sp.board_setup()
print("off", led.value(), led._np[0], "on", led._np.pin.id)
sp.set_led_color(0x102030)
print("colour", led._np[0])
sp.set_led(0)
sp.set_led(1)
print("the same colour again", led._np[0])
makerblocks_settings.reset("led-pin")
print("reset: LED on", led.pin())


# ---- the button: BOOT on GPIO0, button 1 ----------------------------------------------------------------------------
def edge(level):
    utime.sleep_ms(sp.BUTTON_DEBOUNCE_MS + 10)
    machine.Pin.set_level(0, level)
    machine.Pin.trigger(0)


print("idle", sp.get_button(1), sp.get_button(2))
edge(0)
print("pressed", sp.get_button(1), sp.get_button(1), "button 2", sp.get_button(2))
edge(1)
print("released", sp.get_button(1, "released"), sp.get_button(1, "released"))
print("MakeCode's buttons", mb.buttons(lambda pressed: None))

# ---- engines: two of each in hardware, then software ---------------------------------------------------------------------
i2c = sp.i2c(1)
print("i2c(1)", type(i2c).__name__, i2c.id, i2c.sda, i2c.scl)
for n, sda, scl in ((2, "IO10", "IO11"), (3, "IO12", "IO13")):
    sp.enable_i2c(n, sda, scl)
    print("i2c(%d)" % n, type(sp.i2c(n)).__name__)
for n, tx, rx in ((1, "IO17", "IO18"), (2, "IO15", "IO16")):
    sp.enable_uart(n, tx, rx)
    print("uart(%d)" % n, sp.uart(n).id)
try:
    sp.enable_uart(3, "IO41", "IO42")
except (RuntimeError, ValueError) as e:
    print("uart 3:", e)
for n, pins in ((1, ("IO4", "IO5", "IO6")), (2, ("IO38", "IO39", "IO40"))):
    sp.enable_spi(n, *pins)
    s = machine.SPI.instances[-1]
    print("spi #%d" % n, type(s).__name__, s.id, s.sck, s.mosi, s.miso)
