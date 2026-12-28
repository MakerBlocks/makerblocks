#!/usr/bin/env python3
"""The letters of the e-paper driver (packs/drv-epaper/epaper.py): draws a TrueType font in one bit per pixel and writes
it into the comment lines at the end of the driver, where the driver reads the letters it needs (its `_Font`).

Usage: epaper-fonts.py <Montserrat-Medium.ttf> [<epaper.py>]
The font is LVGL's (lvgl/scripts/built_in_font), under the SIL Open Font License. Needs Pillow.
"""

import base64
import pathlib
import sys

from PIL import Image, ImageDraw, ImageFont

SIZES = (16, 24)
# The driver's _index() finds a letter's place in this order.
LETTERS = [chr(c) for c in range(0x20, 0x7F)] + [chr(c) for c in range(0xA0, 0x100)] + list("€–—‘’“”„…")
WIDTH = 100  # characters of data in a line
START = "# ---- letters: written by scripts/epaper-fonts.py ----\n"


def glyph(font, letter):
    """advance, left + 8, top, width, height, then the bits row by row, padded to a multiple of 3 bytes."""
    advance = round(font.getlength(letter))
    image = Image.new("1", (64, 64), 0)
    draw = ImageDraw.Draw(image)
    draw.fontmode = "1"
    draw.text((16, 0), letter, font=font, fill=1)
    box = image.getbbox()
    if box is None:
        return bytes((advance, 8, 0, 0, 0, 0))
    left, top, right, bottom = box
    w, h = right - left, bottom - top
    bits = "".join("1" if image.getpixel((x, y)) else "0" for y in range(top, bottom) for x in range(left, right))
    bits += "0" * (-len(bits) % 8)
    data = bytes((advance, left - 16 + 8, top, w, h)) + bytes(int(bits[i : i + 8], 2) for i in range(0, len(bits), 8))
    return data + bytes(-len(data) % 3)


def section(path, size):
    font = ImageFont.truetype(path, size)
    ascent, descent = font.getmetrics()
    index, data = b"", b""
    for letter in LETTERS:
        record = glyph(font, letter)
        index += (len(data) // 3).to_bytes(2, "big") + bytes((len(record) // 3,))
        data += record
    text = base64.b64encode(index + data).decode()
    lines = ["#" + text[i : i + WIDTH] for i in range(0, len(text), WIDTH)]
    return "#font %d %d\n%s\n" % (size, ascent + descent, "\n".join(lines))


def main():
    driver = pathlib.Path(
        sys.argv[2] if len(sys.argv) > 2 else pathlib.Path(__file__).parent.parent / "packs/drv-epaper/epaper.py"
    )
    code = driver.read_text().split(START)[0]
    driver.write_text(code + START + "".join(section(sys.argv[1], size) for size in SIZES))


if __name__ == "__main__":
    main()
