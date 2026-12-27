# board: ESP32S3DEVKITR2
# The firmware of the ESP32-S3 boards with an N8R2 module: everything is the other ESP32-S3 boards' (s3_board.py) but the
# board's name and the three pins their memory needs and this one's does not.
import json
import machine
import makerblocks as sp
import makerblocks_board as sb

d = sb.info_dict("ESP32-S3 N8R2 board (version 51c793e3bd) with ESP32S3", "1.29.0")
print(d["board"], d["version"], d["micropython"])
print("features", d["features"])
print("pins as many as said", "pins-%d" % len(sp.PIN_MAP) in d["features"])
print("api", json.loads(sb.api())["board"])
print("pins", sorted(sp.PIN_MAP))
for gpio in (35, 36, 37):
    sp.set_pin(gpio, 1)
    hi = machine.Pin.levels[gpio]
    sp.set_pin(gpio, 0)
    print("set_pin", gpio, "levels", hi, machine.Pin.levels[gpio])
for n in (19, 20, 26, 43, 44):
    try:
        sp.set_pin(n, 1)
        print("set_pin", n, "was taken")
    except RuntimeError:
        print("set_pin", n, "refused")
sp.enable_spi(1, "IO36", "IO35", "IO37")
s = machine.SPI.instances[-1]
print("spi #1", type(s).__name__, s.id, s.sck, s.mosi, s.miso)
