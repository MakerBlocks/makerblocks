# makerblocks_msg.py - short texts between boards, to every board that listens: over a Wi-Fi network (UDP broadcast) or
# over Bluetooth, straight from board to board (advertisements, no pairing and no connection).
#
# Bluetooth shares the radio with the programming link (ble_serial.py): a message replaces the link's advertisement for
# a moment, and an editor that is connected stays connected. A Bluetooth text goes in parts of PART bytes, each repeated
# for a while, since nobody confirms them.
import micropython
import time

WIFI = "wifi"
BLUETOOTH = "bluetooth"
PORT = 8267
MOST = 16  # messages kept until the program takes them; the oldest go first
MAX_BYTES = {WIFI: 1000, BLUETOOTH: 128}
_MAGIC = b"MBm1"
PART = 16
_PART_MS = 200
_COMPANY = b"\xff\xff"  # the Bluetooth company id for tests and own use
_IRQ_SCAN_RESULT = 5

_inbox = {WIFI: [], BLUETOOTH: []}
_text = {WIFI: "", BLUETOOTH: ""}
_sender = {WIFI: "", BLUETOOTH: ""}
_sock = None
_scanning = False
_number = 0
_parts = {}  # (sender, number) -> [parts]
_done = []  # the last messages taken together, so a repeated part does not start them again


def _me():
    import makerblocks_net

    return makerblocks_net.name()


def _cut(text, limit):
    """text as at most limit bytes of UTF-8, never in the middle of a character."""
    data = str(text).encode()
    if len(data) > limit:
        while data[limit] & 0xC0 == 0x80:  # the first byte cut off goes on with a character
            limit -= 1
        data = data[:limit]
    return data


def _keep(by, sender, text):
    box = _inbox[by]
    if len(box) >= MOST:
        box.pop(0)
    box.append((sender, text))


def listen(by=WIFI):
    """Start receiving; sending and received() do it by themselves."""
    if by == BLUETOOTH:
        _listen_bluetooth()
    else:
        _listen_wifi()


def send(text, by=WIFI):
    """Send a text to all boards that listen the same way: False when the board is on no network."""
    global _number
    listen(by)
    data = _cut(text, MAX_BYTES[by])
    if by == BLUETOOTH:
        _number = _number + 1 & 0xFF
        _send_bluetooth(data)
        return True
    import makerblocks_net

    if not makerblocks_net.connected():
        return False
    name = _me().encode()
    try:
        _sock.sendto(_MAGIC + bytes((len(name),)) + name + data, ("255.255.255.255", PORT))
    except OSError:
        return False
    return True


def received(by=WIFI):
    """Take the next message: True when there was one; text() and sender() are its."""
    listen(by)
    if by != BLUETOOTH:
        _read_wifi()
    box = _inbox[by]
    if not box:
        return False
    _sender[by], _text[by] = box.pop(0)
    return True


def text(by=WIFI):
    return _text[by]


def sender(by=WIFI):
    """The name of the board the last message came from."""
    return _sender[by]


# ---- Wi-Fi ------------------------------------------------------------------------------------------------------------

def _listen_wifi():
    global _sock
    if _sock is None:
        import socket
        import makerblocks_net

        makerblocks_net.station()
        s = socket.socket(socket.AF_INET, socket.SOCK_DGRAM)
        s.setsockopt(socket.SOL_SOCKET, socket.SO_REUSEADDR, 1)
        s.setsockopt(socket.SOL_SOCKET, socket.SO_BROADCAST, 1)
        s.bind(("", PORT))
        s.setblocking(False)
        _sock = s


def _read_wifi():
    me = _me()
    while True:
        try:
            data, _ = _sock.recvfrom(1200)
        except OSError:
            return
        if data[:4] != _MAGIC or len(data) < 5:
            continue
        n = data[4]
        try:
            sender = data[5:5 + n].decode()
            body = data[5 + n:].decode()
        except (UnicodeError, ValueError):
            continue
        if sender != me:  # a broadcast comes back to the board that sent it
            _keep(WIFI, sender, body)


# ---- Bluetooth ----------------------------------------------------------------------------------------------------------

def _id():
    import makerblocks_net

    return bytes(makerblocks_net._id())


def _advertisement(sender, number, part, parts, data):
    """One part as an advertisement: flags, then manufacturer data MB, the sender's two bytes, message number, which part
    of how many, and the text's bytes."""
    body = _COMPANY + b"MB" + sender + bytes((number, part << 4 | parts - 1)) + data
    return b"\x02\x01\x06" + bytes((len(body) + 1, 0xFF)) + body


def _read_advertisement(adv):
    """(sender, number, part, parts, data) of an advertisement of ours, else None."""
    i = 0
    n = len(adv)
    while i + 1 < n:
        size = adv[i]
        if size == 0:
            return None
        if adv[i + 1] == 0xFF and size >= 9 and bytes(adv[i + 2:i + 6]) == _COMPANY + b"MB":
            which = adv[i + 9]
            return bytes(adv[i + 6:i + 8]), adv[i + 8], which >> 4, (which & 15) + 1, bytes(adv[i + 10:i + 1 + size])
        i += size + 1
    return None


def _take_part(found):
    sender, number, part, parts, data = found
    key = (sender, number)
    if key in _done:
        return
    have = _parts.get(key)
    if have is None:
        if len(_parts) > 4:  # senders that went away in the middle
            _parts.clear()
        have = _parts[key] = [None] * parts
    if part >= len(have):
        return
    have[part] = data
    if None in have:
        return
    del _parts[key]
    _done.append(key)
    if len(_done) > 8:
        _done.pop(0)
    try:
        body = b"".join(have).decode()
    except (UnicodeError, ValueError):
        return
    _keep(BLUETOOTH, "makerblocks-%02x%02x" % (sender[0], sender[1]), body)


def _irq(event, data):
    if event == _IRQ_SCAN_RESULT:
        found = _read_advertisement(bytes(data[4]))
        if found and found[0] != _id():
            micropython.schedule(_take_part, found)


def _listen_bluetooth():
    global _scanning
    if _scanning:
        return
    import makerblocks_gatt

    ble = makerblocks_gatt.ble()
    makerblocks_gatt.listen(_irq)
    ble.gap_scan(0, 60000, 30000, False)  # for good, half of the time
    _scanning = True


def _send_bluetooth(data):
    import makerblocks_gatt

    me = _id()
    parts = max(1, (len(data) + PART - 1) // PART)
    ble = makerblocks_gatt.ble()
    try:
        for i in range(parts):
            ble.gap_advertise(None)
            ble.gap_advertise(20000, adv_data=_advertisement(me, _number, i, parts, data[i * PART:(i + 1) * PART]),
                              connectable=False)
            time.sleep_ms(_PART_MS)
    finally:
        ble.gap_advertise(None)
        makerblocks_gatt.resume()  # the programming link is found again
