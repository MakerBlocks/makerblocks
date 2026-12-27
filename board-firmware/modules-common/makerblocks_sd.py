# makerblocks_sd.py - the micro-SD card: its files are under /sd while it is in use. For the boards with a card slot;
# each one's sd_slot.py says how its slot is wired. The card has to be FAT (FAT32): exFAT, as cards over 32 GB come, is
# not read. A file name alone ("log.txt") is on the card.
import os
import vfs

import sd_slot

DIR = "/sd"
_card = None


def _answers(card):
    # readblocks: 0 when it worked, a negative number when not, False when no card starts up
    r = card.readblocks(0, bytearray(512))
    return r is not False and r == 0


def ready():
    """True when a card is in the slot and its files can be used. It looks each time, so a card may be put in, or
    changed for another one, while the program runs."""
    global _card
    if _card is not None:
        if _answers(_card):
            return True
        eject()
    card = None
    try:
        card = sd_slot.card()
        fs = vfs.VfsFat(card)
        try:
            os.rmdir(DIR)  # a mount point needs no directory; one left behind would show "sd" twice
        except OSError:
            pass
        vfs.mount(fs, DIR)
        _card = card
    except OSError:  # an empty slot, or a card that is not FAT
        pass
    finally:
        if _card is None and card is not None:
            card.deinit()  # or the slot stays taken
    return _card is not None


def eject():
    """Before the card is taken out."""
    global _card
    if _card is None:
        return
    card, _card = _card, None
    try:
        vfs.umount(DIR)
    except OSError:
        pass
    card.deinit()


def file(path):
    """A path as the sound and picture functions take it: "/sd/..." needs the card, any other one is as it is."""
    path = str(path)
    if path.startswith(DIR + "/") and not ready():
        raise RuntimeError("no SD card in the slot")
    return path


def _on_card(name):
    name = str(name)
    return file(name if name.startswith(DIR + "/") else DIR + "/" + name.lstrip("/"))


def add_line(name, text=""):
    """Write a line at the end of a file; the file is made when it is not there. It is on the card when this returns."""
    with open(_on_card(name), "a") as f:
        f.write(str(text) + "\n")


def text(name):
    """What is in a text file, "" when there is no such file."""
    path = _on_card(name)
    try:
        with open(path) as f:
            return f.read()
    except OSError:
        return ""


def exists(name):
    try:
        os.stat(_on_card(name))
        return True
    except OSError:
        return False


def delete(name):
    """Delete a file; nothing happens when there is no such file."""
    path = _on_card(name)
    try:
        os.remove(path)
    except OSError:
        pass


def names():
    """The names of the files on the card (not those in folders), in order."""
    file(DIR + "/")
    return sorted(e[0] for e in os.ilistdir(DIR) if e[1] == 0x8000)
