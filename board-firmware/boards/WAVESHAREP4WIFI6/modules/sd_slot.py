# sd_slot.py - the microSD slot of the ESP32-P4-WIFI6-DEV-KIT, for makerblocks_sd.py.
from machine import SDCard
import makerblocks_c6  # on the same SD/MMC controller: keeps its messages about the slot quiet


def card():
    return SDCard()  # 4 bits wide; the firmware knows its pins and power
