# SPDX-License-Identifier: MIT
# board for MicroPython: CircuitPython's board.I2C() / board.SPI() as the board's engine #1 buses, and pin names
# (board.IO6, board.D6) as GPIO numbers (MakerBlocks compatibility layer, docs/design-driver-import.md).
import busio


def I2C():
    import makerblocks_parts

    return makerblocks_parts.i2c(__import__("makerblocks").i2c(1))


def SPI():
    return busio.SPI(__import__("makerblocks").spi(1))


def __getattr__(name):
    for prefix in ("IO", "GPIO", "GP", "D"):
        if name.startswith(prefix) and name[len(prefix) :].isdigit():
            return int(name[len(prefix) :])
    raise AttributeError(name)
