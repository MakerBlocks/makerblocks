# pcf8574.py: PCF8574 / PCA8574 8-bit I/O expanders, numbered 1, 2, ... (MakerBlocks).
# The MakeCode side of the same blocks is pxt/pca8574-pcf8574/ in the MakerBlocks repository (MIT licence).
#
# The chips have no direction register: a pin written 1 is weakly high (about 0.1 mA) and also an input that
# a button to GND pulls low; a pin written 0 is strongly low (up to 25 mA). Reading returns the pins' levels, so
# the output byte is kept here: writing one pin changes the kept byte, never a byte read back. Pins set as inputs
# stay 1 whatever is written.
#
# PCF8574, PCF8574T, PCA8574: addresses 0x20-0x27. PCF8574A, PCF8574AT, PCA8574A, PCA8574AD: 0x38-0x3F.
# The address is the base plus A2 x 4 + A1 x 2 + A0.
#
# INT is open-drain and goes low when an input pin changes; reading the pins lets it go. With a board pin given for
# it (interrupt()), the change watchers read the chip only when INT is low, and otherwise use the last levels read.

PCF8574 = 0x20
PCF8574A = 0x38

_expanders = {}


def _bus(engine):
    """The I2C bus of engine #n: the board's makerblocks.i2c(n), or the micro:bit's one bus (I2C #1). The board
    module comes first: the ESP32 firmware has a `microbit` module of its own, for micro:bit programs."""
    try:
        import makerblocks
    except ImportError:
        import microbit

        if engine != 1:
            raise ValueError("the micro:bit has one I2C bus, I2C #1, not #%d" % engine)
        return microbit.i2c
    return makerblocks.i2c(engine)


class Expander:
    """One expander on a bus: the kept output byte and which pins are inputs."""

    def __init__(self, bus, address):
        self.bus = bus
        self.address = address
        self.latch = 0xFF  # what the chip holds after power-up: every pin high (an input)
        self.inputs = 0x00
        self.seen = {}
        self.seen_all = None  # (levels, pins watched) when the input watcher last asked
        self.int_low = None  # a function: True while INT is low; None without an INT pin
        self.levels = None  # the levels last read, while INT has not gone low since

    def _fail(self, error):
        raise OSError("no I/O expander answers at 0x%02x (%s): check its wiring and address jumpers" % (
            self.address, error))

    def write(self, value):
        self.latch = (int(value) | self.inputs) & 0xFF
        self.levels = None
        data = bytes([self.latch])
        try:
            if hasattr(self.bus, "writeto"):
                self.bus.writeto(self.address, data)
            else:
                self.bus.write(self.address, data)
        except OSError as error:
            self._fail(error)

    def read(self):
        try:
            if hasattr(self.bus, "readfrom"):
                data = self.bus.readfrom(self.address, 1)
            else:
                data = self.bus.read(self.address, 1)
        except OSError as error:
            self._fail(error)
        return data[0]

    def watched(self):
        """The pins' levels for the change watchers: read from the chip, unless an INT pin says nothing changed."""
        if self.int_low is None or self.levels is None or self.int_low():
            self.levels = self.read()
        return self.levels


def _check_pin(pin):
    pin = int(pin)
    if not 0 <= pin <= 7:
        raise ValueError("an expander has pins P0 to P7, not P%d" % pin)
    return pin


def expander(n):
    """Expander #n, once a "set up expander" block has made it."""
    if n not in _expanders:
        raise ValueError("expander %s is not set up: put a \"set up expander %s\" block first" % (n, n))
    return _expanders[n]


def address(chip, a2, a1, a0):
    """The address of a chip (PCF8574 = 0x20 or PCF8574A = 0x38) with its A2, A1 and A0 jumpers (0 or 1)."""
    return int(chip) + (4 if int(a2) else 0) + (2 if int(a1) else 0) + (1 if int(a0) else 0)


def setup(n, at, engine=1):
    """Expander #n at address `at` on I2C engine #`engine`; every pin starts high (an input). Set up again the same
    way (the wiring sets it up before the program's own block does), it is kept as it is."""
    at = int(at)
    if not (0x20 <= at <= 0x27 or 0x38 <= at <= 0x3F):
        raise ValueError("0x%02x is not a PCF8574 address (0x20-0x27) or a PCF8574A one (0x38-0x3F)" % at)
    bus = _bus(engine)
    kept = _expanders.get(n)
    if kept is not None and kept.address == at and kept.bus is bus:
        return kept
    e = Expander(bus, at)
    _expanders[n] = e
    e.write(0xFF)
    return e


def mode(n, pin, how):
    """Pin as "in" (kept at 1, so it reads what drives it) or "out" (written by the blocks; starts high)."""
    e = expander(n)
    bit = 1 << _check_pin(pin)
    if how == "in":
        e.inputs |= bit
    else:
        e.inputs &= ~bit & 0xFF
    e.write(e.latch | bit)


def write_pin(n, pin, level):
    """Pin high (1) or low (0); writing a pin makes it an output."""
    e = expander(n)
    bit = 1 << _check_pin(pin)
    e.inputs &= ~bit & 0xFF
    e.write(e.latch | bit if int(level) else e.latch & ~bit)


def toggle_pin(n, pin):
    e = expander(n)
    bit = 1 << _check_pin(pin)
    e.inputs &= ~bit & 0xFF
    e.write(e.latch ^ bit)


def read_pin(n, pin):
    """The pin's level: 1 high, 0 low."""
    return (expander(n).read() >> _check_pin(pin)) & 1


def write_all(n, value):
    """All 8 pins at once, P0 the lowest bit; pins set as inputs stay 1."""
    expander(n).write(int(value) & 0xFF)


def read_all(n):
    """All 8 pins' levels, P0 the lowest bit."""
    return expander(n).read()


def _board_pin(pin):
    """A board pin as an input with a pull-up, as a function that is True while the pin is low. The pin is the
    menu's value: the board's pin id, which the board module turns into the GPIO (makerblocks.pin_gpio)."""
    try:
        import machine

        make = machine.Pin  # the micro:bit's machine module has no Pin
    except (ImportError, AttributeError):
        pin = int(pin)
        import microbit

        p = getattr(microbit, "pin%d" % pin)
        p.set_pull(p.PULL_UP)
        return lambda: p.read_digital() == 0
    try:
        from makerblocks import pin_gpio

        pin = pin_gpio(pin)
    except ImportError:
        pin = int(pin)
    p = make(pin, make.IN, make.PULL_UP)
    return lambda: p.value() == 0


def interrupt(n, pin):
    """The board pin expander #n's INT is wired to: the change watchers then read the chip only after INT went low."""
    e = expander(n)
    e.int_low = _board_pin(pin)
    e.levels = None


def changed(n, pin):
    """True once each time the pin's level differs from the last time this asked (never on the first ask)."""
    e = expander(n)
    level = (e.watched() >> _check_pin(pin)) & 1
    before = e.seen.get(pin)
    e.seen[pin] = level
    return before is not None and before != level


def input_changed(n):
    """True once each time a pin that is high (an input, or an output written high) changes level, compared with
    the last time this asked (never on the first ask). Pins written low are outputs, and are not watched."""
    e = expander(n)
    levels = e.watched()
    watched = e.latch
    before = e.seen_all
    e.seen_all = (levels, watched)
    return before is not None and ((levels ^ before[0]) & watched & before[1]) != 0


def found(engine=1):
    """The expander addresses that answer on I2C engine #`engine`."""
    return [a for a in _bus(engine).scan() if 0x20 <= a <= 0x27 or 0x38 <= a <= 0x3F]
