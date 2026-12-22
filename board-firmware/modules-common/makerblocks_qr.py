# makerblocks_qr.py - QR codes (ISO/IEC 18004): bytes, error correction level M (15 % may be covered), the smallest of
# versions 1 to 10 (21 to 57 squares a side) that holds the text, at most 213 bytes. The mask is always number 0: any
# mask is valid, and trying all eight for the prettiest one takes a small board seconds.

# Per version: check bytes per block, blocks of the first size and their data bytes, blocks one byte longer
_BLOCKS = (
    (10, 1, 16, 0), (16, 1, 28, 0), (26, 1, 44, 0), (18, 2, 32, 0), (24, 2, 43, 0),
    (16, 4, 27, 0), (18, 4, 31, 0), (22, 2, 38, 2), (22, 3, 36, 2), (26, 4, 43, 1),
)
_ALIGN = ((), (6, 18), (6, 22), (6, 26), (6, 30), (6, 34), (6, 22, 38), (6, 24, 42), (6, 26, 46), (6, 28, 50))
_exp = None
_log = None


def _tables():
    global _exp, _log
    if _exp is None:
        _exp, _log = bytearray(512), bytearray(256)
        x = 1
        for i in range(255):
            _exp[i] = _exp[i + 255] = x
            _log[x] = i
            x <<= 1
            if x & 256:
                x ^= 0x11D


def _generator(n):
    g = bytearray((1,))
    for i in range(n):
        new = bytearray(len(g) + 1)
        for j, v in enumerate(g):
            new[j] ^= v
            if v:
                new[j + 1] ^= _exp[_log[v] + i]
        g = new
    return g


def _check(data, g):
    n = len(g) - 1
    rem = bytearray(data) + bytearray(n)
    for i in range(len(data)):
        c = rem[i]
        if c:
            c = _log[c]
            for j in range(1, n + 1):
                if g[j]:
                    rem[i + j] ^= _exp[_log[g[j]] + c]
    return rem[len(data):]


def _codewords(text):
    """(version, the bytes of the code, blocks interleaved)."""
    for version, (n, a, size, b) in enumerate(_BLOCKS, 1):
        room = a * size + b * (size + 1)
        head = 2 if version < 10 else 3
        if len(text) + head <= room:
            break
    else:
        raise ValueError("a QR code holds at most 213 bytes, this text has %d" % len(text))
    # Mode 0100, the length (8 bits, 16 from version 10), the bytes, 0000: all shifted by half a byte
    count = bytes((len(text),)) if version < 10 else bytes((len(text) >> 8, len(text) & 255))
    data = bytearray()
    carry = 4
    for v in count + text:
        data.append(carry << 4 | v >> 4)
        carry = v & 15
    data.append(carry << 4)
    i = 0
    while len(data) < room:
        data.append((0xEC, 0x11)[i & 1])
        i += 1
    _tables()
    g = _generator(n)
    blocks = []
    at = 0
    for k in range(a + b):
        length = size + (k >= a)
        blocks.append(data[at:at + length])
        at += length
    checks = [_check(block, g) for block in blocks]
    out = bytearray()
    for i in range(size + 1):
        for block in blocks:
            if i < len(block):
                out.append(block[i])
    for i in range(n):
        for c in checks:
            out.append(c[i])
    return version, out


def encode(text):
    """The code as (squares a side, one byte per square: 1 is dark)."""
    version, words = _codewords(text.encode() if isinstance(text, str) else bytes(text))
    n = 17 + 4 * version
    FREE = 2
    m = bytearray(b"\x02" * (n * n))

    def put(y, x, dark):
        if 0 <= y < n and 0 <= x < n:
            m[y * n + x] = 1 if dark else 0

    for oy, ox in ((0, 0), (0, n - 7), (n - 7, 0)):  # the three corner marks and the light frame around them
        for y in range(-1, 8):
            for x in range(-1, 8):
                edge = max(abs(y - 3), abs(x - 3))
                put(oy + y, ox + x, edge != 2 and edge != 4)
    for cy in _ALIGN[version - 1]:
        for cx in _ALIGN[version - 1]:
            if m[cy * n + cx] != FREE:
                continue
            for y in range(-2, 3):
                for x in range(-2, 3):
                    put(cy + y, cx + x, max(abs(y), abs(x)) != 1)
    for i in range(8, n - 8):
        put(6, i, i % 2 == 0)
        put(i, 6, i % 2 == 0)
    # Format: level M (00) and mask 0, with its check bits, twice; the one square that is always dark
    form = 0b101010000010010
    bits = [form >> i & 1 for i in range(15)]
    for i in range(6):
        put(i, 8, bits[i])
    put(7, 8, bits[6])
    put(8, 8, bits[7])
    put(8, 7, bits[8])
    for i in range(9, 15):
        put(8, 14 - i, bits[i])
    for i in range(8):
        put(8, n - 1 - i, bits[i])
    for i in range(8, 15):
        put(n - 15 + i, 8, bits[i])
    put(n - 8, 8, 1)
    if version >= 7:
        rem = version
        for _ in range(12):
            rem = rem << 1 ^ (rem >> 11) * 0x1F25
        info = version << 12 | rem
        for i in range(18):
            a, b = n - 11 + i % 3, i // 3
            put(a, b, info >> i & 1)
            put(b, a, info >> i & 1)
    # The bytes, in columns of two from the right, up and down; mask 0 turns every second square around
    i = 0
    total = len(words) * 8
    up = True
    col = n - 1
    while col > 0:
        if col == 6:
            col -= 1
        for k in range(n):
            y = n - 1 - k if up else k
            for x in (col, col - 1):
                at = y * n + x
                if m[at] == FREE:
                    bit = words[i >> 3] >> (7 - (i & 7)) & 1 if i < total else 0
                    i += 1
                    m[at] = bit ^ ((y + x) & 1 ^ 1)
        up = not up
        col -= 2
    return n, m


def content(kind, text):
    """What a code of a kind holds: "text", "url", "wifi" ("name, password"), "email", "phone", "place" ("lat, lon")."""
    text = str(text).strip() if kind != "text" else str(text)
    if kind == "url":
        return text if "://" in text else "https://" + text
    if kind == "email":
        return text if text.lower().startswith("mailto:") else "mailto:" + text
    if kind == "phone":
        return text if text.lower().startswith("tel:") else "tel:" + "".join(c for c in text if c in "+0123456789*#")
    if kind == "place":
        return "geo:" + "".join(text.split())
    if kind == "wifi":
        name, _, password = text.partition(",")
        q = "".join
        esc = lambda s: q("\\" + c if c in '\\;,":' else c for c in s.strip())
        if password.strip():
            return "WIFI:T:WPA;S:%s;P:%s;;" % (esc(name), esc(password))
        return "WIFI:T:nopass;S:%s;;" % esc(name)
    return text


def draw(kind, text, x, y, side, dark=0x000000, light=0xFFFFFF):
    """Draw a code with its top left corner at x, y and at most side pixels a side, the light frame that scanners need
    included. Returns the pixels it takes: every square is a whole number of pixels."""
    import makerblocks as mb

    n, m = encode(content(kind, text))
    quiet = 2 if side < (n + 8) * 2 else 4  # a tight place gets a narrower frame
    scale = int(side) // (n + 2 * quiet)
    if scale < 1:
        raise ValueError("this QR code needs at least %d pixels a side" % (n + 4))
    size = (n + 2 * quiet) * scale
    x, y = int(x), int(y)
    mb.draw_rectangle(x, y, size, size, light)
    for row in range(n):
        start = None
        for col in range(n + 1):  # dark squares next to each other are one rectangle
            on = col < n and m[row * n + col]
            if on and start is None:
                start = col
            elif not on and start is not None:
                mb.draw_rectangle(x + (quiet + start) * scale, y + (quiet + row) * scale, (col - start) * scale, scale, dark)
                start = None
    return size
