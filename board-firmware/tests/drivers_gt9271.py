# board: WAVESHAREP4WIFI6
# gt9271.py against a fake I2C bus: ten fingers at once, a GT911 on the other address, readings between two scans.
import gt9271


class FakeI2C:
    def __init__(self, addr, product, width, height, most):
        self.addr = addr
        self.regs = bytearray(0x100)  # 0x8100..0x81FF
        self.config = bytes((width & 255, width >> 8, height & 255, height >> 8, most))
        self.regs[0x40:0x44] = product
        self.cleared = 0

    def fingers(self, points):
        self.regs[0x4E] = 0x80 | len(points)
        for i, (tid, x, y, size) in enumerate(points):
            self.regs[0x4F + 8 * i : 0x57 + 8 * i] = bytes((tid, x & 255, x >> 8, y & 255, y >> 8, size & 255, size >> 8, 0))

    def _read(self, addr, reg, n):
        if addr != self.addr:
            raise OSError(19)
        return self.config[:n] if reg == 0x8048 else bytes(self.regs[reg - 0x8100 : reg - 0x8100 + n])

    def readfrom_mem(self, addr, reg, n, addrsize=8):
        assert addrsize == 16
        return self._read(addr, reg, n)

    def readfrom_mem_into(self, addr, reg, buf, addrsize=8):
        assert addrsize == 16
        buf[:] = self._read(addr, reg, len(buf))

    def writeto_mem(self, addr, reg, data, addrsize=8):
        assert (addr, reg, bytes(data), addrsize) == (self.addr, 0x814E, b"\x00", 16)
        self.regs[0x4E] = 0
        self.cleared += 1


bus = FakeI2C(0x5D, b"9271", 800, 1280, 10)
t = gt9271.GT9271(bus)
print(hex(t.addr), t.product(), t.info())
print("nobody", t.read())
bus.fingers([(i, 10 + 70 * i, 1270 - 100 * i, 20 + i) for i in range(10)])
ten = t.read()
print(len(ten), "fingers", ten[0], ten[9], "asked for the next", bus.cleared)
print("between two scans", t.read() is ten, bus.cleared)
bus.fingers([(3, 799, 1279, 300)])
print("one left", t.read())
bus.fingers([])
print("all lifted", t.read())

old = gt9271.GT9271(FakeI2C(0x14, b"911\x00", 720, 1280, 5))
print(hex(old.addr), old.product(), old.info())
try:
    gt9271.GT9271(FakeI2C(0x33, b"none", 0, 0, 0))
except OSError as e:
    print("OSError:", e)
