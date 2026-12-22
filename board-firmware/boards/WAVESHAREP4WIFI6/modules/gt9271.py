# gt9271.py - Goodix GT9271 / GT911 capacitive touch controllers: every finger, not only the first.
#
# Waveshare's 7-DSI-TOUCH-A and 10.1-DSI-TOUCH-A answer at I2C 0x5D or 0x14. The GT9271 tracks 10 fingers, the GT911
# (the same registers) 5. Registers are 16 bits, big-endian; values little-endian:
#   0x8140 product id (4 ASCII characters)   0x8048 X size, 0x804A Y size, 0x804C (low nibble) most fingers reported
#   0x814E status: bit 7 a new reading, low nibble the number of fingers; written back as 0 to ask for the next
#   0x814F one 8-byte record per finger: track id, X, Y, size (2 bytes each), 1 unused
from micropython import const

ADDRESSES = (0x5D, 0x14)
REG_PRODUCT = const(0x8140)
REG_SIZE = const(0x8048)
REG_STATUS = const(0x814E)
REG_POINTS = const(0x814F)
RECORD = const(8)
MAX_POINTS = const(10)


class GT9271:
    def __init__(self, i2c, addr=None):
        self.i2c = i2c
        if addr is None:
            for addr in ADDRESSES:
                try:
                    i2c.readfrom_mem(addr, REG_PRODUCT, 4, addrsize=16)
                    break
                except OSError:
                    pass
            else:
                raise OSError("no touch controller at 0x5D or 0x14")
        self.addr = addr
        self._status = bytearray(1)
        self._buf = bytearray(MAX_POINTS * RECORD)
        # The fingers on the screen: [id, x, y, size] each, in the order the controller lists them.
        self.points = []

    def product(self):
        """The controller's name, "9271" or "911"."""
        return bytes(self.i2c.readfrom_mem(self.addr, REG_PRODUCT, 4, addrsize=16)).rstrip(b"\x00").decode()

    def info(self):
        """(width, height, most fingers) as the panel's maker configured the controller."""
        b = self.i2c.readfrom_mem(self.addr, REG_SIZE, 5, addrsize=16)
        return b[0] | b[1] << 8, b[2] | b[3] << 8, b[4] & 0x0F

    def read(self):
        """The fingers on the screen now, [[id, x, y, size], ...]. Between two readings of the controller (about
        every 10 ms) the last ones are returned again."""
        self.i2c.readfrom_mem_into(self.addr, REG_STATUS, self._status, addrsize=16)
        status = self._status[0]
        if not status & 0x80:
            return self.points
        count = min(status & 0x0F, MAX_POINTS)
        points = []
        if count:
            view = memoryview(self._buf)[: count * RECORD]
            self.i2c.readfrom_mem_into(self.addr, REG_POINTS, view, addrsize=16)
            for i in range(0, count * RECORD, RECORD):
                points.append(
                    [view[i], view[i + 1] | view[i + 2] << 8, view[i + 3] | view[i + 4] << 8, view[i + 5] | view[i + 6] << 8]
                )
        self.i2c.writeto_mem(self.addr, REG_STATUS, b"\x00", addrsize=16)
        self.points = points
        return points
