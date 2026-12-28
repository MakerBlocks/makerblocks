# sd_slot.py - the micro-SD slot of the 1.28 BOX, for makerblocks_sd.py.
from machine import SDCard


def card():
    # SD mode, 1 bit: the pins go through the S3's GPIO matrix (cmd= / data=, MicroPython 1.25 and later)
    return SDCard(slot=1, width=1, sck=17, cmd=18, data=(21,))
