# board: ESP32WROOM32E
# The firmware of the boards with an ESP32-WROOM-32E module: info(), the header pins by GPIO number, the four that can only be read,
# ADC and touch (this chip's readings fall), the LED by the board setting, BOOT as button 1, the engines' hardware.
import json
import machine
import utime
import makerblocks as sp
import makerblocks_board as sb
import makerblocks_microbit as mb

d = sb.info_dict("ESP32-WROOM-32E board (version 51c793e3bd) with ESP32", "1.30.0")
print(d["board"], d["version"], d["micropython"], sorted(d.keys()))
print("features", d["features"])
print("pins as many as said", "pins-%d" % len(sp.PIN_MAP) in d["features"])
api = json.loads(sb.api())
print("api", api["board"], api["apiVersion"] == sp.API_VERSION)

# ---- pins: not the flash's (6..11) and the console's (1, 3) ---------------------------------------------------------------------
print("pins", sorted(sp.PIN_MAP))
for gpio in (0, 16, 33):
    sp.set_pin(gpio, 1)
    hi = machine.Pin.levels[gpio]
    sp.set_pin(gpio, 0)
    print("set_pin", gpio, "levels", hi, machine.Pin.levels[gpio])
for n in (1, 3, 6, 11, 20, 24, 37):
    try:
        sp.set_pin(n, 1)
        print("set_pin", n, "was taken")
    except RuntimeError:
        print("set_pin", n, "refused")
for fn in (sp.set_pin, sp.set_pwm):
    try:
        fn(34, 1)
    except RuntimeError as e:
        print("RuntimeError:", e)
machine.Pin.set_level(34, 1)
print("read_pin(34)", sp.read_pin(34))
machine.ADC.values[36] = 65535
print("read_analog(36) full", sp.read_analog(36))
try:
    sp.read_analog(4)
except RuntimeError as e:
    print("RuntimeError:", e)

# ---- touch: against the highest reading of the pin -----------------------------------------------------------------------------
machine.TouchPad.values[4] = 80
print("untouched", sp.pin_touched(4), sp.pin_touched(4))
machine.TouchPad.values[4] = 70
print("a little less", sp.pin_touched(4))
machine.TouchPad.values[4] = 14
print("touched", sp.pin_touched(4), sp.pin_touched(4))
machine.TouchPad.values[4] = 85
print("released", sp.pin_touched(4))
try:
    sp.pin_touched(5)
except RuntimeError as e:
    print("RuntimeError:", e)

# ---- the LED: RGB on GPIO16, an ordinary one on GPIO2, or none -----------------------------------------------------------------
import led
import makerblocks_settings

machine.Pin.levels.pop(2, None)
for value in ("none", "2", "16", "x"):
    makerblocks_settings.set("led-pin", value)
    print("setting", value, "LED on", led.pin(), "lit", led.on(), "GPIO2", machine.Pin.levels.get(2), "RGB", led._np and led._np[0])
    led.off()
makerblocks_settings.reset("led-pin")
sp.set_led_color(0x102030)
print("colour on", led.pin(), led._np[0])
sp.board_setup()
print("off", led.value(), led._np[0])


# ---- the button: BOOT on GPIO0, button 1 ----------------------------------------------------------------------------
def edge(level):
    utime.sleep_ms(sp.BUTTON_DEBOUNCE_MS + 10)
    machine.Pin.set_level(0, level)
    machine.Pin.trigger(0)


print("idle", sp.get_button(1), sp.get_button(2))
edge(0)
print("pressed", sp.get_button(1), sp.get_button(1))
edge(1)
print("released", sp.get_button(1, "released"))
print("MakeCode's buttons", mb.buttons(lambda pressed: None))

# ---- engines ---------------------------------------------------------------------------------------------------------
i2c = sp.i2c(1)
print("i2c(1)", type(i2c).__name__, i2c.id, i2c.sda, i2c.scl)
sp.enable_i2c(2, "IO25", "IO26")
print("i2c(2)", type(sp.i2c(2)).__name__)
for n, tx, rx in ((1, "IO17", "IO16"), (2, "IO19", "IO18")):
    sp.enable_uart(n, tx, rx)
    print("uart(%d)" % n, sp.uart(n).id)
sp.enable_spi(1, "IO14", "IO13", "IO12")
s = machine.SPI.instances[-1]
print("spi #1", type(s).__name__, s.id, s.sck, s.mosi, s.miso)
