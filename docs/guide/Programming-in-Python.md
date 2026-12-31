<!-- The source of this page is docs/guide/Programming-in-Python.md in MakerBlocks/makerblocks. -->
_[Edit this page](https://github.com/MakerBlocks/makerblocks/edit/main/docs/guide/Programming-in-Python.md)_

# Programming in Python

The boards run MicroPython, so you can also program them by typing Python. The code panel of MakerBlocks
shows the Python your blocks make: a good way to learn what each block does.

## Connecting

Close MakerBlocks first (only one program can hold the board's port), then use any MicroPython tool:

- [Viper IDE](https://viper-ide.org/), in the browser: connect over USB and type.
- A serial terminal at **115200 baud, 8N1** (TeraTerm, PuTTY, `screen`, `minicom`, Thonny): press Enter for the
  `>>>` prompt.

## Running at start-up

The board runs `main.py` when it starts; **Upload** in MakerBlocks writes your program there. From Python you
can write it yourself (`open('main.py', 'w')`), or use your tool's file upload.

## The MakerBlocks functions

Everything the blocks use is in the `makerblocks` module:

```python
from makerblocks import *

def when_timer_ends(timer):
    print("Timer finished!")

set_timer(1, 1000, when_timer_ends)   # timer 1 (of 5) calls the function after 1000 ms
set_led(1)                            # the LED on
draw_circle(64, 64, 20, 0x00FF00)     # x, y, radius, colour 0xRRGGBB
```

`set_timer` also accepts `None` instead of a function. The full list of functions, with their arguments, is what
the board reports with:

```python
import makerblocks_board
print(makerblocks_board.api())   # the board's API as JSON text
```

and, in the editor's source, `openblocks/packages/makerblocks-boards/boards/<board>/api.json`.

## Numbers, text and colours in the Python of your blocks

What you type into a block stays as you typed it until your program calculates with it:

- `007` stays `007`, so **length of** gives 3 and **join** shows all three characters. In a sum it counts as 7.
- Comparing works with numbers if both sides are numbers. `007 = 7` is therefore true. If a code must have its zeros, compare the length, too.
- You can keep a colour in a variable. Type it like `#ff0000` and use the variable in a drawing block.

Where a program needs this, you see small functions such as `to_number` at its top.

Blocks that only work on the stage, such as **when flag clicked**, are left out. The Python shows a line with ✗ in their place.
