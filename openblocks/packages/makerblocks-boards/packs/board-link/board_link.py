# board_link.py: messages between two or more boards, over two wires (UART) or by radio (ESP-NOW), and what other devices send over
# a UART: lines of text and packets of bytes (MakerBlocks).
#
# A message has a name and a value: a number, a text, bytes or a list. On the way it is a frame
#   0xB5 0x4C | length (2 bytes, low first) | kind | number | the sender's id (3 bytes) | the kind's bytes | CRC (2 bytes)
# and one that arrives damaged is thrown away. By radio a message is repeated until every board heard lately has confirmed it, at
# most TRIES times, and taken once: the radio of a board on a Wi-Fi network sleeps between the network's beacons and misses a lot. A link says hello every second, so that connected() knows whether somebody is there.
#
# Boards hear each other by radio on the same Wi-Fi channel only, and one that has joined a network has to use the network's. So a
# board that has not, and hears nobody, asks on one channel after the other; who is there answers at once. Neighbouring channels
# overlap: an answer is heard on the wrong one too, but then much is lost. So every hello says which channel it is sent on.
#
# What arrived is kept, the last KEPT of it, and each asker has its own place in it: several "when" blocks see the same messages.
import binascii
import gc
import hashlib
import json
import os
import struct
import time

import machine

try:
    import cryptolib
except ImportError:
    cryptolib = None

import makerblocks

START = b"\xb5\x4c"
BAUD = 115200
BUFFER = 2048  # what a UART keeps while the program is busy
KEPT = 16
HELLO, MESSAGE, SOUND, GOT = 0, 1, 2, 3
HELLO_MS = 1000
GONE_MS = 3500
MOST = {"wire": 1024, "radio": 241}  # bytes between a frame's head and its CRC
TRIES = 26  # 0.6 seconds
ALONE = 3  # copies when nobody was heard lately
AGAIN_MS = 23
ID = machine.unique_id()[-3:]
CHANNELS = 13
HOP_MS = 90  # on a channel, before the search goes on to the next
REST_MS = 2500  # on channel 1 between two searches

_links = {}
_readers = {}
_message = ("", 0, "")
_line = ""
_packet = b""
_own_name = None


class _Kept:
    """The last things that arrived, and how far each asker has got."""

    def __init__(self):
        self.items = []
        self.first = 0  # the number of items[0]
        self.places = {}

    def add(self, item):
        self.items.append(item)
        if len(self.items) > KEPT:
            self.items.pop(0)
            self.first += 1

    def next(self, asker, fits):
        """The next item for this asker that fits, else None."""
        i = max(self.places.get(asker, 0) - self.first, 0)
        while i < len(self.items):
            item = self.items[i]
            i += 1
            if fits(item):
                self.places[asker] = self.first + i
                return item
        self.places[asker] = self.first + i
        return None


# ---- values -----------------------------------------------------------------------------------------------------------

def _pack_value(value):
    if isinstance(value, (bytes, bytearray, memoryview)):
        return b"b" + bytes(value)
    if isinstance(value, str):
        return b"s" + value.encode()
    return b"j" + json.dumps(value).encode()


def _unpack_value(data):
    kind, body = data[:1], data[1:]
    if kind == b"b":
        return bytes(body)
    text = str(body, "utf-8")
    return _number(text) if kind == b"s" else json.loads(text)


def _number(text):
    """A text that is just a number as that number, as in Scratch: "50" is 50, but "007" and "1e3" stay texts."""
    for kind in (int, float):
        try:
            if str(kind(text)) == text:
                return kind(text)
        except ValueError:
            pass
    return text


def _named(text, most=40):
    """A short text with its length in front."""
    data = str(text).encode()
    if len(data) > most:
        raise ValueError("the name %s is too long: at most %d letters" % (text, most))
    return bytes((len(data),)) + data


# ---- links ------------------------------------------------------------------------------------------------------------

def _frame(kind, number, body):
    head = START + struct.pack("<HBB", len(body), kind, number)
    return head + body + struct.pack("<H", binascii.crc32(body, binascii.crc32(head[2:])) & 0xFFFF)


class _Link:
    """What the two kinds of link share: frames out of bytes, messages out of frames."""

    def __init__(self, n):
        self.n = n
        self.kept = _Kept()
        self.sounds = None  # a function that takes (number, bytes): the sound of a stream
        self.number = 0
        self.heard = None  # when the last frame came
        self.greeted = None  # when the last hello went out
        self.key = None
        self.damaged = 0
        self.seen = []  # the last messages by radio, to take each once
        self.others = {}  # the boards heard: id -> when
        self.reading = False  # the sound of a stream is asked for by a timer, in the middle of anything

    def send(self, kind, body, number=None):
        body = ID + body
        if self.key is not None:
            body = _lock(self.key, body)
        most = MOST[self.way]
        if len(body) > most:
            raise ValueError("this message is too long for link #%d: %d bytes, at most %d fit" % (self.n, len(body), most))
        if number is None:
            number = self.number = self.number + 1 & 0xFF
        frame = _frame(kind, number, body)
        ok = self.put(frame)
        if kind == MESSAGE and self.way == "radio":
            now = time.ticks_ms()
            wait = {who for who, when in self.others.items() if time.ticks_diff(now, when) < GONE_MS}
            self.again.append([TRIES if wait else ALONE, frame, number, wait])
            if self.timer is None:
                self.timer = machine.Timer(-1)
                self.timer.init(mode=machine.Timer.PERIODIC, period=AGAIN_MS, callback=self.repeat)
        return ok

    def take(self, kind, number, body):
        if self.key is not None:
            body = _unlock(self.key, body)
            if body is None:
                return
        who, body = body[:3], body[3:]
        if len(who) < 3 or (who == ID and self.way == "radio"):
            return
        self.heard = self.others[who] = time.ticks_ms()
        if kind == GOT:
            if body == ID:
                for copy in self.again:
                    if copy[2] == number:
                        copy[3].discard(who)
                        if not copy[3]:
                            copy[0] = 0
        elif kind == HELLO:
            self.greeted_by(who, body)
        elif kind == SOUND:
            if self.sounds is not None:
                self.sounds(number, body)
        elif kind == MESSAGE:
            if self.way == "radio":
                self.send(GOT, who, number)
                if (who, number) in self.seen:
                    return
                self.seen.append((who, number))
                if len(self.seen) > 16:
                    self.seen.pop(0)
            try:
                i = 1 + body[0]
                sender = str(body[1:i], "utf-8")
                j = i + 1 + body[i]
                name = str(body[i + 1:j], "utf-8")
                self.kept.add((name, _unpack_value(body[j:]), sender))
            except (ValueError, IndexError):
                self.damaged += 1

    def greet(self):
        now = time.ticks_ms()
        if self.greeted is None or time.ticks_diff(now, self.greeted) >= HELLO_MS:
            self.greeted = now
            self.send(HELLO, self.hello())

    def hello(self):
        return b""

    def greeted_by(self, who, body):
        pass


class _Wire(_Link):
    way = "wire"

    def __init__(self, n, tx, rx):
        super().__init__(n)
        self.uart = _open_uart(n, tx, rx)
        self.bytes = bytearray()

    def put(self, frame):
        return self.uart.write(frame) == len(frame)

    def read(self):
        while self.uart.any():
            self.bytes.extend(self.uart.read(self.uart.any()) or b"")
            self.sort()

    def sort(self):
        """Take the whole frames out of the bytes; what is no frame is skipped."""
        data = self.bytes
        at = 0
        while True:
            at = _find(data, START, at)
            if at < 0:
                at = len(data) - (1 if data[-1:] == START[:1] else 0)
                break
            if len(data) - at < 6:
                break
            size, kind, number = struct.unpack_from("<HBB", data, at + 2)
            if size > MOST["wire"]:
                at += 1
                continue
            end = at + 6 + size
            if len(data) < end + 2:
                break
            if binascii.crc32(memoryview(data)[at + 2:end]) & 0xFFFF != data[end] | data[end + 1] << 8:
                self.damaged += 1
                at += 1
                continue
            self.take(kind, number, bytes(data[at + 6:end]))
            at = end + 2
        if at:
            self.bytes = data[at:]


class _Radio(_Link):
    way = "radio"

    def __init__(self, n, group):
        super().__init__(n)
        self.group = group
        self.hop = 0  # the channel of the search, 0: none is going on
        self.hopped = time.ticks_add(time.ticks_ms(), -REST_MS)  # the first search starts at once
        self.again = []  # [how often still, frame, number, who has not confirmed it]
        self.timer = None
        self.tray = []  # frames that came by radio: its interrupt only puts them here, the program's own turn takes them

    def repeat(self, _):
        """The next copy of every message that still has some. A timer calls it at any moment: it changes the list in place."""
        i = 0
        while i < len(self.again):
            copy = self.again[i]
            if copy[0] > 0:
                copy[0] -= 1
                self.put(copy[1])
                i += 1
            else:
                del self.again[i]
        if not self.again and self.timer is not None:
            self.timer.deinit()
            self.timer = None

    def hello(self, ask=False):
        """What a hello says: whether it is a question, the channel, and whether this board has to stay there."""
        return bytes((ask, makerblocks._radio_sta.config("channel"), makerblocks._radio_sta.isconnected()))

    def greeted_by(self, who, body):
        """Go to the other board's channel. When both are free to move, only the one with the higher number does."""
        if len(body) < 3:
            return
        if not makerblocks._radio_sta.isconnected() and (body[2] or who < ID) and body[1] != makerblocks._radio_sta.config("channel"):
            makerblocks.radio_set_channel(body[1])
        if body[0]:
            self.send(HELLO, self.hello())

    def greet(self):
        """Say hello, or look for the others on the next channel."""
        now = time.ticks_ms()
        if (self.heard is not None and time.ticks_diff(now, self.heard) < GONE_MS) or makerblocks._radio_sta.isconnected():
            self.hop = 0
            return super().greet()
        if time.ticks_diff(now, self.hopped) < (HOP_MS if self.hop else REST_MS):
            return super().greet()
        self.hopped = now
        self.hop = (self.hop + 1) % (CHANNELS + 1)
        makerblocks.radio_set_channel(self.hop or 1)
        if self.hop:
            self.send(HELLO, self.hello(True))

    def put(self, frame):
        makerblocks.radio_config(self.group)
        return bool(makerblocks.radio_send(frame))

    def read(self):
        makerblocks._radio_drain(makerblocks._radio)
        while self.tray:
            self.frame(self.tray.pop(0))

    def frame(self, data):
        if len(data) < 8:
            return
        size, kind, number = struct.unpack_from("<HBB", data, 2)
        end = 6 + size
        if len(data) != end + 2 or binascii.crc32(memoryview(data)[2:end]) & 0xFFFF != data[end] | data[end + 1] << 8:
            self.damaged += 1
            return
        self.take(kind, number, bytes(data[6:end]))


def _find(data, what, start):
    """bytearray.find, which not every firmware has."""
    first, n = what[0], len(what)
    for i in range(start, len(data) - n + 1):
        if data[i] == first and data[i:i + n] == what:
            return i
    return -1


def _open_uart(n, tx, rx, baud=BAUD):
    uart = makerblocks.enable_uart(n, tx, rx, baud)
    try:
        uart.init(baudrate=int(baud), rxbuf=BUFFER)
    except (TypeError, ValueError):
        pass  # a port that cannot change its buffer
    return uart


def setup_wire(n, tx, rx):
    """Link #n over the board's UART #n: TX goes to the other board's RX, RX to its TX, and GND to GND."""
    _links[int(n)] = _Wire(int(n), tx, rx)


def _from_radio():
    """A frame came by radio: take ours out of the queue of the Wireless blocks."""
    queue = makerblocks._radio_queue
    if queue and isinstance(queue[-1][0], (bytes, bytearray)) and queue[-1][0][:2] == START:
        data = queue.pop()[0]
        for link in _links.values():
            if link.way == "radio" and len(link.tray) < 40:
                link.tray.append(data)
    elif _other_hook is not None:
        _other_hook()


_other_hook = None


def setup_radio(n, group=1):
    """Link #n by radio, to every board near by with the same group (0 to 255)."""
    global _other_hook
    if not hasattr(makerblocks, "radio_send"):
        raise RuntimeError("this board has no radio for a wireless link: use two wires")
    makerblocks.radio_config(int(group))
    gc.collect()  # Wi-Fi needs memory of its own, and an ESP32-C3 has little
    makerblocks.radio_on()
    if makerblocks._radio_hook is not _from_radio:
        _other_hook = makerblocks._radio_hook
        makerblocks._radio_hook = _from_radio  # so that frames, which are no text, are not thrown away
    for m in [m for m in _links if _links[m].way == "radio"]:
        del _links[m]
    _links[int(n)] = _Radio(int(n), int(group))


def link(n):
    if int(n) not in _links:
        raise ValueError("link #%s is not set up: put a \"set up link #%s\" block first" % (n, n))
    return _links[int(n)]


def _me():
    """This board's name, read once: it is in a file."""
    global _own_name
    if _own_name is None:
        try:
            import makerblocks_net

            _own_name = makerblocks_net.name()
        except (ImportError, AttributeError):
            _own_name = "board"
    return _own_name


def _ask(n):
    """The link, with what has arrived until now."""
    one = link(n)
    if not one.reading:
        one.reading = True
        try:
            one.greet()
            one.read()
        finally:
            one.reading = False
    return one


def send(n, name, value=""):
    """Send a message; False when it could not go out."""
    return _ask(n).send(MESSAGE, _named(_me()) + _named(name) + _pack_value(value))


def arrived(n, name=None):
    """True once for every message with this name (None: every message); value(), name() and sender() are then its."""
    global _message
    found = _ask(n).kept.next(name, lambda m: name is None or m[0] == str(name))
    if found is None:
        return False
    _message = found
    return True


def name():
    return _message[0]


def value():
    return _message[1]


def sender():
    """The name of the board the message came from."""
    return _message[2]


def connected(n):
    """Whether the other board was heard in the last three seconds."""
    one = _ask(n)
    return one.heard is not None and time.ticks_diff(time.ticks_ms(), one.heard) < GONE_MS


# ---- a password -------------------------------------------------------------------------------------------------------
# Scrambled with AES-CBC, with eight bytes in front that only somebody with the password can make. A message that somebody recorded
# can still be sent again: this keeps out the neighbours, it is no lock for a door.

def protect(n, password):
    """Only boards with the same password understand this link."""
    if cryptolib is None:
        raise RuntimeError("this board cannot protect a link")
    link(n).key = hashlib.sha256(str(password).encode()).digest() if str(password) else None


def _tag(key, data):
    return hashlib.sha256(key + hashlib.sha256(key + data).digest()).digest()[:8]


def _aes(key, start):
    return cryptolib.aes(key[:16], 2, start)


def _lock(key, body):
    start = os.urandom(16)
    fill = 16 - len(body) % 16
    data = start + _aes(key, start).encrypt(body + bytes((fill,)) * fill)
    return _tag(key, data) + data


def _unlock(key, data):
    if len(data) < 40 or len(data) % 16 != 8 or data[:8] != _tag(key, data[8:]):
        return None
    body = _aes(key, data[8:24]).decrypt(data[24:])
    return body[: len(body) - body[-1]]


# ---- other devices: lines and packets of a UART ------------------------------------------------------------------------

class _Reader:
    """What a device sends over a UART that an "enable UART" block opened: lines, or packets when it was told how they look."""

    def __init__(self, n):
        self.n = n
        self.bytes = bytearray()
        self.kept = _Kept()
        self.start = None
        self.size = 0
        self.at = None  # the byte that holds a packet's length, None: every packet has size bytes

    def read(self):
        uart = makerblocks.uart(self.n)
        while uart.any():
            self.bytes.extend(uart.read(uart.any()) or b"")
            if self.start is None:
                self.lines()
            else:
                self.packets()

    def lines(self):
        while True:
            end = _find(self.bytes, b"\n", 0)
            if end < 0:
                if len(self.bytes) > BUFFER:  # no lines at all
                    self.bytes = bytearray()
                return
            line = bytes(self.bytes[:end])
            self.bytes = self.bytes[end + 1:]
            try:
                text = str(line, "utf-8")
            except UnicodeError:
                text = "".join(chr(b) if b < 128 else "?" for b in line)
            self.kept.add(text.rstrip("\r"))

    def packets(self):
        while True:
            at = _find(self.bytes, self.start, 0)
            if at < 0:
                keep = len(self.start) - 1
                if len(self.bytes) > keep:
                    self.bytes = self.bytes[len(self.bytes) - keep:]
                return
            if at:
                self.bytes = self.bytes[at:]
            size = self.size
            if self.at is not None:
                if len(self.bytes) < self.at:
                    return
                size += self.bytes[self.at - 1]
            if len(self.bytes) < size:
                return
            self.kept.add(bytes(self.bytes[:size]))
            self.bytes = self.bytes[size:]


def _reader(n):
    n = int(n)
    if n not in _readers:
        _readers[n] = _Reader(n)
    return _readers[n]


def line_arrived(n, start=""):
    """True once for every line of UART #n that starts with this text; line() is what follows it."""
    global _line
    reader = _reader(n)
    reader.read()
    start = str(start)
    found = reader.kept.next(start, lambda item: isinstance(item, str) and item.startswith(start))
    if found is None:
        return False
    _line = found[len(start):]
    return True


def line():
    return _line


def part(number, text, separator=","):
    """Part 1, 2, ... of a text cut at every separator; "" when there is none."""
    parts = str(text).split(str(separator)) if str(separator) else [str(text)]
    i = int(number) - 1
    return _number(parts[i].strip()) if 0 <= i < len(parts) else ""


def packets(n, start, size, at=None):
    """The packets on UART #n start with these bytes ("0xAA 0x55") and have size bytes, or, with a length byte at place `at`
    (the first byte is 1), size bytes more than it says."""
    from makerblocks_engines import _to_bytes

    first = _to_bytes(start)
    at = int(at) if at else None
    if not first:
        raise ValueError("a packet needs at least one byte to start with")
    if int(size) < (len(first) if at is None else 1):
        raise ValueError("a packet of %s bytes is shorter than its start" % size)
    reader = _reader(n)
    if (reader.start, reader.size, reader.at) != (first, int(size), at):
        reader.start, reader.size, reader.at = first, int(size), at
        reader.bytes = bytearray()


def packet_arrived(n):
    """True once for every packet of UART #n; packet() and number_at() are about it."""
    global _packet
    reader = _reader(n)
    reader.read()
    found = reader.kept.next(None, lambda item: isinstance(item, bytes))
    if found is None:
        return False
    _packet = found
    return True


def packet():
    """The packet's bytes, as text: "0xaa 0x55"."""
    return " ".join("0x%02x" % b for b in _packet)


def number_at(place, kind="B"):
    """The number at byte 1, 2, ... of the packet; kind is a struct format, "<h" for example. 0 past its end."""
    at = int(place) - 1
    if at < 0 or at + struct.calcsize(kind) > len(_packet):
        return 0
    return struct.unpack_from(kind, _packet, at)[0]
