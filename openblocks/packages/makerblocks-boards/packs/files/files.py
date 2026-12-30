# files: folders and files, in the board's own memory ("/songs/list.txt") and on an SD card ("/sd/songs/list.txt"). A board with a
# card slot has makerblocks_sd in its firmware; for the others setup_card() is one with a card module on four pins.
# Uploaded to /lib/files.py.
import os
import sys

import makerblocks_engines as engines

KEPT = ("/boot.py", "/main.py", "/wifi.ini", "/lib", "/assets", "/sd", "/")  # the program's own, not to be written over by a block

_open = {}  # number -> _File


class _Module:
    """The card module: what makerblocks_sd is on a board with a slot, for the other packs too, which import it by that name."""

    DIR = "/sd"

    def __init__(self, pins):
        self.pins = pins
        self.card = None

    def _answers(self):
        r = self.card.readblocks(0, bytearray(512))
        return r is not False and r == 0

    def ready(self):
        """Whether a card is in the module and can be used; it looks each time, so the card may be changed."""
        import vfs
        from machine import SDCard

        if self.card is not None:
            if self._answers():
                return True
            self.eject()
        card = None
        try:
            sck, mosi, miso, cs = self.pins
            # the last SPI controller, which the SPI blocks do not use when the chip has two; 10 MHz for loose wires
            card = SDCard(slot=2, sck=sck, mosi=mosi, miso=miso, cs=cs, freq=10000000)
            fs = vfs.VfsFat(card)
            try:
                os.rmdir(self.DIR)
            except OSError:
                pass
            vfs.mount(fs, self.DIR)
            self.card = card
        except OSError:  # no card, or not FAT
            pass
        finally:
            if self.card is None and card is not None:
                card.deinit()
        return self.card is not None

    def eject(self):
        import vfs

        if self.card is None:
            return
        card, self.card = self.card, None
        try:
            vfs.umount(self.DIR)
        except OSError:
            pass
        card.deinit()

    deinit = eject  # when the engine is given up

    def file(self, path):
        path = str(path)
        if path.startswith("/sd/") and not self.ready():
            raise RuntimeError("no SD card in the module")
        return path


def setup_card(sck, mosi, miso, cs):
    """A card module on four pins."""
    pins = [engines.pin_gpio(pin) for pin in (sck, mosi, miso, cs)]
    engines.disable("SD card module", 1)
    engines._claim(tuple(zip(pins, ("SCK", "MOSI", "MISO", "CS"))), "SD card module", 1)
    engines._engines[("SD card module", 1)] = sys.modules["makerblocks_sd"] = _Module(pins)


def _card():
    try:
        import makerblocks_sd

        return makerblocks_sd
    except ImportError:
        return None


def card_ready():
    card = _card()
    return card is not None and card.ready()


def eject():
    """Before the card is taken out: what is open on it is closed."""
    for n, file in list(_open.items()):
        if file.path.startswith("/sd/"):
            close(n)
    card = _card()
    if card is not None:
        card.eject()


# ---- names ------------------------------------------------------------------------------------------------------------------

def _path(name, change=False):
    """A whole path; one on the card needs the card, and a block changes nothing the board's program lives in."""
    parts = []
    for part in str(name).split("/"):
        if part == "..":
            parts = parts[:-1]
        elif part not in ("", "."):
            parts.append(part)
    path = "/" + "/".join(parts)
    if change and (path in KEPT or path.startswith(("/lib/", "/assets/"))):
        raise ValueError("%s belongs to the board's program" % path)
    if path == "/wifi.ini":
        raise ValueError("%s has the Wi-Fi password in it" % path)
    if path == "/sd" or path.startswith("/sd/"):
        card = _card()
        if card is None:
            raise RuntimeError("no SD card: set up the card module first")
        card.file("/sd/")
    return path


def _names(folder, kind):
    path = _path(folder)
    try:
        found = sorted(entry[0] for entry in os.ilistdir(path) if entry[1] == kind)
    except OSError:
        return []
    return [name for name in found if not name.startswith(".") and (path != "/" or kind == 0x8000 or name != "sd")]


def names(folder):
    """The names of the files in a folder, in order."""
    return _names(folder, 0x8000)


def folders(folder):
    return _names(folder, 0x4000)


def count(folder):
    return len(names(folder))


def name(i, folder):
    """The name of file i of a folder, 1 is the first; "" when there are not so many."""
    found = names(folder)
    i = int(i)
    return found[i - 1] if 0 < i <= len(found) else ""


def _kind(path):
    try:
        return os.stat(path)[0] & 0xC000
    except OSError:
        return 0


def exists(path):
    return _kind(_path(path)) != 0


def size(path):
    """In bytes; 0 when there is no such file."""
    path = _path(path)
    return os.stat(path)[6] if _kind(path) == 0x8000 else 0


def make_folder(path):
    """Make a folder, and those it is in."""
    path = _path(path, True)
    at = 0
    while at >= 0:
        at = path.find("/", at + 1)
        part = path if at < 0 else path[:at]
        if part != "/sd" and _kind(part) != 0x4000:
            os.mkdir(part)


def rename(path, new):
    """A new name, or a new place; a new name without a folder stays in the same one."""
    path = _path(path, True)
    new = str(new)
    if "/" not in new:
        new = path.rsplit("/", 1)[0] + "/" + new
    new = _path(new, True)
    if _kind(new):
        raise ValueError("there is a %s already" % new)
    os.rename(path, new)


def delete(path):
    """A file, or a folder with nothing in it."""
    path = _path(path, True)
    kind = _kind(path)
    if kind == 0x4000:
        if any(True for _ in os.ilistdir(path)):
            raise ValueError("%s is not empty" % path)
        os.rmdir(path)
    elif kind:
        os.remove(path)


def free(place):
    """The room left, in KB."""
    path = _path(place)
    s = os.statvfs(path)
    return s[0] * s[3] // 1024


# ---- a whole text -----------------------------------------------------------------------------------------------------------

def text(path):
    """What is in a text file, "" when there is no such file."""
    path = _path(path)
    try:
        with open(path) as f:
            return f.read()
    except OSError:
        return ""


def write_text(path, text):
    """A file with just this text; what was in it is gone."""
    with open(_path(path, True), "w") as f:
        f.write(str(text))


def add_line(path, text=""):
    with open(_path(path, True), "a") as f:
        f.write(str(text) + "\n")


# ---- piece by piece ---------------------------------------------------------------------------------------------------------

class _File:
    def __init__(self, path, mode):
        self.path = path
        self.file = open(path, mode)
        self.size = os.stat(path)[6] if mode == "rb" else 0


def open_file(n, path, mode):
    """mode: "rb" to read, "wb" to write a new file, "ab" to add at the end."""
    n = int(n)
    close(n)
    path = _path(path, mode != "rb")
    if mode == "rb" and _kind(path) != 0x8000:
        print("file #%d: no such file: %s" % (n, path))
        return
    _open[n] = _File(path, mode)


def close(n):
    file = _open.pop(int(n), None)
    if file is not None:
        file.file.close()


def _get(n):
    file = _open.get(int(n))
    if file is None:
        raise RuntimeError("file #%d is not open" % int(n))
    return file.file


def read(n, count):
    """The next bytes, fewer at the end of the file, none after it."""
    return _get(n).read(max(0, int(count))) if int(n) in _open else b""


def read_line(n):
    """The next line of a text file."""
    return str(_get(n).readline(), "utf-8").rstrip("\r\n") if int(n) in _open else ""


def write(n, data):
    """Bytes as they are, anything else as text."""
    _get(n).write(data if isinstance(data, (bytes, bytearray, memoryview)) else str(data).encode())


def go_to(n, place):
    """0 is the start of the file."""
    _get(n).seek(max(0, int(place)))


def position(n):
    return _get(n).tell() if int(n) in _open else 0


def at_end(n):
    """Whether there is nothing left to read; also when the file is not open."""
    file = _open.get(int(n))
    return file is None or file.file.tell() >= file.size
