---
name: simulator-look
description: How to draw the 3D look of a board, part or component for the MakerBlocks simulator from photos and data sheets - the look format, sizes, colours, licences, the generator and the picture tool. Use it whenever a 3D model in openblocks/packages/makerblocks-simulator/modules is made, corrected or judged, and before showing the user how something looks, even if the user only says "draw the X", "the button looks wrong" or "show me the board".
---

# Drawing a look

A look is a list of simple bodies in YAML (`look:` in a module, `parts:` in `modules/looks/*.yaml`), read by `src/looks.ts`.

## Rules

- **Draw it ourselves.** Photos are a reference for shapes only: no maker's or seller's picture, model or drawing goes into the project
  without a licence for it. Reference photos stay out of the repository.
- **Sizes come from the data sheet**, or from something in the photo whose size is known (pins 2.54 mm apart, a USB-C socket 8.94 mm
  wide). The comment at the top of the file says which, and says "estimated" where that is so.
- **Detail:** what a person can see, press or plug into, and the main chips. Not every resistor.
- **Use shared looks** for whatever exists already (`modules/looks`: sockets, chips, headers, buttons). A second thing of the same kind
  is the moment to make a shared one.
- **What moves or lights up is a component**, not part of the look: see `simulator-module`.
- **Colours clearly darker than in the photo.** The scene's light brightens them.

## The format

Millimetres; x right, y up out of the face, z to the front (the bottom edge of the photo).

| Body | Keys |
|---|---|
| `box: [w, h, d]`, `cylinder: [diameter, length]` | `round`; `sides` |
| `cone`, `sphere`, `tube`, `pyramid`, `ramp` | |
| `plate: [w, thickness, d]` | `corner`, `holes: [[x, z, diameter]]` or `[x, z, w, d, corner]` |
| `outline` with `height` | any flat shape |
| `print` with `height` | lettering; a list is a row, with `step` |
| `grille`, `use: <look>` | |

All take `at`, `axis` (where its own up points), `yaw` (counter-clockwise from above), `color`, `finish` (matt, satin, gloss, metal,
glass), and `count` with `step` for a row. On the underside (`axis: [0, -1, 0]`) x is mirrored: lay it out as seen from below.

A button's `cap` and a spindle's `armLook` are drawn along z: z points out of the face.

## The generator

`scripts/mk.py` turns sizes in the frame of a photo (x right, y **up**, from the board's centre) into the YAML:

```python
import sys; sys.path.insert(0, '<repo>/.claude/skills/simulator-look/scripts')
from mk import Part, look
p = Part('my-sensor', 'A sensor board. Sizes: data sheet, chip estimated.', 20, 15, holes=[(-8, 5, 3)])
p.box(0, 2, 3, 3, 1, '#17181b').head(-3.81, -6, 4, (2.54, 0)).text('OUT', 1, 0, -3)
p.does('{ is: gauge, type: soil-moisture, measures: [moisture], pins: { V+: VCC, GND: GND, AO: AO } }')
p.write()   # overwrites modules/my-sensor.yaml
```

`look(id, about)` makes a shared look. It is for the first draft: the YAML is the source from then on. `write()` replaces the file, so
never run an old script over a file that was edited later. Then `npx prettier --write modules` in the simulator's package.

## Look at it

```bash
(cd openblocks/packages/makerblocks-simulator && npx vite build)
node .claude/skills/simulator-look/scripts/pictures.cjs <folder outside the repo> my-sensor my-sensor@top my-sensor@front
```

Open the pictures and compare them with the photos: count the pins, read the lettering, check which side the socket is on. For a board,
also `@below`. Say plainly to the user what is estimated.

`npx vitest run test/looks.test.js test/modules.test.js` checks every look.
