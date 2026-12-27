# power.py - the AXP202 power chip of the LilyGO T-Watch 2020 V3 (I2C 0x35): what is switched on, the battery and its charger,
# the crown, and sleep. The values are those of LilyGO's library.
#
# The chip's output DC3 feeds the ESP32 itself and must never be switched off or changed. LDO1 is always on: the clock chip
# runs on it, also while the watch is off.
import machine
import time

SDA_PIN = 21
SCL_PIN = 22
INT_PIN = 35
ADDR = 0x35

OUTPUTS = 0x12  # what is on
DC3 = 0x02
# the switchable supplies, both at 3.3 V: the bit in OUTPUTS
RAILS = {
    "backlight": 0x04,  # LDO2
    "speaker": 0x08,  # LDO4
}

# Open-circuit LiPo curve (mV, %), linear between the points, as on the other boards that only measure the voltage.
CURVE = ((4200, 100), (4100, 90), (4000, 80), (3900, 60), (3800, 40), (3700, 20), (3600, 10), (3500, 5), (3300, 0))

_bus = None


def bus():
    """The watch's I2C bus: power chip, motion sensor (0x19) and clock (0x51)."""
    global _bus
    if _bus is None:
        _bus = machine.I2C(0, scl=machine.Pin(SCL_PIN), sda=machine.Pin(SDA_PIN), freq=400000)
    return _bus


def _get(reg):
    return bus().readfrom_mem(ADDR, reg, 1)[0]


def _put(reg, value):
    bus().writeto_mem(ADDR, reg, bytes((value,)))


def _bits(reg, mask, value):
    """Change the bits of mask only."""
    _put(reg, _get(reg) & ~mask & 0xFF | value)


def start():
    """The first thing _boot.py does: the supplies, the charger and the crown."""
    if _get(0x03) != 0x41:
        raise RuntimeError("no AXP202")
    _put(0x28, 0xFF)  # LDO2 and LDO4 at 3.3 V
    _bits(OUTPUTS, 0x5F, DC3 | RAILS["backlight"] | RAILS["speaker"])  # DC2, LDO3 and EXTEN: nothing is on them
    _bits(0x30, 0x03, 0)  # up to 900 mA from USB
    _put(0x33, 0xC0)  # the charger: 300 mA, finished at 4.2 V and a tenth of that
    _bits(0x32, 0x38, 0x08)  # no charging light: there is none
    _bits(0x82, 0x80, 0x80)  # measure the battery's voltage
    # the crown: held for 6 s it switches the watch off, in the chip itself; a short press switches it on
    _bits(0x36, 0x0B, 0x09)
    for i, enable in enumerate((0, 0, 0, 0, 0x60)):  # only the crown's going down and coming up pull the interrupt line low
        _put(0x40 + i, enable)
        _put(0x48 + i, 0xFF)


def rail(name, on=True):
    """Switch one of RAILS."""
    _bits(OUTPUTS, RAILS[name] | DC3, (RAILS[name] if on else 0) | DC3)


def amplifier(on):
    rail("speaker", on)


class Key:
    """The crown as something with value(): 0 while it is held. The power chip keeps its ups and downs until they are read, so
    a click is not lost while the program is busy; each counts for a moment, as long as the button's detector needs."""

    HOLD_MS = 50

    def __init__(self):
        self._int = machine.Pin(INT_PIN, machine.Pin.IN)  # the watch has a resistor there, this pin none of its own
        self._level = 1
        self._next = []
        self._t = 0

    def value(self):
        if self._int.value() == 0:
            try:
                got = _get(0x4C)
                _put(0x4C, got)
            except OSError:
                got = 0
            down, up = got & 0x20, got & 0x40
            last = self._next[-1] if self._next else self._level
            if down and up:
                self._next += [0, 1] if last else [1, 0]
            elif down or up:
                self._next.append(0 if down else 1)
        now = time.ticks_ms()
        if self._next and time.ticks_diff(now, self._t) >= self.HOLD_MS:
            self._level = self._next.pop(0)
            self._t = now
        return self._level


_key = None


def key():
    """The watch's one Key: reading the crown's ups and downs clears them in the chip."""
    global _key
    if _key is None:
        _key = Key()
    return _key


def battery_mv():
    """The battery's voltage in millivolts, 0 without a battery."""
    if not _get(0x01) & 0x20:
        return 0
    d = bus().readfrom_mem(ADDR, 0x78, 2)
    return (d[0] << 4 | d[1] & 0x0F) * 11 // 10


def percent_from_mv(mv):
    """0 to 100 for a battery's voltage, by CURVE."""
    high = CURVE[0]
    if mv >= high[0]:
        return 100
    for low in CURVE[1:]:
        if mv >= low[0]:
            return low[1] + (mv - low[0]) * (high[1] - low[1]) // (high[0] - low[0])
        high = low
    return 0


def battery_percent():
    return percent_from_mv(battery_mv())


def is_charging():
    return bool(_get(0x01) & 0x40)


def _screen(on):
    import twatch_lcd

    lcd = twatch_lcd._instance
    if lcd is not None:
        (lcd.wake if on else lcd.sleep)()


def power_off():
    """Switch the watch off; the crown switches it on again."""
    _bits(0x32, 0x80, 0x80)
    time.sleep_ms(500)
    return False


def lightsleep(ms=None):
    """Light sleep; the screen and the rest keep their state."""
    if ms is None:
        machine.lightsleep()
    else:
        machine.lightsleep(int(ms))


def deepsleep(ms=None):
    """Deep sleep with the screen's light and the speaker off, a restart on wake-up. Without a time (or with 0) the watch
    switches off."""
    _screen(False)
    if not ms:
        power_off()
        machine.deepsleep()
        return
    _bits(OUTPUTS, 0x5F, DC3)
    machine.deepsleep(int(ms))


def reset():
    machine.reset()
