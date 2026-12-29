# The micro:bit's `log`, as in its MicroPython (src/codal_port/modlog.c). The file with the data that its drive shows is not there:
# with mirroring on, the rows are printed.
import time

MILLISECONDS = 1
SECONDS = 10
MINUTES = 600
HOURS = 36000
DAYS = 864000

_UNITS = {MILLISECONDS: "milliseconds", SECONDS: "seconds", MINUTES: "minutes", HOURS: "hours", DAYS: "days"}
_labels = []
_stamp = SECONDS
_is_mirrored = False


def _print(cells):
    if _is_mirrored:
        print(",".join(cells))


def _heading():
    _print(([] if _stamp is None else ["Time (%s)" % _UNITS.get(_stamp, "")]) + _labels)


def set_labels(*labels, timestamp=SECONDS):
    global _stamp
    is_new = timestamp != _stamp
    _stamp = timestamp
    fresh = [label for label in labels if label not in _labels]
    _labels.extend(fresh)
    if labels and (fresh or is_new):
        _heading()


def set_mirroring(serial):
    global _is_mirrored
    _is_mirrored = bool(serial)


def delete(full=False):
    _labels.clear()


def add(*args, **data):
    if len(args) > 1:
        raise ValueError("too many arguments")
    if args:
        data = args[0]
        if not isinstance(data, dict):
            raise ValueError("expecting a dict")
    fresh = [label for label in data if label not in _labels]
    if fresh:
        _labels.extend(fresh)
        _heading()
    ms = time.ticks_ms()
    cells = [] if _stamp is None else [str(ms) if _stamp == MILLISECONDS else "%.2f" % (ms / (_stamp * 100))]
    _print(cells + [str(data.get(label, "")) for label in _labels])
