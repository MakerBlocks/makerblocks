# sd_slot.py - the micro-SD slot of the T-Dongle S3 (inside the USB plug), for makerblocks_sd.py.
from machine import SDCard


def card():
    # SD mode, 4 bits: the pins go through the S3's GPIO matrix
    return SDCard(slot=1, width=4, sck=12, cmd=16, data=(14, 17, 21, 18))
