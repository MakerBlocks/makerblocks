# board: SPOTPEARC3
# The pxt-pca8574-pcf8574 pack's driver (openblocks/packages/makerblocks-boards/packs/pxt-pca8574-pcf8574/pcf8574.py)
# against fake expanders: the address from the jumpers, the kept output byte, inputs kept high, a pin change seen
# once, two expanders on two buses, and the errors a person would meet.
import sys

sys.path.append(__file__.rsplit("/", 1)[0] + "/../../openblocks/packages/makerblocks-boards/packs/pxt-pca8574-pcf8574")


class FakeExpander:
    """A PCF8574: what was written, and the levels outside parts pull the pins to (None: not pulled)."""

    def __init__(self):
        self.written = 0xFF
        self.pulled = [None] * 8

    def levels(self):
        value = 0
        for pin in range(8):
            bit = 1 << pin
            if not self.written & bit:
                continue  # written low: strongly low
            if self.pulled[pin] == 0:
                continue  # weakly high, pulled low from outside (a button to GND)
            value |= bit
        return value


class FakeI2C:
    def __init__(self, devices):
        self.devices = devices
        self.log = []
        self.reads = 0

    def scan(self):
        return sorted(self.devices)

    def writeto(self, addr, buf):
        if addr not in self.devices:
            raise OSError(19)
        self.devices[addr].written = buf[0]
        self.log.append("w 0x%02x %s" % (addr, bin(buf[0])))

    def readfrom(self, addr, n):
        if addr not in self.devices:
            raise OSError(19)
        self.reads += 1
        return bytes([self.devices[addr].levels()])


a = FakeExpander()
b = FakeExpander()
buses = {1: FakeI2C({0x38: a, 0x3C: FakeExpander()}), 2: FakeI2C({0x20: b, 0x48: FakeExpander()})}


class FakeMakerBlocks:
    @staticmethod
    def i2c(n):
        return buses[n]

    @staticmethod
    def pin_gpio(pin):
        return {2: 6, 4: 4}[pin]  # as the MiniTV's header: pin 2 is IO6


sys.modules["makerblocks"] = FakeMakerBlocks
import pcf8574

print("address", hex(pcf8574.address(pcf8574.PCF8574A, 0, 0, 0)), hex(pcf8574.address(0x20, 1, 1, 1)),
      hex(pcf8574.address(0x38, 1, 0, 0)))
print("found", [hex(x) for x in pcf8574.found(1)], [hex(x) for x in pcf8574.found(2)])

pcf8574.setup(1, 0x38, 1)
pcf8574.setup(2, pcf8574.address(0x20, 0, 0, 0), 2)
print("after setup", bin(a.written), bin(b.written))

pcf8574.write_pin(1, 0, 0)
pcf8574.write_pin(1, 3, 0)
print("P0 and P3 low", bin(a.written))
a.pulled[5] = 0  # a button on P5 held down: reading must not turn P5 into a low output
pcf8574.write_pin(1, 0, 1)
print("P0 high again, P3 stays low, P5 untouched", bin(a.written))
print("read P5", pcf8574.read_pin(1, 5), "read P6", pcf8574.read_pin(1, 6), "all", bin(pcf8574.read_all(1)))

pcf8574.mode(1, 3, "in")
print("P3 as input goes high", bin(a.written))
pcf8574.write_all(1, 0)
print("all low, input P3 stays high", bin(a.written))
pcf8574.toggle_pin(1, 7)
print("toggle P7", bin(a.written))
pcf8574.write_pin(1, 3, 0)
print("writing P3 makes it an output again", bin(a.written))

pcf8574.setup(1, 0x38, 1)
print("set up again the same way: kept", bin(a.written))
print("expander 2 untouched", bin(b.written))
pcf8574.write_pin(2, 1, 0)
print("expander 2 P1 low", bin(b.written), "expander 1 still", bin(a.written))

pcf8574.mode(1, 6, "in")
a.pulled[6] = None
print("changed first ask", pcf8574.changed(1, 6))
print("changed, nothing new", pcf8574.changed(1, 6))
a.pulled[6] = 0
print("changed after press", pcf8574.changed(1, 6), pcf8574.changed(1, 6))
a.pulled[6] = None
print("changed after release", pcf8574.changed(1, 6))

# any input: pins written high are watched, pins written low are not
print("input first ask", pcf8574.input_changed(1))
a.pulled[6] = 0
print("input after press", pcf8574.input_changed(1), pcf8574.input_changed(1))
pcf8574.write_pin(1, 2, 0)
print("an output written low is not an input change", pcf8574.input_changed(1))
pcf8574.write_pin(1, 2, 1)
print("nor written high again", pcf8574.input_changed(1))
a.pulled[6] = None


# INT on the board's pin 2 (IO6), as an ESP32 board makes it: the chip is read only after INT went low
class FakePin:
    IN = 1
    PULL_UP = 2
    made = []
    level = 1

    def __init__(self, n, mode, pull):
        FakePin.made.append((n, mode, pull))

    def value(self):
        return FakePin.level


class FakeMachine:
    Pin = FakePin


sys.modules["machine"] = FakeMachine
pcf8574.interrupt(1, 2)
print("INT pin made", FakePin.made)
bus = buses[1]
print("first ask reads", pcf8574.changed(1, 6), pcf8574.input_changed(1), bus.reads > 0)
before = bus.reads
print("INT high: no change, no read", pcf8574.changed(1, 6), pcf8574.input_changed(1), bus.reads - before)
a.pulled[6] = 0
FakePin.level = 0  # the chip pulls INT low
print("INT low: the change is seen", pcf8574.changed(1, 6), bus.reads - before)
FakePin.level = 1  # reading let it go
print("then nothing more", pcf8574.changed(1, 6), bus.reads - before)
pcf8574.write_pin(1, 0, 0)
print("a write reads again next time", pcf8574.changed(1, 6), bus.reads - before)
a.pulled[6] = None
del sys.modules["machine"]

for label, call in [
    ("not set up", lambda: pcf8574.write_pin(5, 0, 1)),
    ("pin 8", lambda: pcf8574.write_pin(1, 8, 1)),
    ("bad address", lambda: pcf8574.setup(3, 0x48, 2)),
    ("nobody there", lambda: pcf8574.setup(4, 0x21, 1)),
]:
    try:
        call()
        print(label, "no error")
    except (OSError, ValueError) as error:
        print(label, type(error).__name__, error)

# as on the micro:bit: no board module
del sys.modules["makerblocks"]
sys.path[:] = [p for p in sys.path if "/boards/" not in p]


class FakeMicrobitI2C:
    def __init__(self, device):
        self.device = device

    def scan(self):
        return [0x27]

    def write(self, addr, buf):
        self.device.written = buf[0]

    def read(self, addr, n):
        return bytes([self.device.levels()])


class FakeMicrobit:
    pass


c = FakeExpander()
FakeMicrobit.i2c = FakeMicrobitI2C(c)
sys.modules["microbit"] = FakeMicrobit
pcf8574.setup(6, 0x27, 1)
pcf8574.write_pin(6, 2, 0)
print("micro:bit bus", bin(c.written), "found", [hex(x) for x in pcf8574.found(1)])
try:
    pcf8574.setup(7, 0x27, 2)
except ValueError as error:
    print("micro:bit I2C #2", error)


class FakeMicrobitPin:
    PULL_UP = 1

    def __init__(self):
        self.pull = None
        self.level = 1

    def set_pull(self, pull):
        self.pull = pull

    def read_digital(self):
        return self.level


class MachineWithoutPin:
    pass


FakeMicrobit.pin8 = FakeMicrobitPin()
sys.modules["machine"] = MachineWithoutPin
pcf8574.mode(6, 5, "in")
pcf8574.interrupt(6, 8)
print("micro:bit INT on pin8 pulled up", FakeMicrobit.pin8.pull == FakeMicrobitPin.PULL_UP)
print("micro:bit first ask", pcf8574.changed(6, 5))
c.pulled[5] = 0
print("INT still high: not read yet", pcf8574.changed(6, 5))
FakeMicrobit.pin8.level = 0
print("INT low", pcf8574.changed(6, 5))
