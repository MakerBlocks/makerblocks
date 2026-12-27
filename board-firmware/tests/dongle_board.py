# board: LILYGOTDONGLES3
# The T-Dongle S3's board module, pins, engines, button and the card slot's wiring; one image for the versions with and
# without PSRAM.
import json
import os
import sys
import vfs_fake as vfs
sys.modules["vfs"] = vfs
import esp32
import machine
import makerblocks_board as sb
import makerblocks as sp

m = "LilyGO T-Dongle S3 (version 275f29f5c6) with ESP32S3 (MakerBlocks ESP ABI 1)"
info = sb.info_dict(m, "1.30.0")
print(info["board"], info["version"], info["api"], sp.API_VERSION)
print("features", info["features"])
esp32.HEAP_DATA = 4
esp32.idf_heap_info = lambda caps: [(8096, 7716, 7680, 7716), (236880, 85268, 81920, 85084)]
print("psram on the S3 and the one without a screen", "psram" in sb.info_dict(m, "1.30.0")["features"])
esp32.idf_heap_info = lambda caps: [(8388608, 8386000, 8257536, 8386000), (236880, 85268, 81920, 85084)]
print("on the S3 Plus", "psram" in sb.info_dict(m, "1.30.0")["features"])
api = json.loads(sb.api())
missing = [n for n in dir(sp) if n[0] != "_" and type(getattr(sp, n)).__name__ == "function"
           and n not in api["modules"]["makerblocks"]["functions"]]
print("api", api["board"], "not listed", missing)

print("pins", sorted(sp.PIN_MAP.items()), "analog", sp.ADC_PINS)
sp.set_pin(1, 1)
sp.set_pin(2, 0)
print("levels", machine.Pin.levels[43], machine.Pin.levels[44])
for what in (lambda: sp.set_pin(3, 1), lambda: sp.read_analog(1), lambda: sp.pin_touched(1)):
    try:
        what()
    except RuntimeError as e:
        print("RuntimeError:", e)
bus = sp.i2c(1)
print("i2c #1", bus.sda, bus.scl)
print("engines", sp.engines())
sp.disable("i2c", 1)
line = sp.uart(1)
print("uart #1", line.tx, line.rx_pin)

import makerblocks_sd as sd

machine.SDCard.present = True
print("card", sd.ready(), {k: v for k, v in machine.SDCard.instances[-1].kw.items() if k != "deinit"})

print("button A of an extension", sp._CODAL_BUTTONS, "click", sp.get_button(1), "long", sp.get_button(2))
b = sp._btn()
t = 1000
for level, ms in ((0, 50), (1, 400)):
    machine.Pin.set_level(0, level)
    for i in range(ms // 10):
        t += 10
        b.poll(t)
print("after a click", sp.get_button(1), sp.get_button(1), "released", sp.get_button(1, "released"))

# what the board blocks give
print("board", sp.BOARD, sp.board_info() == sb.info())
