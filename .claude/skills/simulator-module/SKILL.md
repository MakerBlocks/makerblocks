---
name: simulator-module
description: How to add or change a board, a catalogue part or a sensor in the MakerBlocks simulator (the Simulation tab) - its module file, its behaviour, its firmware bundle, its card in the editor and its tests. Use it whenever something has to be simulated or behaves wrongly in the simulation, for any change in openblocks/packages/makerblocks-simulator (modules/*.yaml, src, python) or scratch-gui's simulation-tab, and when a new board or part joins the catalogue, even if the user only says "simulate the X" or "the X does nothing in the simulation".
---

# A board or part in the simulator

`docs/design-simulation.md` has the design and what is simulated how; the package's `README.md` says which file does what. Read the
section about the kind of thing you add before you start.

## Three layers

| Layer | Where | What it is |
|---|---|---|
| Look | `modules/looks/*.yaml` | only how something is drawn |
| Component | `modules/*.yaml` with a `behaviour` | a button, a screen, an LED: look and behaviour |
| Board or part | `modules/<catalogue id>.yaml` | components in their places, and what they are joined to |

**Use what is there first.** Every button, screen and LED of a kind is the same component everywhere, so that it moves and works the
same. Make a new component only when no setting of an old one will do. Drawing has a skill of its own: `simulator-look`.

## Steps

1. **Collect the facts:** pins from the board's `manifest.json` or the part's `part.yaml` (never copied: a module points to them),
   commands and times from the data sheet, and what the driver in `packs/` or `board-firmware` really asks. The simulated chip has to
   answer that driver unchanged. If the driver fails, the simulated chip is wrong until shown otherwise.
2. **Write the module file.** Millimetres; x to the right, y up out of the face, z to the front.
   - `size`, `shape` (plain bodies: physics, sensors and the flat view), `look` (3D), `spots` (where a screen, light, button, eye
     or spindle is), `behaviour: { is, pins }` with the settings of that kind beside them.
   - Inner modules: `modules: { name: { use, at, axis, yaw, on, connect } }`. In `connect`, a number is a GPIO; `gnd`, `3v3`,
     `{ pin: X }` and `{ module: <sibling>, out: <pin> }` are the others. The device's id is `board/<name>/<name>`, or
     `<part>/<name>` in a catalogue part. A `connector` spot named like the part's header holds what the wiring plugs in.
   - Quote `'NO'`, `'N'`, `'Y'`: some YAML readers take them for true or false.
3. **Behaviour, if a new one is needed:** a `Device` (`src/devices.ts`) in the file of its kind. Voltages go through the solver
   (`links`, `volts`), registers through `src/chip.ts`, what a hand sets through `src/quantities.ts` or `src/sensors.ts`.
   Everything follows the simulated clock (`wires.now`), never the computer's.
4. **A board** also needs a line in `src/boards.json` (its firmware folder) and, when it draws with LVGL or starts something
   itself, an entry in `scripts/bundle-boards.mjs`.
5. **A card** in `scratch-gui/src/components/simulation-tab/` when a person has to press, turn or read something that the drawing
   does not show. Its texts in seven languages: skill `editor-texts`.
6. **Tests** in `test/`, with the block pack's own driver on the simulated wires, and one for the usual wiring mistake.
7. **Document** in `docs/design-simulation.md`, in the same commit: what is simulated, what is not, what is only estimated.

## Tests that behave

- `test/helpers.js` has `circuitOf(parts, wires)` for the DevKitC-1 and `run(circuit, program, { act, speed, world, files })`. Give
  `speed` and sleeps when the test acts while the program runs.
- `npm run bundle` before `npx vitest` after a change to `python/*.py`, firmware files or `boards.json`: vitest does not do it.
- An interrupt, a sound or a running 555 keeps a program going. End a test's program with `pin.irq(None)`, or it hangs.

## Not simulated

There is no SPICE. Diodes, transistors, relays and optocouplers are switches; an LM358 compares; a 555 is known in its two usual
circuits. Amplifiers with feedback, filters and smoothing are drawn and marked "not simulated". Never give a made-up answer for them.

Say so in the file and the document when a curve, a time or a direction is typical or guessed, not measured.
