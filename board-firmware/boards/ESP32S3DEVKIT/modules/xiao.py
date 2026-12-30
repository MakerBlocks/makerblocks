# xiao.py - Seeed Studio's XIAO ESP32S3. It has the chip and the memory of the DevKitC-1's N8R8 module, so it runs the same image,
# which cannot see the difference: a program for it says so (makerblocks.use_board()), and the board remembers it, so that
# _boot.py frees the two pins below at the next starts, before the program.
#
# GPIO43 and GPIO44 (D6, D7) are also UART0, the console of the boards with a serial chip; the XIAO has its console on USB.
import machine

import makerblocks_settings

BOARD = "xiao-esp32s3"
PINS = {1: "D0", 2: "D1", 3: "D2", 4: "D3", 5: "D4", 6: "D5", 43: "D6", 44: "D7", 7: "D8", 8: "D9", 9: "D10"}  # GPIO -> name
LED = 21  # an ordinary LED, lit while the pin is low
TX, RX = 43, 44
_KEY = "board"


def console_off():
    """Take pins 43 and 44 from the console until the next reset."""
    # Without this UART0 would go on reading pin 44, where a byte 3 is Ctrl-C and stops the program.
    machine.mem32[0x6000000C] = 0  # UART_INT_ENA_REG(0): it takes nothing in
    machine.mem32[0x60004184] = 0x80 | 0x38  # GPIO_FUNC12_IN_SEL_CFG_REG: U0RXD is a constant 1, not pin 44
    for pin in (TX, RX):
        machine.Pin(pin, machine.Pin.IN)  # off UART0's output, which holds the pin high


def remember():
    if makerblocks_settings.get(_KEY) != BOARD:
        makerblocks_settings.set(_KEY, BOARD)


def boot():
    """In _boot.py: free the pins of a board that has run a program for the XIAO. Not when something holds pin 44 high: that is
    how a serial chip looks, on a board that was taken for a XIAO by mistake and would lose its console at every start. A
    XIAO with a serial device on D7 looks the same; there the program frees the pins."""
    if makerblocks_settings.get(_KEY) == BOARD and not machine.Pin(RX, machine.Pin.IN, machine.Pin.PULL_DOWN).value():
        console_off()
