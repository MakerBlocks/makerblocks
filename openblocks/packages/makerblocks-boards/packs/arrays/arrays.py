# Arrays for the blocks (pack arrays): a 1D array is a list of values, a 2D array a list of rows. Positions count from 1,
# as in Scratch's lists: x is the column from the left, y the row from the top. A 2D array made elsewhere (the fingers on
# a touch screen, the things found in a picture) reads the same way. Uploaded with the program to /lib/arrays.py.


def _array(a):
    if not isinstance(a, (list, tuple)):
        raise TypeError("this is not an array: put one in the variable first")
    return a


def _rows(a):
    if _array(a) and not isinstance(a[0], (list, tuple)):
        raise TypeError("this array is 1D: use the block with one position")
    return a


def _at(position, size, what):
    n = int(position)
    if n < 1 or n > size:
        raise IndexError("%s %d is outside the array (1 to %d)" % (what, n, size) if size else "the array is empty")
    return n - 1


def _size(n):
    n = int(n)
    if n < 1:
        raise ValueError("an array has at least 1 item")
    return n


def make1(size, value=0):
    return [value] * _size(size)


def make2(width, height, value=0):
    width = _size(width)
    return [[value] * width for _ in range(_size(height))]


def get1(a, x):
    return a[_at(x, len(_array(a)), "item")]


def set1(a, x, value):
    a[_at(x, len(_array(a)), "item")] = value


def get2(a, x, y):
    r = a[_at(y, len(_rows(a)), "y")]
    return r[_at(x, len(r), "x")]


def set2(a, x, y, value):
    r = a[_at(y, len(_rows(a)), "y")]
    r[_at(x, len(r), "x")] = value


def fill(a, value):
    for i, r in enumerate(_array(a)):
        if isinstance(r, list):
            for x in range(len(r)):
                r[x] = value
        else:
            a[i] = value


def width(a):
    """Items of a 1D array, columns of a 2D one; 0 when it is empty."""
    if not _array(a):
        return 0
    return len(a[0]) if isinstance(a[0], (list, tuple)) else len(a)


def height(a):
    """Rows of a 2D array; 1 for a 1D one; 0 when it is empty."""
    if not _array(a):
        return 0
    return len(a) if isinstance(a[0], (list, tuple)) else 1


def row(a, y):
    """Row y as a 1D array: the array's own row, so setting an item of it sets it in the array."""
    return a[_at(y, len(_rows(a)), "y")]
