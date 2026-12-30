# xiao.py - Seeed Studio's XIAO ESP32S3. It has the chip and the memory of the DevKitC-1's N8R8 module, so it runs the same image.
#
# GPIO43 and GPIO44 (D6, D7) are also UART0, the console of the boards with a serial chip; the XIAO has its console on USB. The image
# cannot see which board it is on, so a small record in the flash says it (tools/board_record.py): the editor writes it when it
# installs the firmware, and the bootloader (bootloader/makerblocks_console_pins) frees the two pins by it at once. New
# firmware sent without the cable leaves the record and the bootloader as they are.
import machine

BOARD = "xiao-esp32s3"
PINS = {1: "D0", 2: "D1", 3: "D2", 4: "D3", 5: "D4", 6: "D5", 43: "D6", 44: "D7", 7: "D8", 8: "D9", 9: "D10"}  # GPIO -> name
LED = 21  # an ordinary LED, lit while the pin is low
TX, RX = 43, 44
_MAGIC = b"MBBOARD1"
_SIZE = 44  # the magic, 32 bits of flags (bit 0: the console's pins are the user's), the board's id in 32 bytes


def _partition():
    from esp32 import Partition

    return Partition.find(Partition.TYPE_DATA, label="phy_init")[0]


def recorded():
    """The board the record names, or None without one."""
    buf = bytearray(_SIZE)
    try:
        _partition().readblocks(0, buf, 0)
    except (IndexError, OSError):
        return None
    return bytes(buf[12:]).rstrip(b"\0").decode() if buf[:8] == _MAGIC else None


def console_off():
    """Take pins 43 and 44 from the console until the next reset."""
    # Without this UART0 would go on reading pin 44, where a byte 3 is Ctrl-C and stops the program.
    machine.mem32[0x6000000C] = 0  # UART_INT_ENA_REG(0): it takes nothing in
    machine.mem32[0x60004184] = 0x80 | 0x38  # GPIO_FUNC12_IN_SEL_CFG_REG: U0RXD is a constant 1, not pin 44
    for pin in (TX, RX):
        machine.Pin(pin, machine.Pin.IN)  # off UART0's output, which holds the pin high


def remember():
    """In a program for the XIAO: write the record if the firmware was installed without it, or for another board. Not while
    something holds pin 44 high: that is how a serial chip looks, on a board that was taken for a XIAO by mistake, and its
    console would be gone at every start. True when the record names the XIAO."""
    if recorded() == BOARD:
        return True
    pin = machine.Pin(RX, machine.Pin.IN, machine.Pin.PULL_DOWN)
    high = pin.value()
    machine.Pin(RX, machine.Pin.IN, None)
    if high:
        return False
    block = bytearray(4096)
    block[:9] = _MAGIC + b"\1"
    block[12:12 + len(BOARD)] = BOARD.encode()
    try:
        _partition().writeblocks(0, block)
    except (IndexError, OSError):
        return False
    return True


def boot():
    """In _boot.py: for a board whose bootloader is older than the record. Otherwise the pins are free already."""
    if recorded() == BOARD:
        console_off()
