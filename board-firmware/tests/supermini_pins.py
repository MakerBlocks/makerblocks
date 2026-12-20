# board: MAKERGOC3SUPERMINI
# The SuperMini's own parts of makerblocks.py against the fake machine: the pin map (IO0..IO10, IO20, IO21 by GPIO
# number), ADC on IO0..IO4, the LED on GPIO8 (lit when low), the one button (BOOT, GPIO9) and the engines' hardware.
import machine
import utime
import makerblocks as sp

print("API_VERSION", sp.API_VERSION, "require_api 1.9", sp.require_api("1.9"))
print("no display", [n for n in ("init_display", "clear_screen", "draw_rectangle", "sprite_create") if hasattr(sp, n)])

# ---- pins: the pin id is the GPIO number --------------------------------------------------------------------------
print("PIN_MAP", sorted(sp.PIN_MAP.items()), "invert", sp.PIN_INVERT, "adc", sp.ADC_PINS)
print("PIN_NAMES", sorted(sp.PIN_NAMES.items()))
for gpio in (0, 4, 10, 20, 21):
    sp.set_pin(gpio, 1)
    hi = machine.Pin.levels[gpio]
    sp.set_pin(gpio, 0)
    print("set_pin", gpio, "levels", hi, machine.Pin.levels[gpio])
for n in (11, 18, 19):
    try:
        sp.set_pin(n, 1)
    except RuntimeError as e:
        print("set_pin(%d) RuntimeError: %s" % (n, e))
machine.ADC.values[3] = 65535
print("read_analog(3) full", sp.read_analog(3))
try:
    sp.read_analog(5)
except RuntimeError as e:
    print("read_analog(5) RuntimeError:", e)

# ---- the LED: GPIO8, lit when low ----------------------------------------------------------------------------------
sp.set_led(1)
print("set_led(1) -> GPIO8", machine.Pin.levels[8])
sp.set_led(0)
print("set_led(0) -> GPIO8", machine.Pin.levels[8])
sp.board_setup()
print("board_setup leaves the LED off", machine.Pin.levels[8])

# ---- the button: BOOT on GPIO9, button 1; there is no button 2 -----------------------------------------------------
print("irq pins before", sorted(machine.Pin.handlers.keys()))
print("get_button idle", sp.get_button(1), sp.get_button(2))
print("irq pins after", sorted(machine.Pin.handlers.keys()), "edges",
      machine.Pin.handlers[9][0] == machine.Pin.IRQ_FALLING | machine.Pin.IRQ_RISING)


def edge(level, wait=True):
    if wait:
        utime.sleep_ms(sp.BUTTON_DEBOUNCE_MS + 10)
    machine.Pin.set_level(9, level)
    machine.Pin.trigger(9)


edge(0)
print("press: pressed", sp.get_button(1), sp.get_button(1), "released", sp.get_button(1, "released"), "button 2", sp.get_button(2))
edge(1)
print("release: pressed", sp.get_button(1), "released", sp.get_button(1, "released"), sp.get_button(1, "released"))
edge(0)
edge(1, wait=False)
print("bounce ignored: pressed", sp.get_button(1), "released", sp.get_button(1, "released"))
edge(1)
calls = []
sp.set_button_callback(1, lambda: calls.append("pressed"))
sp.set_button_callback(2, lambda: calls.append("never"))
edge(0)
print("callback", calls, "flag left clear", sp.get_button(1))
print("unknown event", sp.get_button(1, "held"))

# ---- engines: I2C #1 on IO6/IO7 without an enable, SPI #1 is the hardware SPI (machine.SPI(1)) --------------------
i2c = sp.i2c(1)
print("i2c(1)", type(i2c).__name__, i2c.id, i2c.sda, i2c.scl)
sp.enable_spi(1, "IO4", "IO10", "IO5")
s = machine.SPI.instances[-1]
print("spi #1", type(s).__name__, s.id, s.sck, s.mosi, s.miso)
sp.enable_spi(2, "IO0", "IO1")
print("spi #2", type(machine.SPI.instances[-1]).__name__)
