# board: ESP32C3OLED042
# The ESP32-C3 board with a 0.42" OLED: identity, the pads, the LED, the button, and the I2C bus that the screen shares with
# other devices (makerblocks_engines, own_i2c).
import json
import machine
import makerblocks as sp
import makerblocks_board as sb

print(sb.BOARD, sb.FEATURES)
d = sb.info_dict("ESP32-C3 OLED 0.42 (version 51c793e3bd) with ESP32C3", "1.29.0")
print(sorted(d.keys()), d["version"], json.loads(sb.info())["api"] == sp.API_VERSION)


def fails(what, fn, *args):
    try:
        print(what, "->", fn(*args))
    except RuntimeError as e:
        print(what, "RuntimeError:", e)


# ---- pads ----------------------------------------------------------------------------------------------------------
sp.set_pin(10, 1)
print("IO10", machine.Pin.levels[10], "pads", sorted(sp.PIN_MAP))
fails("set_pin(5)", sp.set_pin, 5, 1)
fails("set_pwm(6)", sp.set_pwm, 6, 100)
fails("PWM on IO5", sp.enable_pwm, 1, "IO5")
fails("UART on IO6", sp.enable_uart, 1, "IO7", "IO6")
sp.set_led(1)
print("LED on: GPIO8", machine.Pin.levels[8])
sp.set_led(0)
print("LED off: GPIO8", machine.Pin.levels[8])
print("button", sp.get_button(1), sp.get_button(2), "on", list(machine.Pin.handlers))

# ---- one I2C bus for the screen and for I2C #1 ------------------------------------------------------------------------
bus = sp._screen_i2c()
print("bus", bus.id, bus.sda, bus.scl, bus.freq)
print("I2C #1 is the screen's", sp.i2c(1) is bus, sp.engines())
print("enabled again on its pins", sp.enable_i2c(1, "IO5", "IO6", 100) is bus, "still at", bus.freq)
fails("the wires crossed", sp.enable_i2c, 1, "IO6", "IO5")
fails("one wire of it", sp.enable_i2c, 2, "IO5", "IO7")
fails("#2 on it as well", sp.enable_i2c, 2, "IO5", "IO6")
stopped = []
bus.deinit = lambda: stopped.append(1)
other = sp.enable_i2c(1, "IO0", "IO1")
print("moved to other pins", type(other).__name__, "the screen's bus stopped", bool(stopped), sp._screen_i2c() is bus)
sp.disable("i2c", 1)
print("back", sp.i2c(1) is bus, "stopped", bool(stopped), "controllers made", len(machine.I2C.instances))
