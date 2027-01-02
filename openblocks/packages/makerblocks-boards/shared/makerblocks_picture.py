# The picture of a screen that is wired to a board: lines, shapes and letters on a frame buffer in memory. The drivers of such
# screens (drv-epaper, drv-st7789) are built on it: each adds how its colours are kept and how the picture goes to the screen.
#
# A Picture has
#   fb, width, height      the frame buffer and its size, made by the driver
#   _inks(color)           the driver's: pairs of a frame buffer and the value that is the colour there; None for the
#                          colour it writes with when a program names none
#   _changed(x1, y1, x2, y2)   called with what was drawn on; nothing unless the driver, or LivePicture, has one
#
# LivePicture is for a screen that is quick enough to follow: what changed goes there by itself, with the driver's
# _put(x1, y1, x2, y2), 20 ms later or with show(). So clearing and drawing again does not flicker. It may go out in the middle
# of another block, so such a screen needs a bus of its own.
#
# The letters are data in the comments at the end, of which only what is used is read: this file goes to the board as it is,
# not compiled.
#
# The letters are Montserrat Medium, Copyright 2011 The Montserrat Project Authors (github.com/JulietaUla/Montserrat),
# SIL Open Font License 1.1 (openfontlicense.org), drawn in one bit per pixel.
import binascii

import machine

SEND_AFTER_MS = 20


class _Font:
    """The letters of one size, read from this file when they are first used."""

    WIDTH = 100
    EXTRA = "\u20ac\u2013\u2014\u2018\u2019\u201c\u201d\u201e\u2026"
    COUNT = 95 + 96 + len(EXTRA)

    def __init__(self, size):
        self.known = {}
        want = b"#font %d " % size
        with open(__file__, "rb") as f:
            while True:
                line = f.readline()
                if not line:
                    raise ValueError("makerblocks_picture.py is not complete: upload the program again")
                if line.startswith(want):
                    self.height = int(line.split()[2])
                    self.at = f.tell()
                    return

    def _read(self, f, start, count):
        """count bytes from byte start of the font's data; both are multiples of 3 (4 characters)."""
        start = start // 3 * 4
        end = start + count // 3 * 4
        first = start // self.WIDTH
        # Each line is a "#", WIDTH characters and a newline.
        f.seek(self.at + first * (self.WIDTH + 2))
        text = f.read((end - 1) // self.WIDTH * (self.WIDTH + 2) + self.WIDTH + 1 - first * (self.WIDTH + 2))
        text = text.replace(b"\n", b"").replace(b"#", b"")
        return binascii.a2b_base64(text[start - first * self.WIDTH : end - first * self.WIDTH])

    def _index(self, char):
        code = ord(char)
        if 0x20 <= code < 0x7F:
            return code - 0x20
        if 0xA0 <= code < 0x100:
            return code - 0xA0 + 95
        at = self.EXTRA.find(char)
        return at + 191 if at >= 0 else -1

    def glyph(self, char):
        """advance, left + 8, top, width, height and the bits; a box for a letter the font does not have."""
        found = self.known.get(char)
        if found is None:
            i = self._index(char)
            if i < 0:
                size = self.height * 3 // 5
                return bytes((size, 9, self.height // 5, size - 2, size)) + b"\xff" * (size * size // 8)
            with open(__file__, "rb") as f:
                at = self._read(f, i * 3, 3)
                found = self._read(f, (self.COUNT + (at[0] << 8 | at[1])) * 3, at[2] * 3)
            if len(self.known) > 60:
                self.known.clear()
            self.known[char] = found
        return found


class Picture:
    """What can be drawn on every screen."""

    PAPER = 0  # the colour of clear() when a program names none
    _fonts = {}  # the letters read so far, for all screens

    def _changed(self, x1, y1, x2, y2):
        pass

    def clear(self, color=None):
        for fb, ink in self._inks(self.PAPER if color is None else color):
            fb.fill(ink)
        self._changed(0, 0, self.width - 1, self.height - 1)

    def pixel(self, x, y, color=None):
        x, y = int(x), int(y)
        for fb, ink in self._inks(color):
            fb.pixel(x, y, ink)
        self._changed(x, y, x, y)

    def line(self, x1, y1, x2, y2, color=None, thick=1):
        x1, y1, x2, y2, thick = int(x1), int(y1), int(x2), int(y2), max(1, int(thick))
        across = abs(x2 - x1) >= abs(y2 - y1)
        for fb, ink in self._inks(color):
            for i in range(-(thick // 2), thick - thick // 2):
                if across:
                    fb.line(x1, y1 + i, x2, y2 + i, ink)
                else:
                    fb.line(x1 + i, y1, x2 + i, y2, ink)
        self._changed(min(x1, x2) - thick, min(y1, y2) - thick, max(x1, x2) + thick, max(y1, y2) + thick)

    def rect(self, x, y, w, h, color=None, filled=True):
        x, y, w, h = int(x), int(y), int(w), int(h)
        if w > 0 and h > 0:
            for fb, ink in self._inks(color):
                fb.rect(x, y, w, h, ink, bool(filled))
            self._changed(x, y, x + w - 1, y + h - 1)

    def circle(self, x, y, r, color=None, filled=True):
        x, y, r = int(x), int(y), int(r)
        if r >= 0:
            for fb, ink in self._inks(color):
                fb.ellipse(x, y, r, r, ink, bool(filled))
            self._changed(x - r, y - r, x + r, y + r)

    def _font(self, size):
        """The letters for a size and how many times larger to draw them: 16, 24, 32, 48, 64, 72 and so on."""
        size = max(16, int(size))
        base = 24 if size % 24 == 0 or 24 <= size < 32 else 16
        if base not in self._fonts:
            self._fonts[base] = _Font(base)
        return self._fonts[base], size // base

    def text_width(self, text, size=16):
        font, times = self._font(size)
        return max(sum(font.glyph(c)[0] for c in line) for line in str(text).split("\n")) * times

    def text(self, text, x, y, size=16, color=None):
        """Writes a text, its top left corner at x, y; a new line in it starts a new line."""
        font, times = self._font(size)
        inks = self._inks(color)
        x, top_row = int(x), int(y)
        y, right = top_row, x
        for line in str(text).split("\n"):
            at = x
            for char in line:
                advance, left, top, w, h, *_ = glyph = font.glyph(char)
                bit = 40
                for row in range(h):
                    run = 0
                    for col in range(w + 1):
                        if col < w and glyph[bit >> 3] & (0x80 >> (bit & 7)):
                            run += 1
                        elif run:
                            for fb, ink in inks:
                                fb.fill_rect(
                                    at + (left - 8 + col - run) * times, y + (top + row) * times, run * times, times, ink
                                )
                            run = 0
                        if col < w:
                            bit += 1
                at += advance * times
            right = max(right, at)
            y += font.height * times
        # a letter may reach a little over its own width
        self._changed(x - 8 * times, top_row, right + 8 * times, y)


class LivePicture(Picture):
    """One that is seen without a block that shows it."""

    _new = None  # the columns and rows around what the screen does not show yet
    _timer = None
    _follows = False  # not while the driver sets its screen up

    def _begin(self):
        """The screen is ready: from now on it follows."""
        self._follows = True

    def _changed(self, x1, y1, x2, y2):
        x1, y1 = max(0, x1), max(0, y1)
        x2, y2 = min(self.width - 1, x2), min(self.height - 1, y2)
        if x1 > x2 or y1 > y2:
            return
        new = self._new  # once: the timer may send it at any moment
        if new:
            x1, y1, x2, y2 = min(new[0], x1), min(new[1], y1), max(new[2], x2), max(new[3], y2)
        self._new = (x1, y1, x2, y2)
        if self._follows and self._timer is None:
            self._timer = machine.Timer(-1)
            self._timer.init(mode=machine.Timer.ONE_SHOT, period=SEND_AFTER_MS, callback=self._due)

    def _due(self, timer):
        self._timer = None
        timer.deinit()
        self.show()

    def show(self):
        """Sends what changed now."""
        if self._new:
            new, self._new = self._new, None
            self._put(*new)


# ---- letters: written by scripts/picture-fonts.py ----
#font 16 21
#AAACAAIDAAUDAAgIABAHABcIAB8HACYCACgEACwEADAEADQEADgDADsCAD0CAD8GAEUHAEwEAFAHAFcGAF0HAGQHAGsGAHEHAHgH
#AH8HAIYDAIkDAIwEAJAEAJQEAJgGAJ4MAKoIALIHALkHAMAHAMcGAM0GANMHANoHAOEDAOQGAOoHAPEGAPcIAP8HAQYIAQ4HARUJ
#AR4HASUGASsHATIHATkIAUELAUwIAVQHAVsHAWIEAWYHAW0FAXIEAXYCAXgCAXoFAX8HAYYFAYsGAZEFAZYFAZsHAaIHAakDAawF
#AbEHAbgDAbsIAcMGAckFAc4HAdUGAdsEAd8FAeQFAekFAe4GAfQHAfsGAgEHAggFAg0FAhIDAhUFAhoDAh0CAh8DAiIGAigHAi8H
#AjYIAj4DAkEGAkcCAkkIAlEDAlQEAlgDAlsCAl0IAmUCAmcDAmoFAm8EAnMEAncCAnkGAn8HAoYCAogDAosEAo8DApIEApYKAqAK
#AqoKArQGAroKAsQKAs4KAtgKAuIJAusKAvUKAv8JAwgHAw8HAxYHAx0HAyQFAykFAy4FAzMFAzgJA0EIA0kKA1MKA10KA2cKA3EJ
#A3oEA34JA4cIA48IA5cIA58HA6YIA64HA7UHA7wGA8IGA8gGA84GA9QGA9oGA+AHA+cGA+0GA/MGA/kGA/8GBAUEBAkEBA0FBBIE
#BBYHBB0HBCQGBCoGBDAGBDYGBDwGBEIEBEYGBEwGBFIGBFgGBF4GBGQIBGwIBHQIBHwIBIQCBIYDBIkCBIsCBI0DBJADBJMDBJYD
#BAgAAAAABAkEAgz//Q8ABgkEBAWZmZAACwgECwwIgRBiP/EQIgRAiP/CIMQRgAAACgkCCBAICD5vyMjIeB4LCYnvfggIDQkEDAxw
#TQiJiJCKCWB04JMJEREhtg4ACwkECgw8GYYhmCwOB4syh6DOffIAAwkEAQX4BQoEAw9rSSSSTJgABQkEAw+ZJtttpaAABggEBgYT
#V57UQAAACQkHBwcQIEfxAgQABAkNAgX+gAAABgkKBAHwBAkNAgLwBgcCBhAEMIIYQQwghhBDCCAACwkECQw8O7DYOBwOBwPB4Z3H
#gAAABggEBAzxEREREREACQgECQw+c5DAIDAYGBgYGBgP8AAACQgECAx/AwYMCB4HAQGB534ACwkECgwGAwCAYDAYhiMI/8CAIAgA
#CQgECQw/EBgMBgPwHAMBoLnHwAAACgkECAwfckDAwL7jwcHBdz4ACggECQz/4PBYYDAwGAgMBAYDAAAACgkECQw+M7DYLDHzjYKB
#4LnHwAAACggECQw+O5BYNBsc/gMBgZnPgAAABAkHAgjwDwAABAkHAgrwP6AACQkGBwcCOcYHAcCACQkHBwX+AAAP4AAACQkGBwfA
#4HgR3iAACQgECAw+50MDAwYMCAAAGAgAEQkEDw8PwDjhgGI9bM5TDOYIyBGYIzDPM9I8xgADjAPwAAAADAcEDAwGAOAPALAZgRgw
#gwx/xgZAbAMADAoECQz+QaBwODfyDwGAwOD/4AAADAkECgwfDnYLAMAgCAMAwBgjnHwADQoECgz+IegaA4BgGAYBgOBoe/gACwoE
#CAz/gICAgP6AgICAgP8ACgoECAz/gICAgID+gICAgIAADAkECgwfDnYHAMAgCA8DwNgznHwADQoECQyAwGAwGA/+AwGAwGAwEAAA
#BQoEAQz/8AAACAcEBwx+DBgwYMGDBwszwAAADAoECQyBwaGRiYWD4djGQaDQMAAACgoEBwyBAgQIECBAgQIH8AAADwoEDAyAPAfA
#fg+guxuZOLOOOGOEOAMADQoECQyA4Hg2GwzGMw2GweBwEAAADQkEDAwfA5xgbAbAOAOAPAPAZgY5wfAADAoECQz+Q6BQOBwODfyA
#QCAQAAAADQkEDA4fA5xgbAbAOAOAPAPAZgY5wfADEB8ADAoECQz+Q6BQOBwODfyGQSDQMAAACgkECAw+Z8DAwHgeAwGB53wACQgE
#CQz/hAIBAIBAIBAIBAIBAAAADQoECQyBwOBwOBwOBwOB4NnHwAAACwcECwzAKA2BMGMMYQRgyBsB4DgDAAAAEgkEEQyBgeDAsHDI
#eEYkIxMwmZBISDQsHh4GBgMDAAAACwgECwzgzBDGDYGgHAOA0BMGMYNgcAAACgcECgzAUDYYxDMGgOAwDAMAwDAACwkECQz/gMDA
#wMBgYGBgMDAf8AAABQoEAw/ySSSSSTgABgcCBxDAgYECBgQIGBAgYECBgQAABQgEBA/zMzMzMzMz8AAACQkHBwcYcKEkSPCACAgP
#CAH/CgoEBALDCgkHBwl9nBgX+GDnegAACwkECQzAYDAbzzcPA4HA8PzbwAAACQkHCAk8Z8KAgIDCZzwACwkECAwBAQE9Z8OBgYHD
#Zz0ACgkHCAk8ZsOB/4DAZzwABggEBgwc0j8ggggggggACwkHCQw9s/DwOBwPDs89gLnPwAAACwkECQzAYDAbz3YLBYPB4PB4MAAA
#BAkEAgzz//8ABQYEBA8zAREREREb4AAACgkECQzAYDAYbGZjYfDsYzDYMAAABAkEAgz///8AEQkHDwneee+bDhYIPBB4IPBB4IPB
#BgAACwkHCQnee7BYLB4PB4PBgAAACgkHCAk8ZsOBgYHDZjwACwkHCQzeebh4HA4Hh+beYDAYAAAACwkHCAw9Z8OBgYHDZz0BAQEA
#BwkHBQnfsYxjGMAACAgHCAk+ZkBgPAYD5nwABwgFBgsgj8gggggg0cAACwkHCAnBwcHBwcFDZz0ACQcHCQnBoJjMYiGwUDgYAAAA
#DggHDgnDBQw0OJmiJJiTQ8UGHBhgCQgHCQnDMQ2DgIDg2MTBgAAACQcHCQzBoJjMQiGwUDgIDCweAAAACAkHBwn+CDDDDBBg/gAA
#BgkEBA82ZmZsZmZmMAAABQoEAQ///gAABggEBQ/jCEIQxzEIQjOACQkIBwJzPAAABAgAAAAABAkHAgzwf/8ACQkFCA0ICDxvyoiI
#iMpvPAgICggECgwHxzEAwDAMD/DAMAwDA/8ACwgFCwtAX/zmEEYEwJgRBjGP+wGACwcECwzAbAiDGEEYNgOD/gQP+BACAAAABQoE
#AQ/8fgAACAgECA0/dkBgPE5CQj4GAkb8CgoDBQHYDQkDCwwfBjEBRxmzYGgNgZEr6YYPgAAABgkEBAb5H58ACAkJBwYmk2bEhMAA
#CQkJBwT+BAgQAAgAAAAADQkDCwwfBjEBTxkTImRM+ZIqKYYPgAAACgoDBQH4BwkEBQV04x8ACQkGBwoQIEfxAgQAAfwABwgDBgd7
#MEIRh8AABwgDBgd8IQYHN4AACgwEBAJ8CwkHCAvBwcHBwcHj/cDAwAAACggECQ4/vP5/N5vMJhMJhMJhMJhMBAkKAgLwCgsRAwNH
#gAAABwkDBQfhCEIT4AAABwkEBQZ24xj4CAkJBgaRJtlKQAAAEQkEDwzgMEBAgQEEAggEIT7EARgEJBj8IBCAIAAAEQkEDwzgMEBA
#gQEEAggEJ77ZAQIECBggIICD8AAAEQgEEAx8GAgQECAYQARARIT9iAEYAhIGPwQCCAIACQkHCAsYGAAIEDBgwMDDfgAADAcBDA8Y
#AGAAAGAOAPALAZgRgwgwx/xgZAbAMAAADAcBDA8DgGAAAGAOAPALAZgRgwgwx/xgZAbAMAAADAcBDA8GAZgAAGAOAPALAZgRgwgw
#x/xgZAbAMAAADAcADA8MgTAAAGAOAPALAZgRgwgwx/xgZAbAMAAADAcBDA4JAAAGAOAPALAZgRgwgwx/xgZAbAMADAcADA8JAHAA
#AGAOAPALAZgRgwgwx/xgZAbAMAAAEQcEEAwD/wKABoAEgAyACP4YgDCAP4BggGCAwP8ADAkEChAfDnYLAMAgCAMAwBgjnHwAAQAg
#OAAACwoBCA9gGAD/gICAgP6AgICAgP8ACwoBCA8OOAD/gICAgP6AgICAgP8ACwoBCA84bAL/gICAgP6AgICAgP8ACwoBCA5sAP+A
#gICA/oCAgICA/wAABQcBBA/DAiIiIiIiIAAABQkBBA88BEREREREQAAABQcBBQ92wEIQhCEIQhCABQgBBQ7YCEIQhCEIQhAADQgE
#DQw/gQ8IDEBiAX8MgGQCIDEBiHh/AAAADQoACQ86FwAQHA8Gw2GYxmGw2DwOAgAADQkBDA8YAGAAAfA5xgbAbAOAOAPAPAZgY5wf
#AAAADQkBDA8DgGAAAfA5xgbAbAOAOAPAPAZgY5wfAAAADQkBDA8OAZgAAfA5xgbAbAOAOAPAPAZgY5wfAAAADQkADA8NATAAAfA5
#xgbAbAOAOAPAPAZgY5wfAAAADQkBDA4bAAAfA5xgbAbAOAOAPAPAZgY5wfAACQoHBgaLNwxaMAAADQkDDA4AIfQ5xg7BbCOGOEPI
#PYZwY5x/DAAADQoBCQ9wDgAQOBwOBwOBwOBwPBs4+AAADQoBCQ8GDAAQOBwOBwOBwOBwPBs4+AAADQoBCQ8cGxAQOBwOBwOBwOBw
#PBs4+AAADQoBCQ42ACBwOBwOBwOBwOB4NnHwCgcBCg8DAwADAUDYYxDMGgOAwDAMAwDADAoECQyAQD+Q6BQOBwODfyAQAAAACwkE
#CQw+O5BYLDZzD4PA4PT7wAAACgkEBwxgMAPs4MC/wwc70AAACgkEBwwOcAPs4MC/wwc70AAACgkEBww42Avs4MC/wwc70AAACgkD
#Bwx0uAPs4MC/wwc70AAACgkDBwxsAAPs4MC/wwc70AAACgkBBw44UKHAD7ODAv8MHO9AEAkHDgl88z5gcMCBf/8ICHAzZ3jwCQkH
#CA08Z8KAgIDCZzwAEAg4CgkECAxgGAA8ZsOB/4DAZzwACgkECAwOGAA8ZsOB/4DAZzwACgkECAwYZgA8ZsOB/4DAZzwACgkDCAwk
#AAA8ZsOB/4DAZzwABAcEBAzjAzMzMzMABAkEBAw8DMzMzMwABAcEBQxmwMYxjGMYwAAABAgEBAzQBmZmZmYACgkECQz5J4fMIBPv
#nwaBQbmHgAAACwkDCQw6FwAbz3YLBYPB4PB4MAAACgkECAxwGAA8ZsOBgYHDZjwACgkECAwGGAA8ZsOBgYHDZjwACgkECAwYZgA8
#ZsOBgYHDZjwACgkDCAwyTAA8ZsOBgYHDZjwACgkDCAwkAAA8ZsOBgYHDZjwACQkFBwgYAAfwAAYICgkGCAsBPmbHiYmR42Z8gAAA
#CwkECAxwHADBwcHBwcFDZz0ACwkECAwGGADBwcHBwcFDZz0ACwkECAwcNgDBwcHBwcFDZz0ACwkDCAw2AADBwcHBwcFDZz0ACQcE
#CQ8GDAAYNBMZiEQ2CgcBAYWDwAAACwkECQ/AYDAbzzcPA4HA8PzbzAYDAAAACQcDCQ82AAAYNBMZiEQ2CgcBAYWDwAAADQgEDAwH
#4OcYEwD/gwAwD/gwAYEOcH4ACAgKCAH/EAgKEAH//wAABAkEAgRvBAkEAgT6BwkEBQRMt7AABwkEBQTe5SAABwkNBQXe9ykACwkN
#CQLd5MAA
#font 24 31
#AAACAAIEAAYEAAoNABcPACYPADUNAEIDAEUHAEwHAFMGAFkHAGADAGMDAGYDAGkMAHUMAIEGAIcLAJILAJ0NAKoLALULAMALAMsL
#ANYLAOEEAOUEAOkHAPAFAPUHAPwLAQcXAR4PAS0MATkNAUYNAVMLAV4KAWgNAXUMAYEEAYUJAY4MAZoKAaQOAbIMAb4PAc0LAdgS
#AeoLAfULAgAMAgwNAhkOAicUAjsNAkgNAlUMAmEHAmgMAnQHAnsGAoEDAoQDAocIAo8MApsJAqQMArAJArkJAsIMAs4LAtkEAt0J
#AuYMAvIEAvYOAwQJAw0JAxYMAyIMAy4GAzQIAzwIA0QJA00JA1YOA2QJA20NA3oIA4IJA4sEA48JA5gEA5wCA54EA6IMA64MA7oM
#A8YOA9QEA9gKA+IDA+UOA/MEA/cGA/0FBAICBAQOBBIDBBUFBBoIBCIFBCcFBCwDBC8LBDoOBEgDBEsDBE4FBFMEBFcGBF0SBG8S
#BIESBJMLBJ4SBLASBMISBNQTBOcSBPkTBQwTBR8QBS8NBTwNBUkNBVYNBWMIBWsHBXIKBXwIBYQQBZQPBaMSBbUSBccSBdkTBewS
#Bf4FBgMSBhUPBiQPBjMPBkIPBlEQBmELBmwMBngKBoIKBowKBpYKBqAKBqoLBrUOBsMLBs4MBtoMBuYMBvILBv0HBwQHBwsHBxIH
#BxkMByULBzAMBzwMB0gMB1QMB2ALB2sIB3MLB34LB4kLB5QLB58LB6oQB7oPB8kPB9gOB+YDB+kEB+0DB/ADB/MEB/cEB/sEB/8E
#BggAAAAABgoHAxH/bbbbYDfACQoHBgfPOOOOOMAAEQkHDxEMEBggMMBhj////8IMBBgYIDBAYYf/7//DDAQYCDAwQAAADwkEDRcC
#ABAAgD+D/zkZiBxA4gOQH4A/gD8BPAjgQ0I/E5/8P4AgAQAIAAAAFAkHEhE8AxmBjCDDDCCDGDDMDCIBmYB8z4BncBmMDEEGEEGE
#EMEMYGI4DwAAEAkHDxEPgD+A44GDAwYHGAdgB4AfAGcZhzcHbAecBxwfP/cfhAAABQoHAgf6qAAACAoGBRcZzGYxjOc5znOMYxjj
#HGAACAkGBRfHGOMYxznGMYznMYzmMwAACggGCQkMBjtv4cH7thgMAAAADgoKCgsMAwDAMAw///wwDAMAwAAABQkVAwd/trAACQkP
#BwL//AAABQkVAwN9gAAACAcDChcAwDAYBgGAwDAMBgGAYDAMAwGAYBgMAwDAYBgOAAAAEAkHDhEPwH+DhxwOYBuAfgH4B+AfgH4B
#+AdgGcDjhwf4D8AACQgHBhH/8MMMMMMMMMMMMMMMDggHDREfg/88PIDgAwAYAcAOAOAOAOAOAOAOAOAP/3/4DggHDRF/8/+AGAGA
#HAHAHAD4B+ADgAwAcAOgG8HP/B+AEAkHDxEA4AOABgAYAHABwAMADDg4cODjgcf////gDgAcADgAcAAADggHDRE/8f+OAGADABgA
#wAf4P+ADgA4AcAOgHcHf/B/ADwkHDREH4P+PBOAGADADgBz4//fD/A/ANgG4HOHD/g/ADgkHDBH////AfAfAYA4AwBwBgDgDAHAH
#AGAOAMAcAAAADwkHDREPwf+cHMB2A7Adwcf8P/OD+A+APgHwDcHn/h/ADwkHDREfg/48OYDsA2AbAf4ff/j5wAwAYAcAMQeP+H8A
#BQkLAw19gAAB9gAABQkLAxF9gAAB/trADgoKCgsAQHB8+PgwDwD4D4BwBAAADgoLCgj///AAAAAAD///DgoKCguAOA+AfAfAMDx8
#fDgIAAAADggHDBEfh/7w9AcAMAMAcA4BwDgDAHAAAAADAHADAAAAGQkHFxYA/gAP/4A8B4DgA4OAA44fMxh/4zHDxsMBhYwDDxgG
#HjAMPGAYWGAwmODzMP98cPxwcAAAcAAAeAgAf/gAH8AAEgcHEhEBwAB4AD4ADcADMAHMAGOAOGAMHAcDAYDg//g//wwBxwAxgA7g
#AcAAEgsHDhH/w//MB7AOwBsA7Ac/+P/zAOwB8AfAHwB8A7/+/+AAEQkHDxED8B/4eDnAJwAMADgAcADgAcADgAMABwAHAIeDh/4D
#8AAAFAsHEBH/wP/wwHjAHMAOwAbABsAHwAfAB8AGwAbADsAcwHj/8P/AEAsHDBH/7/7ADADADADAD/z/zADADADADADAD///8AAA
#DwsHCxH///8AYAwBgDAGAP/f+wBgDAGAMAYAwAAAEwkHEBED8A/8Hg84AnAAYADgAOAA4AbgBuAGYAZwBjgGHg4P/gP4EwsHDhHA
#DwA8APADwA8APAD/////ADwA8APADwA8APADwAwABwsHAhH/////wAAADAcHChF/3/AMAwDAMAwDAMAwDAMB0H45/j4AEQsHDhHA
#HwDMBjA4wcMODHAzgN4D/A84OHDA4wOMBzAOwBwADgsHCxHAGAMAYAwBgDAGAMAYAwBgDAGAMAf//+AAFwsHERHAAeAA+AD+AP8A
#f8B/YDe4M8w54xjx3HhsPDweDg8CB4ADwAGAEwsHDhHAD4A+APwD+A9wPODzg8cPDjwc8DvA7wH8A/AHwAwAFAkHEhED8AP/AeDw
#4BxwA5gAfgAfgAPgAPgAPgAdgAZwA44BweDwP/AD8AAAEQsHDRH/h/8wPYB8A+APAHgHwD4Dv/n/DABgAwAYAMAAFAkHExQD8AH/
#gHg8HAOHADjAAzgAdwAG4ADcABuABzAA5wA4cA4Pg8B/8AfwAA8IAP+AB8AAEQsHDRH/h/8wPYB8A+APAHgHwD4Dv/n/DAxgcwHY
#BsA4DwkHDREPwf+cHMAOAHABwA/AH8AfgB4AcAGgH8HP/B/ADggHDhH////wMADAAwAMADAAwAMADAAwAMADAAwAMADAAwAAEwoH
#DxHgD8AfgD8AfgD8AfgD8AfgD8AfgDsAZgDOA44OD/gP4AAAEQcHERHgA7ABnADOAOOAYcBwYDA4OAwYBwwBjgDmAHcAGwAPgAOA
#AcAAGwkHGRHAHAHwDgHYB4DMB8BnA2BxgbgwwcwYcMYcGGOMDGDGBzBnAZg7ANgNgHwHwB4DwA4A4AcAcAAAEAgHEBFwDjgMOBwc
#OA4wBmAH4APAA8ADwAfgDnAMOBwYOBxwDuAHEAcHEBHgB2AOcAw4HBgYHDAMcA5gB+ADwAOAAYABgAGAAYABgAGAEAkHDhH////w
#A4AcAGADgBwA4AcAHADgBwA4AMAHAD////wACAsGBRf/8YxjGMYxjGMYxjGMf+AACAcDChfAGAYBgDAMAwBgGAYAwDAMAYBgHAMA
#wDgGAYBwDAAACAgGBRf/xjGMYxjGMYxjGMYx/+AADgoLCgoMB4HgSDMMxhmGwPAwDAgWDAL///8ADgsGBgPgwcAADgkLCw0fj/mD
#gDAGf9//A+B8D4e/8+YAEAoGDRLABgAwAYAMAGfjf58O4D8A+AeAPgHwD8D/Dt/mfgAADgkLDA0Pg/54dgLgDADADADgBgJ4c/4P
#gAAAEAkGDRIAGADABgAwAYfM/28PYD8B8AeAPAHwHYDvDz/YfMAADwkLDQ0Pgf8cHMBsA3////gA4AMBHhx/wPwACAgGCRIPj8Yj
#AYf7/DAYDAYDAYDAYDAYDAAAEQkLDRIPmf/eHsB+AeAPAHgD4BsB3h5/8PmADQDuDn/w/gAAEAoGDBLADADADADADPzf7w/gfgPg
#PAPAPAPAPAPAPAMABwoGAxL/AbbbbbbYBwUGBxcOHDgAAcOHDhw4cOHDhw4cOHjfvgAADwoGDRLABgAwAYAMAGA7A5g4w4Y4M4G+
#D/B5wwcYHMB2A8AABwoGAhL/////8AAAGQoLFQ3Ph+b/f7w/D8DwfgcB8BgPAMB4BgPAMB4BgPAMB4BgPAMBgAAAEAoLDA3Pzf7w
#/gfgPgPAPAPAPAPAPAPAMAAADwkLDQ0Pgf8eHMB+A+APAHgD4DsB3hx/wPgAEAoLDRLPxv8+HcB+AfAPAHwD4B+B/h2/zPxgAwAY
#AMAGAAAAEAkLDRIPmf7eHsB+A+APAHgD4DsB3h5/sPmADABgAwAYAMAACgoLBw3Pv+cOHDBgwYMGDAAADAkLCg0/H/4LAOA+B/gf
#AMA8H/4/AAAACggICRAYDAYf7/DAYDAYDAYDAYDEfh8AEAoLDA3APAPAPAPAPAPAPAPgfgdw9/sfMAAADQcLDQ3gGwDYDOBjBxww
#Y4MYDMBsA+APAHAAFggLFQ3gMBsDgNgeDuDwYw2DGGYwZzGDMcwZhsB4NgPA8B4HAGA4AAAADQgLDQ1wOYOOODmA2APAHADwDYDm
#Djjg7gOADQcLDhJwDMAzAY4GGDhwwMcDmAZgGwB8APADgA4AMBHA/gHwAAAADAkLCw3/3/gHAcBwDAOA4DgOAYB///4ACAkGBxcO
#POHDhw4cOHDnjwcOHDhw4cODw4AABwsGAhf///////wACAgGBxfx8ODBgwYMGDBg8eMGDBgwYMOfPAAADgkMDAQ8N+ZH7DwABggA
#AAAABgoLAxDfAbbbbb8ADgkIDBMCACACAPw/5ydiLiDCDCDCDiBiJyc/4PwCACACAAAAEAkHDhED+D/x4McAGADgA4AOAP/j/4OA
#DgA4AOADgD////wAEQkIDw/ABc+d//HDwwGMAZgDMAZgDMAYwGHDx//c+fABgAAAEQcHERHgA7ABjAGHAcGAwGDAOOAMYANgAfAP
#/4A4ABwB//AHAAOAAcAABwsGAhf//8AD//wADAkHChQfn/YPgOAYB+H+w/A8D4N/h+AYBwDwb/j4DgwGBwLPmAAAEwkHERED8AYO
#BAGEPGR/EjHPMAMYAYwAxgBzACnDNH8RHxBAGBgwA+AACgkGBwh9jBv8cPG9DAkNCgkczmMxnMYZwzDmHMAADgoNCgb///AMAwDA
#MAAAAAgAAAAAEwkHERED8AYOBAGEAGR+EjGPGGMMMYYYw/hxiCjGNGGRABBAGBgwA+AADgsFCAL//wAACgkGCAg8ZsOBgcNmPAAA
#DgoJCg8MAwDAMP//8MAwDAMAAAAAP//8CgkGCAp8/scDAgQYMGD/CgkGCAr/BgwYHgMDg/98Dg0GBwMec4AAEAoLDBHAPAPAPAPA
#PAPAPAPgPgfw///PPADADADAAAAAEAgGDRUf+f/fhvw/4b8N+GfDHhgwwYYMMGGDDBhgwwYYMMGGDDBhgAAABgoQAwPfAAAADgwX
#BgUw4IP4CgoGBwrwIECBAgQIEfwACgkGCAc858OBw8N+DAkNCgnOGMMw5hjOYzmMzgAAGQoHFhHwAYPADAEAIAQBgBAMAEBgAQGA
#BAwcEGBj+YMADBgAYMQBghAMH/BgAQGABAwAEAAAGQoHFhHwAYPADAEAIAQBgBAMAEBgAQGABAx8EGP7+ZhgDAGAYAYBgDAMAYBg
#DAGA4AwD/AAAGQkHFxH/AMH+AwAYBABgGAGAYAPBgADDAAGMHIMwMf5gwfGDAAYMQAwQgDB/wMACAYAEBgAIDgoLDBEMAOAMAAAA
#AMAMAcA4BwDgDADADATg9/w/gAAAEgcDEhUPAADgAA4AAAABwAB4AD4ADcADMAHMAGOAOGAMHAcDAYDg//g//wwBxwAxgA7gAcAA
#EgcDEhUAOAAYABwAAAABwAB4AD4ADcADMAHMAGOAOGAMHAcDAYDg//g//wwBxwAxgA7gAcAAEgcDEhUBwADcAGOAIAABwAB4AD4A
#DcADMAHMAGOAOGAMHAcDAYDg//g//wwBxwAxgA7gAcAAEgcBEhYDGAHmAE8AAAAAAABwAB4AD4ADcADMAHMAGOAOGAMHAcDAYDg/
#/g//wwBxwAxgA7gAcAAAEgcCEhUHMAHMAAAAAAABwAB4AD4ADcADMAHMAGOAOGAMHAcDAYDg//g//wwBxwAxgA7gAcAAEgcBEhcB
#wADIACIADIABwAAAABwAB4AD4ADcADMAHMAGOAOGAMHAcDAYDg//g//wwBxwAxgA7gAcGQcHGBEAP/4Af/4A7AAAzAABzAABjAAD
#jAADD/wGD/wODAAMDAAf/AAf/AA4DABwDABgD//gD/8AEQkHDxYD8B/4eDnAJwAMADgAcADgAcADgAMABwAHAIeDh/4D8AEABwAD
#AAYAeAAAEAsDDBV4AcAOAAD/7/7ADADADADAD/z/zADADADADADAD///8AAAEAsDDBUDwHAOAAD/7/7ADADADADAD/z/zADADADA
#DADAD///8AAAEAsDDBUOAbBxwAD/7/7ADADADADAD/z/zADADADADADAD///8AAAEAsCDBUzgxgAAAD/7/7ADADADADAD/z/zADA
#DADADADAD///8AAABwcDBxXwcDgAwYMGDBgwYMGDBgwYMGDABwoDBhUczgBhhhhhhhhhhhhhhhhgBwcDCRUcGzjgAMBgMBgMBgMB
#gMBgMBgMBgMBgMAABwgCBxXnzAABgwYMGDBgwYMGDBgwYMGAFAgHExEf+AP/wGA8DAHBgBwwAYYAP/4H/8DjABxgA4wAYYAcMAcG
#A8D/8B/4AAAAEwsBDhYMYHkBPAAAAAMAPgD4A/AP4D3A84PODxw8OPBzwO8DvAfwD8AfADAAFAkDEhUHAABgAA4AAAAD8AP/AeDw
#4BxwA5gAfgAfgAPgAPgAPgAdgAZwA44BweDwP/AD8AAAFAkDEhUAOAAYABwAAAAD8AP/AeDw4BxwA5gAfgAfgAPgAPgAPgAdgAZw
#A44BweDwP/AD8AAAFAkDEhUB4AD8AHGAAAAD8AP/AeDw4BxwA5gAfgAfgAPgAPgAPgAdgAZwA44BweDwP/AD8AAAFAkBEhYDiAH2
#AGcAAAAAAAD8AP/AeDw4BxwA5gAfgAfgAPgAPgAPgAdgAZwA44BweDwP/AD8AAAAFAkCEhUDMADOAAAAAAAD8AP/AeDw4BxwA5gA
#fgAfgAPgAPgAPgAdgAZwA44BweDwP/AD8AAADgsLCAmBw2Y8GDxmw4EAFAkFEhUAAYAAYD8wP/geDw4DxwG5gMfgMfgYPgwPgwPh
#gdjAZyA4+BweDwf/Ab8AwABgAAAAEwoDDxUeAA4ADgAADgD8AfgD8AfgD8AfgD8AfgD8AfgDsAZgDOA44OD/gP4AEwoDDxUA8AOA
#DgAADgD8AfgD8AfgD8AfgD8AfgD8AfgDsAZgDOA44OD/gP4AEwoDDxUDgA2AccAADgD8AfgD8AfgD8AfgD8AfgD8AfgDsAZgDOA4
#4OD/gP4AEwoCDxUMYBzAAAAADgD8AfgD8AfgD8AfgD8AfgD8AfgDsAZgDOA44OD/gP4AEAcDEBUAcADAA4AAAOAHYA5wDDgcGBgc
#MAxwDmAH4APAA4ABgAGAAYABgAGAAYAAEQsHDRHABgA/4f/MD2AfAPgDwB4B8A+A7/5/wwAYAMAAEAoGDRIPgf4cOMDuA2A7AZgc
#w8YfsB2AfAHgDwB4D8f2PgAADgkGCxI4AYAcAAAAPx/zBwBgDP+//gfA+B8Pf+fMDgkGCxIBwGA4AAAAPx/zBwBgDP+//gfA+B8P
#f+fMDgkGCxIPA/DDAAAAPx/zBwBgDP+//gfA+B8Pf+fMDgkFCxIcR9iOAAAAPx/zBwBgDP+//gfA+B8Pf+fMDgkGCxEZgzAAAAH4
#/5g4AwBn/f/wPgfA+Hv/PmAADgkFCxMPASBCBIDwAAfj/mDgDAGf9//A+B8D4e/8+YAAGAkLFg0fh8H/f8YPh4AcBgBgHP//9///
#+BgA4HADgcBOH8Of5/w/B+AADgkLDBIPg/54dgLgDADADADgBgJ4c/4PgGAHABABgfAADwkGDRI4AHABwAAAAAfA/44OYDYBv///
#/ABwAYCPDj/gfgAADwkGDRIB4BwBgAAAAAfA/44OYDYBv////ABwAYCPDj/gfgAADwkGDRIHAGwOOAAAAAfA/44OYDYBv////ABw
#AYCPDj/gfgAADwkGDREZwMYAAAAA+B/xwcwGwDf///+ADgAwEeHH/A/ABwYGBhLg4cAAYYYYYYYYYYYYYAAABwoGBhI9zAADDDDD
#DDDDDDDDAAAABwcGBxI42xgABgwYMGDBgwYMGDBgBwgGBhLtsAAAwwwwwwwwwwwwwAAADwkGDRJ/E//QeA/j4xgcAGPzP9uH+A+A
#fAPgH4DOHj/g/AAAEAoFDBIcQeQzgAAADPzf7w/gfgPgPAPAPAPAPAPAPAMADwkGDRI8AHAAwAAAAAfA/48OYD8B8AeAPAHwHYDv
#Dj/gfAAADwkGDRIA4BwBwAAAAAfA/48OYD8B8AeAPAHwHYDvDj/gfAAADwkGDRIHAGwOOAAAAAfA/48OYD8B8AeAPAHwHYDvDj/g
#fAAADwkFDRIMYPIE8AAAAAfA/48OYD8B8AeAPAHwHYDvDj/gfAAADwkGDREYwOYAAAAA+B/x4cwH4D4A8AeAPgOwHeHH/A+ADgoJ
#Cg0MAwDAAAAAD///AAAAwDAMAAAADwkKDRAAGH2P+PDmD/DfBHhjwh8h2w7w4/4fwIAIAAAAEAoGDBI4AMAHAAAADAPAPAPAPAPA
#PAPAPgfgdw9/sfMAEAoGDBIBwDAOAAAADAPAPAPAPAPAPAPAPgfgdw9/sfMAEAoGDBIPAfgwwAAADAPAPAPAPAPAPAPAPgfgdw9/
#sfMAEAoGDBEZgZwAAADAPAPAPAPAPAPAPAPgfgdw9/sfMAAADQcGDhcA8AcAMAAAAAHAMwDMBjgYYOHDAxwOYBmAbAHwA8AOADgA
#wEcD+AfAAAAAEAoGDRfABgAwAYAMAGfjf58O4D8A+AeAPgHwD8D/Dt/mfjABgAwAYAMAAAAADQcGDhYM4DGAAAAAcAzAMwGOBhg4
#cMDHA5gGYBsAfADwA4AOADARwP4B8AAAEwkHEREA/AH/geDhwCHAAMAD/+BwADgAf/wGAAOAAcAAcAweDgf+APwADAgPDAL///8A
#GAgPGAL///////8ABQkGAwdtr9gABQkGAwd/trAACgkGCAdjYmZG5+dmCgkGCAdm5+diZkbECgkVCAdm5+diZkbEEQkVDgNjD452
#MMAA
