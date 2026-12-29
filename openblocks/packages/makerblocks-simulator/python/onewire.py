# The simulator's `onewire`: the chips on a pin of the pretend hardware (src/one-wire.ts), with the names of MicroPython's.
import _sim


class OneWireError(Exception):
    pass


class OneWire:
    SEARCH_ROM = 0xF0
    MATCH_ROM = 0x55
    SKIP_ROM = 0xCC

    def __init__(self, pin):
        self.pin = pin
        self.pin.init(pin.OPEN_DRAIN, pin.PULL_UP)

    def reset(self, required=False):
        found = _sim.wire_reset(self.pin.id)
        if required and not found:
            raise OneWireError
        return found

    def readbit(self):
        return _sim.wire_read(self.pin.id, 1)

    def readbyte(self):
        return _sim.wire_read(self.pin.id, 8)

    def readinto(self, buf):
        for i in range(len(buf)):
            buf[i] = self.readbyte()

    def writebit(self, value):
        _sim.wire_write(self.pin.id, value & 1, 1)

    def writebyte(self, value):
        _sim.wire_write(self.pin.id, value & 255, 8)

    def write(self, buf):
        for byte in buf:
            self.writebyte(byte)

    def select_rom(self, rom):
        self.reset()
        self.writebyte(self.MATCH_ROM)
        self.write(rom)

    def scan(self):
        found = []
        fork = 64  # the last bit where two chips differed and the 0 was taken
        rom = bytearray(8)
        while fork is not None:
            rom, fork = self._search(rom, fork)
            if rom is None:
                break
            found.append(rom)
        return found

    def _search(self, last, fork):
        if not self.reset():
            return None, None
        self.writebyte(self.SEARCH_ROM)
        rom = bytearray(8)
        again = None
        for place in range(64):
            bit, other = self.readbit(), self.readbit()
            if bit and other:
                return None, None
            if not bit and not other:
                # both are there: first the way of the 0s, at the last fork now the 1
                was = last[place >> 3] >> (place & 7) & 1
                bit = 1 if place == fork else was if place < fork and fork < 64 else 0
                if not bit:
                    again = place
            self.writebit(bit)
            rom[place >> 3] |= bit << (place & 7)
        return rom, again

    def crc8(self, data):
        crc = 0
        for byte in data:
            crc ^= byte
            for _ in range(8):
                crc = crc >> 1 ^ 0x8C if crc & 1 else crc >> 1
        return crc
