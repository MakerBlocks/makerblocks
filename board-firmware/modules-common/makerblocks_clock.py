# makerblocks_clock: the date and time (the Clock blocks), for the boards with a clock chip that runs on by itself while the
# board is off. A board names its chip once, in configure(). The chip keeps local time; the system clock follows it, so
# time.localtime() is right in a program too.
import time

_factory = None
_chip = None

DAYS = ("Monday", "Tuesday", "Wednesday", "Thursday", "Friday", "Saturday", "Sunday")


def configure(factory):
    """factory() gives a chip with get() -> (year, month, day, hour, minute, second) or None when it was never set, and
    set(the same)."""
    global _factory, _chip
    _factory = factory
    _chip = None


def _get():
    global _chip
    if _chip is None:
        if _factory is None:
            raise RuntimeError("this board has no clock chip")
        _chip = _factory()
    return _chip


def _weekday(y, m, d):
    """1 = Monday ... 7 = Sunday."""
    return time.localtime(time.mktime((y, m, d, 12, 0, 0, 0, 0)))[6] + 1


def now():
    """(year, month, day, hour, minute, second); 2000-01-01 00:00:00 when the clock was never set."""
    return _get().get() or (2000, 1, 1, 0, 0, 0)


def is_set():
    """Whether the clock has a time: it loses it when its battery runs empty."""
    return _get().get() is not None


def get(what="hour"):
    """"year", "month", "day", "weekday" (1 = Monday), "hour", "minute" or "second" as a number."""
    t = now()
    if what == "weekday":
        return _weekday(*t[:3])
    return t[("year", "month", "day", "hour", "minute", "second").index(what)]


def text(what="time"):
    """"time" (09:05), "seconds" (09:05:30), "date" (2027-01-31) or "weekday" (Monday) as text."""
    t = now()
    if what == "date":
        return "%04d-%02d-%02d" % t[:3]
    if what == "weekday":
        return DAYS[_weekday(*t[:3]) - 1]
    return ("%02d:%02d:%02d" % t[3:]) if what == "seconds" else "%02d:%02d" % t[3:5]


def set(year, month, day, hour, minute, second=0):
    """Set the clock; a date or time that does not exist is refused."""
    t = tuple(int(v) for v in (year, month, day, hour, minute, second))
    if not (2000 <= t[0] <= 2099 and 1 <= t[1] <= 12 and 1 <= t[2] <= _month_days(t[0], t[1]) and 0 <= t[3] < 24
            and 0 <= t[4] < 60 and 0 <= t[5] < 60):
        raise ValueError("no such date or time: %04d-%02d-%02d %02d:%02d:%02d" % t)
    _get().set(t)
    _system(t)
    return t


def _month_days(y, m):
    if m == 2:
        return 29 if y % 4 == 0 else 28  # 2000 to 2099
    return 30 if m in (4, 6, 9, 11) else 31


def _system(t):
    import machine

    machine.RTC().datetime((t[0], t[1], t[2], _weekday(*t[:3]) - 1, t[3], t[4], t[5], 0))


def start():
    """At boot: the system clock takes the chip's time, when it has one. A board whose chip does not answer still starts."""
    try:
        t = _get().get()
        if t is not None:
            _system(t)
    except Exception as e:
        print("clock:", e)


def set_from_internet(offset=0):
    """Set the clock from a time server; offset is your time zone's difference to UTC in hours (5.5 for India). The board has
    to be on a Wi-Fi network."""
    import ntptime

    utc = ntptime.time()
    return set(*time.localtime(utc + int(float(offset) * 3600))[:6])


def _bcd(v):
    return v // 10 << 4 | v % 10


def _dec(v):
    return (v >> 4) * 10 + (v & 15)


class PCF85063:
    """NXP PCF85063A (I2C 0x51)."""

    SECONDS = 0x04  # then minutes, hours, days, weekdays, months, years
    LOST = 0x80  # in the seconds: the clock stopped at some time, so what it shows is not the time

    def __init__(self, i2c, addr=0x51):
        self.i2c = i2c
        self.addr = addr

    def get(self):
        d = self.i2c.readfrom_mem(self.addr, self.SECONDS, 7)
        if d[0] & self.LOST:
            return None
        return (2000 + _dec(d[6]), _dec(d[5] & 0x1F), _dec(d[3] & 0x3F), _dec(d[2] & 0x3F), _dec(d[1] & 0x7F), _dec(d[0] & 0x7F))

    def set(self, t):
        y, mo, d, h, mi, s = t
        self.i2c.writeto_mem(self.addr, 0x00, b"\x00")  # running, 24 hours
        self.i2c.writeto_mem(self.addr, self.SECONDS,
                             bytes((_bcd(s), _bcd(mi), _bcd(h), _bcd(d), _weekday(y, mo, d) % 7, _bcd(mo), _bcd(y - 2000))))


class PCF8563(PCF85063):
    """NXP PCF8563 (I2C 0x51): the same registers two places lower, and a century bit in the months."""

    SECONDS = 0x02
