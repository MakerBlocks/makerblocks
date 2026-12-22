# makerblocks_image.Image, the blocks' picture type, as the firmware has it (the host interpreter builds the same C).
from makerblocks_image import GRAY, RGB565, Image


def refused(what, fn, *args):
    try:
        fn(*args)
        print(what, "ACCEPTED")
    except (ValueError, TypeError) as e:
        print(what, "->", type(e).__name__, e)


p = Image(8, 6)
print(p, p.width, p.height, p.format == RGB565, len(memoryview(p)))
p.set(2, 1, 0xFF0000)
p.set(3, 1, 0x00FF00)
p.set(4, 1, 0x0000FF)
p.set(99, 1, 0xFFFFFF)
print("colours", [hex(p.get(x, 1)) for x in (2, 3, 4, 5)], "outside", p.get(-1, 0), p.get(8, 0))
g = p.gray()
print(g, [g.get(x, 1) & 0xFF for x in (2, 3, 4)], len(memoryview(g)))
f = p.flip(True, False)
print("left-right", hex(f.get(5, 1)), "both", hex(p.flip(True, True).get(5, 4)), "the first is as it was", hex(p.get(2, 1)))
c = p.crop(2, 1, 2, 2)
print("crop", c, hex(c.get(0, 0)), hex(c.get(1, 0)), "over the edge", p.crop(6, 4, 10, 10), p.crop(-1, -1, 3, 3))
q = p.copy()
q.fill(0x808080)
print("copy", hex(q.get(2, 1)), hex(p.get(2, 1)))

# resize: shrinking averages, growing repeats
s = Image(4, 2, GRAY, bytes((0, 100, 200, 200, 100, 200, 0, 0)))
print("shrink", bytes(s.resize(2, 1)) == bytes((100, 100)), "grow", bytes(s.resize(8, 2))[:8] == bytes((0, 0, 100, 100, 200, 200, 200, 200)))
print("threshold", list(bytes(s.threshold(100))), "average", s.average())
print("cells", s.cells(2, 2), s.cells(1, 1))

# colours: two red things of different size and shade on gray, one green
v = Image(320, 240)
v.fill(0x707070)
for x in range(40, 80):
    for y in range(100, 120):
        v.set(x, y, 0xC02020)
for x in range(200, 210):
    for y in range(20, 40):
        v.set(x, y, 0x601010)
for x in range(100, 130):
    v.set(x, 200, 0x20C020)
    v.set(x, 201, 0x20C020)
print("red", v.find_color(0xFF0000))
print("only big red", v.find_color(0xFF0000, 10, 500))
print("green", v.find_color(0x00FF00), "blue", v.find_color(0x0000FF))
print("gray is matched by brightness", v.find_color(0x707070)[0][4] > 70000, v.find_color(0xFFFFFF))
print("motion", v.motion(v), v.motion(Image(320, 240)), end=" ")
w = v.copy()
for y in range(120):
    for x in range(160):
        w.set(x, y, 0xFFFFFF)
print(w.motion(v))

# fit: a wide picture's middle in a square, nothing stretched
b = Image(192, 108)
for x in range(192):
    for y in range(108):
        b.set(x, y, 0xFF0000 if x < 42 or x >= 150 else (0x0000FF if y < 54 else 0x00FF00))
s = b.fit(20, 20)
print("fit", s, sorted({hex(s.get(x, y)) for x in range(20) for y in range(20)}), hex(s.get(0, 0)), hex(s.get(19, 19)))
print("same size", bytes(b.fit(192, 108)) == bytes(b), "larger", b.fit(300, 10))

# to colour and to a BMP file
g = Image(3, 2, GRAY, bytes((0, 128, 255, 10, 20, 30)))
c = g.rgb()
print("rgb", c, c.rgb() is c, hex(c.get(2, 0)))
bmp = p.bmp()
print("bmp", len(bmp), bmp[:2], bmp[18], bmp[22], "red pixel", bytes(bmp[54 + 4 * 24 + 2 * 3 : 54 + 4 * 24 + 3 * 3]))

print("floats from arithmetic", p.resize(90 / 20, 3.0), hex(p.get(1.9, 5 / 5)), p.copy().threshold(127.6))

refused("0 wide", Image, 0, 5)
refused("too wide", Image, 5000, 5)
refused("format", Image, 5, 5, 7)
refused("pixels", Image, 2, 2, GRAY, b"123")
refused("crop outside", p.crop, 8, 0, 2, 2)
refused("cells", p.cells, 9, 1)
refused("motion sizes", p.motion, v)
refused("motion with text", p.motion, "photo")

# pictures nobody uses are freed: 300 of 150 KB each go through an 8 MB heap
for i in range(300):
    v = Image(320, 240)
print("300 pictures")
