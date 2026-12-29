# The micro:bit's `radio`, as in its MicroPython (src/codal_port/modradio.c). At the other end is the person: a second micro:bit of
# the same group and channel (src/microbit.ts).
import _sim
from binascii import hexlify, unhexlify

RATE_1MBIT = 0
RATE_2MBIT = 1

# what stands before a text
_TEXT = b"\x01\x00\x01"
_LIMITS = {
    "length": (1, 251),
    "queue": (1, 254),
    "channel": (0, 83),
    "power": (0, 7),
    "data_rate": (0, 2),
    "address": None,
    "group": (0, 255),
}
_config = {}
_is_on = False


def _tell():
    _sim.ask("radio-on", _is_on, _config["length"], _config["queue"])


def reset():
    _config.update(length=32, queue=3, channel=7, power=6, address=0x75626974, group=0, data_rate=RATE_1MBIT)


def config(*args, **changes):
    if args:
        raise TypeError("arguments must be keywords")
    for name, value in changes.items():
        if name not in _LIMITS:
            raise ValueError("unknown argument '%s'" % name)
        limits = _LIMITS[name]
        if limits and not limits[0] <= int(value) <= limits[1]:
            raise ValueError("value out of range for argument '%s'" % name)
    _config.update(changes)
    _tell()


def on():
    global _is_on
    _is_on = True
    _tell()


def off():
    global _is_on
    _is_on = False
    _tell()


def _check():
    if not _is_on:
        raise ValueError("radio is not enabled")


def send_bytes(message):
    _check()
    _sim.ask("radio-send", hexlify(bytes(message)[: _config["length"]]).decode())


def send(message):
    if not isinstance(message, (str, bytes)):
        raise TypeError("can't convert '%s' object to str implicitly" % type(message).__name__)
    send_bytes(_TEXT + (message.encode() if isinstance(message, str) else message))


def receive_full():
    """What came in, how strong (dBm) and when (in microseconds); None for nothing."""
    _check()
    packet = _sim.ask("radio-take")
    if packet is None:
        return None
    data, at = packet.split()
    return (unhexlify(data[1:]), -55, int(at))


def receive_bytes():
    packet = receive_full()
    return packet and packet[0]


def receive_bytes_into(buffer):
    data = receive_bytes()
    if data is None:
        return None
    count = min(len(buffer), len(data))
    buffer[:count] = data[:count]
    return len(data)


def receive():
    data = receive_bytes()
    if data is None:
        return None
    if data[:3] != _TEXT:
        raise ValueError("received packet is not a string")
    return data[3:].decode()


reset()
on()
