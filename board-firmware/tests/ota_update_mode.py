# board: SPOTPEARS3LCD128BOX
# makerblocks_update: what starts at boot, the ways into update mode (the editor's note, BOOT held once the board
# runs, three quick starts), what ends it, and receiving firmware from a stream.
import binascii
import hashlib
import os
import sys
import vfs_fake as vfs

sys.modules["vfs"] = vfs
import bluetooth
import esp32
import machine
import time
import makerblocks_net as net
import makerblocks_settings as store
import makerblocks_update as u

net.FILE = "wifi.ini"
u.ROOT = ""
resets = []
machine.reset = lambda: resets.append(1)
now = [1000]
time.ticks_ms = lambda: now[0]
u._show = lambda: None  # the screen has its own test


class Ble:
    started = 0

    @staticmethod
    def start(board=None, board_id=None):
        Ble.started += 1

    @staticmethod
    def serial():
        return None


class Ws:
    @staticmethod
    def start():
        print("  Wi-Fi link listens")

    @staticmethod
    def link():
        return None


sys.modules["ble_serial"] = Ble
sys.modules["makerblocks_ws"] = Ws


def boot(cause=machine.HARD_RESET):
    del machine.Timer.instances[:]  # a restart ends them
    machine.set_reset_cause(cause)
    vfs.mounted[:] = [("root", "/")]
    u.active, u._held_since, u._noted, u._hotspot = False, None, False, None
    del resets[:]
    before = Ble.started
    u.boot("BOX128")
    return "active" if u.active else "program", "bluetooth" if Ble.started > before else "no bluetooth"


def pass_time(ms, step=100):
    for _ in range(ms // step):
        now[0] += step
        for t in list(machine.Timer.instances):
            if t.callback and t.mode == machine.Timer.PERIODIC:
                t.fire()


def fire_once():
    for t in list(machine.Timer.instances):
        if t.callback and t.mode == machine.Timer.ONE_SHOT:
            cb, t.callback = t.callback, None
            cb(t)


del vfs.mounted[:]
machine.Pin.set_level(0, 1)
print("start", boot(), "quick starts", store.get("quick-starts"))
pass_time(11000)
print("after 11 s", store.get("quick-starts"))

print("start", boot())
pass_time(1000)
machine.Pin.set_level(0, 0)
pass_time(2500)
machine.Pin.set_level(0, 1)
pass_time(500)
fire_once()
print("BOOT for 2.5 s", store.get("update-mode"), resets)
machine.Pin.set_level(0, 0)
pass_time(3500)
fire_once()
print("BOOT for 3.5 s", store.get("update-mode"), resets)
machine.Pin.set_level(0, 1)
print("then", boot(), "note", store.get("update-mode"))
fire_once()
print("start after it", boot())
pass_time(8000)
machine.Pin.set_level(0, 0)
pass_time(5000)
fire_once()
print("BOOT held late belongs to the program", store.get("update-mode"), resets)
machine.Pin.set_level(0, 1)

store.reset("quick-starts")
print("quick starts", boot(), boot(), boot(), "then", boot())
store.reset("quick-starts")
print("the editor's restarts", boot(), boot(), boot(machine.SOFT_RESET), boot(), boot())

store.set("update-mode", "1")
boot()
fire_once()
with open("main.py", "w") as f:
    f.write("print(1)")
pass_time(5000)
print("hotspot", u._hotspot[0], u.lines()[1:3])
machine.Pin.set_level(0, 0)
pass_time(9000)
print("BOOT for 9 s in update mode", "main.py" in os.listdir())
pass_time(2000)
print("for 11 s", "main.py" in os.listdir())
machine.Pin.set_level(0, 1)
pass_time(290000, 1000)
print("nobody for 5 minutes", len(resets) > 0)

net.save(ota_bluetooth="off")
store.reset("quick-starts")
print("Bluetooth off", boot())
store.set("update-mode", "1")
print("but on in update mode", boot())


# ---- receiving firmware ---------------------------------------------------------------------------------------------
class Stream:
    repl = True

    def __init__(self, data, chunk=1000):
        self.data = data
        self.chunk = chunk
        self.quiet = False

    def readinto(self, buf):
        self.quiet = not self.quiet
        if self.quiet or not self.data:
            now[0] += 500
            return None
        n = min(len(buf), self.chunk, len(self.data))
        buf[:n] = self.data[:n]
        self.data = self.data[n:]
        return n


head = b"\xe9\x07\x02\x4f" + bytes(8) + b"\x09\x00\x00\x00"
esp32.Partition.image_head = head
image = head + bytes((i * 7) & 0xFF for i in range(70000))
sha = binascii.hexlify(hashlib.sha256(image).digest()).decode()
time.sleep_ms = lambda ms: None
s = Stream(image)
u.receive(len(image), sha, s)
print("boots next", esp32.Partition.boot_label, "REPL again", s.repl)
esp32.Partition.boot_label = "ota_0"
for name, data, size, digest in (("another chip", head[:12] + b"\x05" + image[13:], len(image), sha),
                                 ("a wrong checksum", image, len(image), "00" * 32),
                                 ("cut off", image[:5000], len(image), sha), ("too large", image, 1 << 30, sha)):
    s = Stream(data)
    try:
        u.receive(size, digest, s)
        print(name, "ACCEPTED")
    except (ValueError, OSError) as e:
        print(name, "->", str(e)[:70], "| boots next", esp32.Partition.boot_label, s.repl)


# ---- the screen -----------------------------------------------------------------------------------------------------
def inside(placed, width, height, is_round):
    """Whether every line is on the screen: on a round one, all four corners of its text in the circle."""
    r = width / 2
    for line, x, y, size in placed:
        w = measure(line, size)
        for px in (x, x + w):
            for py in (y, y + size * 5 // 4):
                if is_round:
                    if (px - r) ** 2 + (py - r) ** 2 > r * r:
                        return False
                elif not (0 <= px <= width and 0 <= py <= height):
                    return False
    return True


measure = lambda line, size: len(line) * size * 58 // 100  # a little more than Montserrat needs for these lines
u._hotspot = ("MakerBlocks-14CA", "MAKEK7MR4X")
net.connected = lambda: False
net.save(code="K7MR4X")
own, few = u.lines(), u.lines(True)
print(own, few)
net.connected, net.address, net.name = lambda: True, lambda: "192.168.100.157", lambda: "makerblocks-14ca"
wifi = u.lines()
print(wifi)
net.connected = lambda: False
net.use_code(False)
u._hotspot = ("MakerBlocks-14CA", "")
print("without a code", u.lines(), u.lines(True))
net.save(code="57646548", ota_code="on")
u._hotspot = ("MakerBlocks-14CA", "57646548")
print("an earlier firmware's code", u.lines(), u.lines(True))
for board, w, h, is_round in (("BOX", 240, 240, True), ("AMOLED", 466, 466, True), ("C3", 128, 128, False),
                              ("dog", 128, 64, False)):
    for text in (wifi, few if h <= 64 else own):
        placed = u.place(text, w, h, is_round, measure)
        print(board, "size", placed[0][3], len(placed), "lines, all on the screen:", inside(placed, w, h, is_round))
