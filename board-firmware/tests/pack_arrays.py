# board: SPOTPEARC3
# The arrays pack's driver (openblocks/packages/makerblocks-boards/packs/arrays/arrays.py): positions from 1, x the
# column and y the row, and the errors a person would meet.
import sys

sys.path.append(__file__.rsplit("/", 1)[0] + "/../../openblocks/packages/makerblocks-boards/packs/arrays")
import arrays


def refused(what, fn, *args):
    try:
        print(what, "ACCEPTED", fn(*args))
    except (IndexError, TypeError, ValueError) as e:
        print(what, "->", type(e).__name__, e)


a = arrays.make1(4, 0)
arrays.set1(a, 1, "first")
arrays.set1(a, 4, 9)
print(a, arrays.get1(a, 1), arrays.get1(a, "4"), arrays.width(a), arrays.height(a))

g = arrays.make2(3, 2, 0)
arrays.set2(g, 3, 1, 5)
arrays.set2(g, 1, 2, 7)
print(g, "x3 y1", arrays.get2(g, 3, 1), "x1 y2", arrays.get2(g, 1, 2), "size", arrays.width(g), arrays.height(g))
arrays.set1(arrays.row(g, 2), 2, 8)
print("through a row", g)
arrays.fill(g, 1)
arrays.fill(a, 2)
print("filled", g, a)

# what the touch screen gives: one row per finger, id x y size
fingers = [[0, 120, 640, 20], [3, 700, 1200, 31]]
print("second finger", arrays.get2(fingers, 2, 2), arrays.get2(fingers, 3, 2), "fingers", arrays.height(fingers))
print("nobody touches", arrays.width([]), arrays.height([]))

refused("item 0", arrays.get1, a, 0)
refused("item 5", arrays.get1, a, 5)
refused("x 4", arrays.get2, g, 4, 1)
refused("y 3", arrays.set2, g, 1, 3, 0)
refused("empty", arrays.get2, [], 1, 1)
refused("1D as 2D", arrays.get2, a, 1, 1)
refused("a number", arrays.get1, 0, 1)
refused("no size", arrays.make2, 0, 5)
