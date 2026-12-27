# power.py - the AXP2101 power chip of the LilyGO T-Watch S3 (I2C 0x34): what is switched on, the battery and its charger, the
# crown, and sleep. The values are those of LilyGO's library, apart from the end of charging: 4.2 V, right for every
# lithium battery (LilyGO charges to 4.35 V).
#
# The chip's output DC1 feeds the ESP32-S3 itself: nothing here touches it.
import machine
import time

SDA_PIN = 10
SCL_PIN = 11
INT_PIN = 21
ADDR = 0x34

# the switchable supplies, all at 3.3 V: (register, bit)
RAILS = {
    "clock": (0x90, 0),  # ALDO1
    "backlight": (0x90, 1),  # ALDO2
    "screen": (0x90, 2),  # ALDO3, with the touch panel
    "radio": (0x90, 3),  # ALDO4, the LoRa radio
    "gps": (0x90, 4),  # BLDO1, on watches with the BOOT button on the back
    "vibration": (0x90, 5),  # BLDO2
    "speaker": (0x90, 7),  # DLDO1
}
ON = ("clock", "backlight", "screen", "vibration", "speaker")

_bus = None


def bus():
    """The watch's I2C bus: power chip, motion sensor (0x19), clock (0x51) and vibration motor (0x5A)."""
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
    if _get(0x03) not in (0x4A, 0x4B):
        raise RuntimeError("no AXP2101")
    _bits(0x15, 0x0F, 6)  # USB power: down to 4.36 V ...
    _bits(0x16, 0x07, 2)  # ... and up to 900 mA
    for reg in range(0x92, 0x98):  # ALDO1 to BLDO2 and DLDO1 at 3.3 V
        _bits(reg, 0x1F, 28)
    _bits(0x99, 0x1F, 28)
    _bits(0x80, 0x1E, 0)  # DC2 to DC5: nothing the firmware uses is on them
    on = 0
    for name in ON:
        on |= 1 << RAILS[name][1]
    _put(0x90, on)
    _bits(0x91, 0x01, 0)
    # the charger: 50 mA at first, then 125 mA, finished at 4.2 V and 25 mA; there is no temperature sensor on the battery
    _bits(0x50, 0x1F, 0x10)
    _bits(0x30, 0x02, 0)
    _bits(0x61, 0x0F, 2)
    _bits(0x62, 0x1F, 5)
    _bits(0x63, 0x0F, 1)
    _bits(0x64, 0x07, 3)
    _bits(0x6A, 0x07, 7)  # the clock's small battery: 3.3 V
    _bits(0x18, 0x08, 0x08)
    _bits(0x69, 0x37, 0x05)  # no charging light: there is none
    _bits(0x68, 0x01, 0x01)  # look for a battery, and measure its voltage
    _bits(0x30, 0x01, 0x01)
    # the crown: held for 6 s it switches the watch off, in the chip itself; a short press switches it on
    _bits(0x27, 0x0F, 0x04)
    _bits(0x22, 0x03, 0x02)
    for i, enable in enumerate((0, 0x03, 0)):  # only the crown's going down and coming up pull the interrupt line low
        _put(0x40 + i, enable)
        _put(0x48 + i, 0xFF)


def rail(name, on=True):
    """Switch one of RAILS, such as "radio" for a program that drives the LoRa radio itself."""
    reg, bit = RAILS[name]
    _bits(reg, 1 << bit, 1 << bit if on else 0)


def amplifier(on):
    rail("speaker", on)


class Key:
    """The crown as something with value(): 0 while it is held. The power chip keeps its ups and downs until they are read, so
    a click is not lost while the program is busy; each counts for a moment, as long as the button's detector needs."""

    HOLD_MS = 50

    def __init__(self):
        self._int = machine.Pin(INT_PIN, machine.Pin.IN, machine.Pin.PULL_UP)
        self._level = 1
        self._next = []
        self._t = 0

    def value(self):
        if self._int.value() == 0:
            try:
                got = _get(0x49)
                _put(0x49, got)
            except OSError:
                got = 0
            down, up = got & 2, got & 1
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
    if not _get(0x00) & 0x08:
        return 0
    d = bus().readfrom_mem(ADDR, 0x34, 2)
    return (d[0] & 0x3F) << 8 | d[1]


def battery_percent():
    """What the chip reckons is left, 0 to 100."""
    return min(100, _get(0xA4)) if _get(0x00) & 0x08 else 0


def is_charging():
    return _get(0x01) >> 5 & 3 == 1


def _screen(on):
    import twatch_lcd

    lcd = twatch_lcd._instance
    if lcd is not None:
        (lcd.wake if on else lcd.sleep)()


def power_off():
    """Switch the watch off; the crown switches it on again."""
    _bits(0x10, 0x01, 0x01)
    time.sleep_ms(500)
    return False


def lightsleep(ms=None):
    """Light sleep; the screen and the rest keep their state."""
    if ms is None:
        machine.lightsleep()
    else:
        machine.lightsleep(int(ms))


def deepsleep(ms=None):
    """Deep sleep with only the clock on, a restart on wake-up. Without a time (or with 0) the watch switches off."""
    _screen(False)
    if not ms:
        power_off()
        machine.deepsleep()
        return
    _put(0x90, 1 << RAILS["clock"][1])
    machine.deepsleep(int(ms))


def reset():
    machine.reset()
