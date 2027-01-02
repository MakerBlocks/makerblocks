# Distance grids (pack drv-vl53l5cx): ST's VL53L5CX (boards with it are also sold as "VL53L5X V2"), VL53L7CX and VL53L8CX, which measure the
# distance in 4x4 or 8x8 directions at once. After ST's driver for them (BSD-3-Clause, Copyright (c) 2021 STMicroelectronics; the notice is
# at the end of the .bin files). The chip has no program of its own: setup() sends it one of 86 KB, /lib/<chip>.bin, about 2.5 seconds.
# Column 1 is at the left and row 1 at the top as the sensor sees it, when it lies as in ST's drawings; turn() is for a board that does not.
# Uploaded to /lib/distance_grid.py.
import machine
import re
import time
from struct import pack, unpack_from

from makerblocks import i2c

ADDRESS = 0x29
FAST = 400000  # bits a second while the chip gets its program, on a bus that is slower
CHUNK = 512
FAR = 4000  # millimetres: as far as they see, and what a direction with nothing in it counts as
VALID = (5, 6, 9)  # the states of a measurement that can be trusted

PROGRAM = 86016
SETTINGS = 972
CROSSTALK = 776
CALIBRATION = 488
STATUS, START, END = 0x2C00, 0x2C04, 0x2FFF  # where commands and their answers are

# What a measurement brings, as ST's driver asks for it: a start, two headers, then ambient light, sensor cells, targets, signal, noise,
# distance, reflectance, state of each direction, movement. Of these only ON are sent: the headers, targets, distance and state.
_NEW = (0x0000000D, 0x54B400C0, 0x54C00040, 0x54D00104, 0x55D00404, 0xDB840401, 0xDBC40404, 0xDEC40402, 0xDF440402, 0xE0440401, 0xE0840401, 0xD85808C0)
_OLD = (0x0000000D, 0x54B400C0, 0x54C00040, 0x54D00104, 0x55D00404, 0xCF7C0401, 0xCFBC0404, 0xD2BC0402, 0xD33C0402, 0xD43C0401, 0xD47C0401, 0xCC5008C0)
ON = 0b10100100111
# chip: its revision, what it says when it takes its program, where its settings are (one after the other: single measurement, results,
# what is sent, the list of results, targets a direction; glare filter), the results
CHIPS = {
    "VL53L5CX": (0x02, 0x10, (0xD964, 0xD968, 0xD970, 0xD980, 0xDB80, 0xE108), _NEW),
    "VL53L7CX": (0x02, 0x10, (0xCD5C, 0xCD60, 0xCD68, 0xCD78, 0xCF78, None), _OLD),
    "VL53L8CX": (0x0C, 0x04, (0xD964, 0xD968, 0xD970, 0xD980, 0xDB80, None), _NEW),
}

_grids = {}


def _swap(data):
    """The chip has the bytes of each 32-bit word the other way round."""
    for i in range(0, len(data), 4):
        data[i], data[i + 1], data[i + 2], data[i + 3] = data[i + 3], data[i + 2], data[i + 1], data[i]


def _quarter(data, at, code, size):
    """A table for 8x8 directions becomes one for 4x4: the mean of every four, the rest is zero."""
    values = unpack_from("<64" + code, data, at)
    for i in range(64):
        value = 0
        if i < 16:
            k = i % 4 * 2 + i // 4 * 16
            value = values[k] + values[k + 1] + values[k + 8] + values[k + 9]
            value = value // 4 if value >= 0 else -(-value // 4)
        data[at + i * size : at + i * size + size] = pack("<" + code, value)


class _Grid:
    def __init__(self, n, chip, side):
        self.side = side
        self.turned = 0
        self.mm = [FAR] * (side * side)
        self._bus = i2c(n)
        self._byte = bytearray(1)
        self._revision, self._ready, self._at, self._results = CHIPS[chip]
        self._count = 255
        found = self._bus.scan()
        if ADDRESS not in found:
            raise OSError("no %s at 0x29 on I2C #%s (found: %s)" % (chip, n, ", ".join("0x%02x" % a for a in found) or "nothing"))
        self._put(0x7FFF, 0)
        who = self._get(0), self._get(1)
        if who != (0xF0, self._revision):
            other = [name for name, (revision, _, _, _) in CHIPS.items() if who == (0xF0, revision)]
            raise OSError("the chip at 0x29 on I2C #%s is not a %s%s" % (n, chip, other and ", but a " + " or ".join(other) or ""))
        speed = re.search("freq=([0-9]+)", str(self._bus))
        speed = int(speed.group(1)) if speed else FAST
        try:
            self._load(chip, max(speed, FAST))
        except OSError:
            if speed >= FAST:
                raise
            self._load(chip, speed)  # long wires: as slowly as the rest of the bus
        finally:
            self._speed(speed)
        self._shape()
        self._start(15 if side == 8 else 30)
        end = time.ticks_add(time.ticks_ms(), 1000)
        while not self.read() and time.ticks_diff(end, time.ticks_ms()) > 0:
            time.sleep_ms(5)

    # ---- the bus ----

    def _speed(self, freq):
        """The same bus at another speed: the pins are in what it says about itself."""
        text = str(self._bus)
        number = lambda name: int(re.search(name + "=([0-9]+)", text).group(1))
        if "freq=" not in text or number("freq") == freq:
            return
        pins = {"scl": machine.Pin(number("scl")), "sda": machine.Pin(number("sda")), "freq": freq}
        if text.startswith("Soft"):
            self._bus.init(**pins)
        else:
            machine.I2C(int(re.search("\\(([0-9]+)", text).group(1)), **pins)

    def _put(self, *pairs):
        for i in range(0, len(pairs), 2):
            self._byte[0] = pairs[i + 1]
            self._bus.writeto_mem(ADDRESS, pairs[i], self._byte, addrsize=16)

    def _get(self, register):
        return self._bus.readfrom_mem(ADDRESS, register, 1, addrsize=16)[0]

    def _write(self, register, data):
        data = memoryview(data)
        for i in range(0, len(data), CHUNK):
            self._bus.writeto_mem(ADDRESS, register + i, data[i : i + CHUNK], addrsize=16)

    def _wait(self, register, size, at, mask, wanted):
        end = time.ticks_add(time.ticks_ms(), 2000)
        while True:
            answer = self._bus.readfrom_mem(ADDRESS, register, size, addrsize=16)
            if size == 4 and answer[2] >= 0x7F:
                raise OSError("the distance grid stopped working (0x%02x)" % answer[2])
            if answer[at] & mask == wanted:
                return
            if time.ticks_diff(end, time.ticks_ms()) < 0:
                raise OSError("the distance grid does not answer (0x%04x)" % register)
            time.sleep_ms(1)

    # ---- commands ----

    def _send(self, register, data):
        self._write(register, data)
        self._wait(STATUS, 4, 1, 0xFF, 3)

    def _ask(self, index, size):
        self._send(END - 11, bytes((index >> 8, index & 255, size >> 4, size << 4 & 255, 0, 0, 0, 15, 0, 2, 0, 8)))
        data = bytearray(self._bus.readfrom_mem(ADDRESS, START + 4, size, addrsize=16))
        _swap(data)
        return data

    def _tell(self, index, data):
        size = len(data)
        data = bytearray(data)
        _swap(data)
        head = bytes((index >> 8, index & 255, size >> 4, size << 4 & 255))
        self._send(END - size - 11, head + data + bytes((0, 0, 0, 15, 5, 1, size + 8 >> 8, size + 8 & 255)))

    def _change(self, index, size, *pairs):
        data = self._ask(index, size)
        for i in range(0, len(pairs), 2):
            data[pairs[i]] = pairs[i + 1]
        self._tell(index, data)

    # ---- the start ----

    def _load(self, chip, speed):
        self._speed(speed)
        put, get = self._put, self._get
        put(0x7FFF, 0, 0x09, 4, 0x0F, 0x40, 0x0A, 3)
        get(0x7FFF)
        put(0x0C, 1, 0x101, 0, 0x102, 0, 0x10A, 1, 0x4002, 1, 0x4002, 0, 0x10A, 3, 0x103, 1, 0x0C, 0, 0x0F, 0x43)
        time.sleep_ms(1)
        put(0x0F, 0x40, 0x0A, 1)
        time.sleep_ms(100)
        put(0x7FFF, 0)
        self._wait(0x06, 1, 0, 0xFF, 1)
        put(0x0E, 1, 0x7FFF, 2)
        is_new = self._ready == 4  # the VL53L8CX takes its program in another way
        if is_new:
            put(0x7FFF, 1, 0x06, 1)
        else:
            put(0x03, 0x0D, 0x7FFF, 1)
        self._wait(0x21, 1, 0, 0xFF if is_new else 0x10, self._ready)
        put(0x7FFF, 0)
        get(0x7FFF)
        put(0x0C, 1, 0x7FFF, 0, 0x101, 0, 0x102, 0, 0x10A, 1, 0x4002, 1, 0x4002, 0, 0x10A, 3, 0x103, 1, 0x400F, 0)
        put(0x21A, 0x43, 0x21A, 3, 0x21A, 1, 0x21A, 0, 0x219, 0, 0x21B, 0, 0x7FFF, 0)
        get(0x7FFF)
        if is_new:
            put(0x7FFF, 1)
        else:
            put(0x0C, 0, 0x7FFF, 1, 0x20, 7, 0x20, 6)
        with open("/lib/%s.bin" % chip.lower(), "rb") as file:
            piece = bytearray(CHUNK)
            for at in range(0, PROGRAM, CHUNK):
                if at % 0x8000 == 0:
                    put(0x7FFF, 9 + at // 0x8000)
                file.readinto(piece)
                self._write(at % 0x8000, piece)
            if is_new:
                put(0x7FFF, 1, 0x06, 3)
                time.sleep_ms(5)
            else:
                put(0x7FFF, 2, 0x03, 0x0D, 0x7FFF, 1)
                self._wait(0x21, 1, 0, 0x10, 0x10)
            put(0x7FFF, 0)
            get(0x7FFF)
            put(0x0C, 1, 0x7FFF, 0, 0x114, 0, 0x115, 0, 0x116, 0x42, 0x117, 0, 0x0B, 0)
            get(0x7FFF)
            put(0x0C, 0, 0x0B, 1)
            self._wait(0x06, 1, 0, 0x01, 1)
            put(0x7FFF, 2)
            settings = file.read(SETTINGS)
            self._crosstalk = file.read(CROSSTALK)
            self._write(0x2FD8, file.read(40))
        self._wait(STATUS, 4, 0, 0xFF, 2)
        self._calibration = self._bus.readfrom_mem(ADDRESS, START, CALIBRATION + 4, addrsize=16)
        self._calibrate(4)
        self._send(0x2C34, settings)
        single, _, _, _, targets, glare = self._at
        self._tell(targets, b"\x01\x00\x01\x00")
        self._tell(single, b"\x01\x00\x00\x00")
        if glare:
            self._change(glare, 40, 0x26, 1, 0x25, 1)

    def _calibrate(self, side):
        """What the chip's maker measured of this one, and how much light its glass throws back, for 4x4 or 8x8 directions."""
        data = bytearray(self._calibration[:CALIBRATION])
        if side == 4:
            data[0x10:0x18] = b"\x0f\x04\x04\x00\x08\x10\x10\x07"
            _swap(data)
            _quarter(data, 0x3C, "I", 4)
            _quarter(data, 0x140, "h", 2)
            _swap(data)
        self._send(0x2E18, data[8:] + b"\x00\x00\x00\x0f\x03\x01\x01\xe4")
        data = bytearray(self._crosstalk)
        if side == 4:
            data[0x08:0x10] = b"\x0f\x04\x04\x17\x08\x10\x10\x07"
            data[0x20:0x28] = b"\x00\x78\x00\x08\x00\x00\x00\x08"
            _swap(data)
            _quarter(data, 0x34, "I", 4)
            _swap(data)
            data[0x134:0x138] = b"\xa0\xfc\x01\x00"
            data[0x78:0x7C] = b"\x00\x00\x00\x00"
        self._send(0x2CF8, data)

    def _shape(self):
        side, other = self.side, 32 // self.side
        cells = 16 if side == 8 else 64
        self._change(0xAD38, 16, 4, cells, 6, cells, 9, 1 if side == 8 else 4)
        self._change(0x5450, 8, 0, side, 1, side, 4, other, 5, other)
        self._calibrate(side)
        self._calibration = self._crosstalk = None

    def _start(self, rate):
        """Measure all the time, so many times a second."""
        self._change(0x5458, 4, 1, rate)
        zones = self.side * self.side
        results = []
        self._size = 24
        for i, block in enumerate(self._results):
            kind = block & 15
            if ON >> i & 1:
                if 1 <= kind < 13:
                    block = block & 0xFFFF000F | zones << 4
                    self._size += kind * zones
                else:
                    self._size += block >> 4 & 0xFFF
                self._size += 4
            results.append(block)
        _, sizes, sent, listed, _, _ = self._at
        self._tell(listed, pack("<12I", *results))
        self._tell(sizes, pack("<2I", self._size, len(results) + 1))
        self._tell(sent, pack("<4I", ON, 0, 0, 0xC0000000))
        self._put(0x7FFF, 0, 0x09, 5, 0x7FFF, 2)
        self._send(END - 3, b"\x00\x03\x00\x00")
        if unpack_from("<H", self._ask(0x5440, 12), 8)[0] != self._size:
            raise OSError("the distance grid did not take its settings")
        self._frame = bytearray(self._size)

    # ---- measuring ----

    def read(self):
        """Take over a new measurement, if there is one: True then."""
        head = self._bus.readfrom_mem(ADDRESS, 0, 4, addrsize=16)
        if head[0] in (self._count, 255) or head[1] != 5 or head[2] & 5 != 5 or head[3] & 0x10 != 0x10:
            return False
        frame = self._frame
        self._bus.readfrom_mem_into(ADDRESS, 0, frame, addrsize=16)
        if frame[10:12] != frame[-2:]:
            return False  # the next one came in between
        self._count = frame[0]
        zones = self.side * self.side
        found = {}
        at = 16
        while at < len(frame) - 8:
            block = unpack_from(">I", frame, at)[0]
            found[block >> 16] = at + 4
            kind = block & 15
            at += 4 + (block >> 4 & 0xFFF) * (kind if 1 <= kind < 13 else 1)
        targets, away, state = (found[self._results[i] >> 16] for i in (5, 8, 10))
        for i in range(zones):
            mm = FAR
            if frame[targets + (i ^ 3)] and frame[state + (i ^ 3)] in VALID:
                mm = min(FAR, max(0, unpack_from(">h", frame, away + (i ^ 1) * 2)[0] // 4))
            self.mm[i] = mm
        return True

    def at(self, column, row):
        """Millimetres in a direction; column and row from 0, as the sensor is turned."""
        last = self.side - 1
        for _ in range(self.turned):
            column, row = row, last - column
        return self.mm[row * self.side + column]


def _grid(n):
    grid = _grids.get(str(n))
    if grid is None:
        raise RuntimeError("no distance grid on I2C #%s: use its setup block first" % n)
    grid.read()
    return grid


def _part(side, area):
    """The columns and rows of a part of the grid."""
    half, quarter = side // 2, side // 4
    columns = rows = range(side)
    if area == "left":
        columns = range(half)
    elif area == "right":
        columns = range(half, side)
    elif area == "top":
        rows = range(half)
    elif area == "bottom":
        rows = range(half, side)
    elif area == "middle":
        columns = rows = range(quarter, side - quarter)
    return columns, rows


def _nearest(n, area):
    """(millimetres, column, row) of the nearest thing; column and row from 0."""
    grid = _grid(n)
    columns, rows = _part(grid.side, area)
    return min((grid.at(column, row), column, row) for row in rows for column in columns)


def setup(n, chip, side=8):
    """A chip on I2C #n that measures in 4x4 or 8x8 directions, all the time."""
    _grids.pop(str(n), None)
    _grids[str(n)] = _Grid(n, chip, int(side))


def turn(n, degrees):
    """The board is turned clockwise by 90, 180 or 270 degrees, seen from behind it, the way it looks."""
    _grid(n).turned = int(degrees) // 90 % 4


def distance(n, column, row):
    """Centimetres in one direction, column 1 at the left, row 1 at the top; 400 with nothing there."""
    grid = _grid(n)
    column, row = int(column), int(row)
    if not (1 <= column <= grid.side and 1 <= row <= grid.side):
        raise ValueError("this distance grid has columns and rows 1 to %d, not column %d, row %d" % (grid.side, column, row))
    return grid.at(column - 1, row - 1) / 10


def nearest(n, area="all"):
    """Centimetres to the nearest thing in a part of the grid; 400 with nothing there."""
    return _nearest(n, area)[0] / 10


def where(n, what):
    """The "column" or "row" of the nearest thing; 0 with nothing there."""
    mm, column, row = _nearest(n, "all")
    return 0 if mm >= FAR else (column if what == "column" else row) + 1


def is_nearer(n, cm, area="all"):
    """False for a grid without a setup block so far: "when something is nearer" asks before the first script runs."""
    return str(n) in _grids and nearest(n, area) < float(cm)
