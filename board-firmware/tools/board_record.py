#!/usr/bin/env python3
"""The record that tells one firmware image which board it is on (boards/ESP32S3DEVKIT/modules/xiao.py).

44 bytes: the magic, 32 bits of flags (little endian; bit 0: the console's pins are ordinary pins of the board's header, so the
bootloader takes them off UART0) and the board's id in the editor, padded with zeros to 32 bytes. `make stage-<BOARD>` makes one
for every board that shares the image, and the editor writes it like the other images, at 0xF000.

    board_record.py <board id> [--console-pins-free] <file>
"""
import argparse
import struct
import sys

MAGIC = b"MBBOARD1"
CONSOLE_PINS_FREE = 1


def record(board_id: str, console_pins_free: bool) -> bytes:
    name = board_id.encode("ascii")
    if not 0 < len(name) < 32:
        raise ValueError(f"the board id {board_id!r} does not fit the record")
    return struct.pack("<8sI32s", MAGIC, CONSOLE_PINS_FREE if console_pins_free else 0, name)


def main() -> int:
    ap = argparse.ArgumentParser(description=__doc__.split("\n")[0])
    ap.add_argument("board_id")
    ap.add_argument("file")
    ap.add_argument("--console-pins-free", action="store_true")
    a = ap.parse_args()
    with open(a.file, "wb") as f:
        f.write(record(a.board_id, a.console_pins_free))
    return 0


if __name__ == "__main__":
    sys.exit(main())
