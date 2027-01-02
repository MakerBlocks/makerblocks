# board: ESP32S3DEVKIT
# The drv-vl53l5cx pack's driver (openblocks/packages/makerblocks-boards/packs/drv-vl53l5cx/distance_grid.py) against a pretend chip
# that keeps what it is sent and answers as ST's driver expects: the program it gets, its settings, the speed of the bus before and after, what
# is made of a measurement, the board turned, and what goes wrong: nothing there, another chip, wires too long for the fast speed.
import builtins
import sys
from struct import pack, unpack

PACK = __file__.rsplit("/", 1)[0] + "/../../openblocks/packages/makerblocks-boards/packs/drv-vl53l5cx"
sys.path.append(PACK)

import machine
import makerblocks

PROGRAM = 86016


def words(data):
    """The bytes of each 32-bit word the other way round."""
    return b"".join(bytes(reversed(data[i : i + 4])) for i in range(0, len(data), 4))


class Chip:
    def __init__(self, revision=2, most=1000000):
        self.revision, self.most = revision, most
        self.page = 0
        self.program = {9: bytearray(0x8000), 10: bytearray(0x8000), 11: bytearray(0x5000)}
        self.settings = {}
        self.answer = b""
        self.first = []  # the writes and reads of single registers until the program is there
        self.sent = []
        self.count = 0
        self.scene = lambda column, row: (4000, 255)
        self.is_measuring = False

    def write(self, register, data, freq):
        if freq > self.most:
            raise OSError(116)
        if register == 0x7FFF:
            self.page = data[0]
        elif self.page in self.program:
            self.program[self.page][register : register + len(data)] = data
            return
        if len(data) == 1:
            self.first.append((register, data[0]))
        elif register >= 0x2C04:
            self.sent.append((register, len(data)))
            if register + len(data) != 0x3000:
                return
            kind = bytes(data[-4:-2])
            if data == b"\x00\x03\x00\x00":
                self.is_measuring = True
            elif kind == b"\x05\x01" and len(data) == (data[2] << 4 | data[3] >> 4) + 12:
                self.settings[data[0] << 8 | data[1]] = words(bytes(data[4:-8]))
            elif kind == b"\x00\x02":
                index, size = data[0] << 8 | data[1], data[2] << 4 | data[3] >> 4
                value = self.settings.get(index, bytes(size))
                if index == 0x5440:
                    sizes = self.settings.get(0xD968) or self.settings.get(0xCD60)
                    value = bytes(8) + sizes[:4]
                self.answer = bytes(data[:4]) + words(value)

    def read(self, register, n):
        if self.page == 0:
            return bytes({0: 0xF0, 1: self.revision, 6: 1}.get(register + i, 0) for i in range(n))
        if self.page == 1:
            return bytes((4 if self.revision == 0x0C else 0x10,))
        if register == 0x2C00:
            return b"\x02\x03\x00\x00"
        if register >= 0x2C04:
            at = register - 0x2C04
            return (self.answer + bytes(n + at))[at : at + n]
        return self.frame()[:n] if self.is_measuring else bytes(n)

    def frame(self):
        side = self.settings[0x5450][0]
        new = 0xD980 in self.settings
        listed = unpack("<12I", self.settings[0xD980 if new else 0xCD78])
        on = unpack("<4I", self.settings[0xD970 if new else 0xCD68])[0]
        size = unpack("<2I", self.settings[0xD968 if new else 0xCD60])[0]
        seen = [self.scene(i % side, i // side) for i in range(side * side)]
        out = bytearray(8) + bytes((0, 0, 77, self.count, 0, 0, 0, 0))
        for i, block in enumerate(listed):
            if not on >> i & 1:
                continue
            kind, count = block & 15, block >> 4 & 0xFFF
            out += pack("<I", block)
            if i == 5:
                out += bytes(int(state != 255) for _, state in seen)
            elif i == 8:
                out += b"".join(pack("<h", mm * 4) for mm, _ in seen)
            elif i == 10:
                out += bytes(state for _, state in seen)
            else:
                out += bytes(count * (kind if 1 <= kind < 13 else 1))
        out += bytes((0, 0, 0, 0, 77, self.count, 0, 0))
        assert len(out) == size, (len(out), size)
        out = bytearray(words(out))
        out[0:4] = bytes((self.count, 5, 5, 0x10))
        out[10:12] = out[-2:]
        return out


class Bus:
    def __init__(self, chip):
        self.chip, self.freq, self.speeds = chip, 100000, []

    def __str__(self):
        return "I2C(0, scl=9, sda=8, freq=%d, timeout=50000)" % self.freq

    def scan(self):
        return [0x29] if self.chip else [0x3C]

    def writeto_mem(self, addr, register, data, *, addrsize):
        assert (addr, addrsize) == (0x29, 16)
        self.chip.write(register, bytes(data), self.freq)

    def readfrom_mem(self, addr, register, n, *, addrsize):
        assert (addr, addrsize) == (0x29, 16)
        return bytes(self.chip.read(register, n))

    def readfrom_mem_into(self, addr, register, data, *, addrsize):
        data[:] = self.readfrom_mem(addr, register, len(data), addrsize=addrsize)


bus = None


def reopen(id, scl, sda, freq):
    bus.freq = freq
    bus.speeds.append(freq)


machine.I2C = reopen
makerblocks.i2c = lambda n: bus
real_open = builtins.open
builtins.open = lambda name, mode="r": real_open(PACK + name[4:] if name.startswith("/lib/") else name, mode)
import distance_grid as grid


def put(chip, name="VL53L5CX", side=8):
    global bus
    bus = Bus(chip)
    grid.setup(1, name, side)


print("before the setup:", grid.is_nearer(1, 400))
for name, revision in (("VL53L5CX", 2), ("VL53L7CX", 2), ("VL53L8CX", 12)):
    chip = Chip(revision)
    put(chip, name)
    with real_open(PACK + "/" + name.lower() + ".bin", "rb") as file:
        is_same = file.read(PROGRAM) == b"".join(bytes(chip.program[page]) for page in (9, 10, 11))
    print(name, "has its program:", is_same, "speeds:", bus.speeds)
    print("  single:", " ".join("%x=%x" % pair for pair in chip.first))
    print("  more:", " ".join("%x+%d" % pair for pair in chip.sent))
    for index, value in sorted(chip.settings.items()):
        print("  %04x" % index, "".join("%02x" % byte for byte in value))

chip = Chip()
put(chip)
things = {(0, 0): (123, 5), (7, 0): (200, 9), (3, 4): (345, 6), (1, 6): (50, 4), (6, 7): (1000, 5)}
chip.scene = lambda column, row: things.get((column, row), (4000, 255))
print("the same picture:", grid.distance(1, 1, 1))
chip.count += 1
print("cells:", [grid.distance(1, column + 1, row + 1) for column, row in ((0, 0), (7, 0), (3, 4), (1, 6), (6, 7), (5, 5))])
print("nearest:", [grid.nearest(1, area) for area in ("all", "left", "right", "top", "bottom", "middle")])
print("where:", grid.where(1, "column"), grid.where(1, "row"))
print("nearer:", grid.is_nearer(1, 13), grid.is_nearer(1, "13"), grid.is_nearer(1, 12), grid.is_nearer(1, 30, "bottom"))
for degrees in ("90", "180", "270", "0"):
    grid.turn(1, degrees)
    print("turned by", degrees, grid.where(1, "column"), grid.where(1, "row"))
things.clear()
chip.count += 1
print("nothing:", grid.nearest(1), grid.where(1, "column"), grid.where(1, "row"), grid.is_nearer(1, 400))

chip = Chip()
put(chip, side=4)
chip.scene = lambda column, row: (100 * (row * 4 + column + 1), 5)
chip.count += 1
print("4x4:", [grid.distance(1, column, row) for row in (1, 2, 3, 4) for column in (1, 2, 3, 4)], grid.nearest(1, "middle"))


def fails(work, *given):
    try:
        work(*given)
        print("no error")
    except Exception as error:
        print(type(error).__name__ + ":", error)


fails(grid.distance, 1, 5, 1)
fails(grid.distance, 2, 1, 1)
fails(put, None)
fails(put, Chip(12))
fails(put, Chip(2), "VL53L8CX")
slow = Chip(most=100000)
put(slow)
print("long wires:", bus.speeds)
