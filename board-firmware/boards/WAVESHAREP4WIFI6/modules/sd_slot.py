# sd_slot.py - the microSD slot of the ESP32-P4-WIFI6-DEV-KIT, for makerblocks_sd.py.
from machine import SDCard
import makerblocks_c6  # on the same SD/MMC controller: keeps its messages about the slot quiet


def card():
    # The firmware knows its pins and power. One data line of the four: with all of them some contents could not be written at more
    # than 2 MHz on the board tried, and MicroPython is not faster with four.
    return SDCard(width=1)
