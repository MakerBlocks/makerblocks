# board: ESP32C6DEVKIT
# The firmware of the ESP32-C6-DevKitC-1 and the nanoESP32-C6: info(), the header pins by GPIO number, ADC on IO0..IO6, the
# WS2812 on GPIO8, BOOT as button 1, the engines' hardware, MakeCode's buttons and the API table without drawing.
import json
import machine
import utime
import makerblocks as sp
import makerblocks_board as sb
import makerblocks_microbit as mb

d = sb.info_dict("ESP32-C6-DevKitC-1 / nanoESP32-C6 (version 51c793e3bd) with ESP32C6", "1.29.0")
print(d["board"], d["version"], d["micropython"], sorted(d.keys()))
print("features", d["features"])
print("pins as many as said", "pins-%d" % len(sp.PIN_MAP) in d["features"])
api = json.loads(sb.api())
f = api["modules"]["makerblocks"]["functions"]
print("api", api["board"], api["apiVersion"] == sp.API_VERSION, "no drawing", [n for n in ("draw_line", "init_display") if n in f])
print("led", f["set_led"], f["set_led_color"])

# ---- pins: the pin id is the GPIO number; not the USB's (12, 13) and the console's (16, 17) ----------------------
print("PIN_MAP", sorted(sp.PIN_MAP.items()), "adc", sp.ADC_PINS)
print("PIN_NAMES", sorted(sp.PIN_NAMES.values()))
for gpio in (0, 11, 15, 18, 23):
    sp.set_pin(gpio, 1)
    hi = machine.Pin.levels[gpio]
    sp.set_pin(gpio, 0)
    print("set_pin", gpio, "levels", hi, machine.Pin.levels[gpio])
for n in (12, 13, 14, 16, 17, 24):
    try:
        sp.set_pin(n, 1)
        print("set_pin", n, "was taken")
    except RuntimeError:
        print("set_pin", n, "refused")
machine.ADC.values[6] = 65535
print("read_analog(6) full", sp.read_analog(6))
try:
    sp.read_analog(7)
except RuntimeError as e:
    print("read_analog(7) RuntimeError:", e)

# ---- the LED ------------------------------------------------------------------------------------------------------
import led
import neopixel

sp.board_setup()
print("off", led.value(), led._np[0], "on GPIO", led.LED_PIN)
sp.set_led(1)
print("on", led.value(), led._np[0])
sp.set_led_color(0x102030)
print("colour", led._np[0])
sp.set_led(0)
sp.set_led(1)
print("the same colour again", led._np[0])
sp.set_led_color(0)
print("black is off", led.value())


# ---- the button: BOOT on GPIO9, button 1 ----------------------------------------------------------------------------
def edge(level):
    utime.sleep_ms(sp.BUTTON_DEBOUNCE_MS + 10)
    machine.Pin.set_level(9, level)
    machine.Pin.trigger(9)


print("idle", sp.get_button(1), sp.get_button(2))
edge(0)
print("pressed", sp.get_button(1), sp.get_button(1), "button 2", sp.get_button(2))
edge(1)
print("released", sp.get_button(1, "released"), sp.get_button(1, "released"))
print("MakeCode's buttons", mb.buttons(lambda pressed: None))

# ---- engines ---------------------------------------------------------------------------------------------------------
i2c = sp.i2c(1)
print("i2c(1)", type(i2c).__name__, i2c.id, i2c.sda, i2c.scl)
sp.enable_uart(1, "IO18", "IO19")
u = sp.uart(1)
print("uart(1)", type(u).__name__, u.id)
try:
    sp.enable_uart(2, "IO20", "IO21")
except (RuntimeError, ValueError) as e:
    print("uart 2:", e)
sp.enable_spi(1, "IO4", "IO10", "IO5")
s = machine.SPI.instances[-1]
print("spi #1", type(s).__name__, s.id, s.sck, s.mosi, s.miso)
