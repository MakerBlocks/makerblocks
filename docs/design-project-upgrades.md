# Design: upgrading saved projects version by version (2026-12-13)

The user's idea: keep the knowledge of how to convert a project from version N to N+1 in one place, so that a
project of any age is converted step by step to the latest. It replaces the load-time conversions that recognised
an old project by its shape alone (`scratch-vm/src/devices/legacy-blocks.js`). Decisions taken with the user
(amendable):

**Amended 2026-12-20 (the user): a clean break.** MakerBlocks does not open projects saved by the 2025
OpenBlock-based site (`.ob` files) or by SpotPear Blocks. The steps that converted them (editor 0 → 1, C3 0 → 1 and
1 → 2), the recognition of a 2025 file (OpenBlock's VM 0.x) and of an unstamped SpotPear Blocks file, the ten 2025
test projects and the `.ob` file type were removed. The machinery below stays for the next change to a block set;
the decisions are updated to say what holds now.

1. **Two version counters.** An **editor format** for changes to the blocks every project shares (Scratch and
   OpenBlock blocks), and a **blocks version per board** for changes to that board's own blocks. Boards change
   independently, so one counter would force a bump everywhere whenever one board changed.
2. **Plain integers**, independent of the release numbers (v2.0.0 …): most releases change no format.
3. **Where they are stored.** `project.json` carries `makerblocks.format` and `device.blocksVersion`. Files without
   a stamp are classified:
   - format: an unstamped file is format **0** (a plain Scratch project). It runs every editor step, so editor
     steps must be harmless on a plain Scratch project;
   - blocks version, for a project with a device: an unstamped file is **0**, so every step of its board runs (as
     for an unstamped sprite). MakerBlocks itself always stamps a project with a device.
   - A plain Scratch project (no device) runs no board steps. Saving a project without a device adds nothing
     (a pure Scratch project keeps Scratch's keys only); saving one with a device stamps both counters.
4. **A step is a frozen description of one change**, never a look-up in today's catalogue: it says what the
   blocks looked like then and what they became, so a later change to the catalogue cannot change what an
   old step does.
5. **Steps are data**: a small rule vocabulary applied to the saved `project.json`, so a board or pack served
   from a URL can ship its own steps without any code running from the web. Editor-wide steps use the same
   vocabulary (code would be allowed if a rule type ever does not fit).
6. **When they run**: when a project is loaded and when a sprite file is imported (sprites carry blocks; a sprite
   exported by MakerBlocks is stamped too). A project saved by a newer editor (or for a newer board block
   set) loads with a warning that some blocks may not load. Nothing is ever downgraded.
7. **Tests**: every step has a before/after test; before a version is bumped, a project saved at the old version
   joins the fixtures; every fixture loads, upgrades to the latest, generates the reviewed Python and runs on the
   fake board.
8. **The conversions written before the chain** (the 2025 timer menu, the pin fields, the text size) moved into the
   chain as steps, and `legacy-blocks.js` went away. Those steps were removed on 2026-12-20 (amendment above).
9. **A pin the board does not have**: a pin value a project names that is no pin of the board is **left as it is
   and the block is marked** with a red badge saying the pin does not exist on this board, so nothing is moved
   onto a pin the user did not choose. The C3 palette's pin default is a real pin (the first of the menu)
   instead of 0.

## The versions as they are

| Counter | Version | What it is |
|---|---|---|
| editor format | 0 | Unstamped: a plain Scratch project |
| | 1 | The first stamped format (2026-12-13), current |
| C3 blocks | 2 | The first stamped C3 block set: `PIN` an input with the `pins`/`touchPins` menu, `TIMER` a field "1".."5", `FONT` a field `Montserrat-14` … (0 and 1 were the 2025 site and SpotPear Blocks before the stamp, no longer opened) |
| | 3 | "read digital pin" a reporter, with the boolean "digital pin [PIN] reads [LEVEL]" (2026-12-21), current |
| SuperMini, BOX, micro:bit blocks | 1 | Their first block sets |
| | 2 | "read digital pin" a reporter, as the C3's 3 (2026-12-21), current |
| AMOLED, AI Dog | 1 | Their block sets as they are |

## The steps

The editor has none. The boards with the pin blocks have one: C3 2 → 3, SuperMini, BOX and micro:bit 1 → 2. "read
digital pin [PIN]" became a reporter (0 or 1), so it no longer fits a condition; `inBooleanSlot` turns each one
that fills a boolean slot (an `if`, a `wait until`, `not` …) into "digital pin [PIN] reads [high]", which means
the same. One used as a value (in `say`, `join` …) stays a reporter. A step is added with the next change to a
block set that saved projects must follow (a field that becomes an input, a renamed opcode, a changed menu value).

## The rule vocabulary (applied to every target's `blocks` in the saved JSON)

| Rule | Does |
|---|---|
| `renameOpcode` `{from, to}` | every block with opcode `from` becomes `to` |
| `fieldToInput` `{opcode, field, input, shadow: {opcode, field}}` | a block of `opcode` with field `field` and no input `input`: the value moves into a new shadow block plugged into `input` |
| `inputToField` `{opcode, input, field, map?}` | a block of `opcode` whose input `input` holds only a shadow: the shadow's (single) field value, mapped, becomes field `field`; the input and the shadow go. An input with a reporter dropped on it is left alone |
| `renameField` `{opcode, from, to}` | the field `from` of blocks of `opcode` is renamed, unless `to` exists already |
| `mapField` `{opcode, field, map, otherwise?}` | the field's value is replaced through `map` (`otherwise` for values not in it; kept when absent) |
| `inBooleanSlot` `{opcode, to, input, shadow: {opcode, field, value}}` | a block of `opcode` that fills a boolean slot (its parent's input holds it with no shadow: `[2, id]`) becomes `to`, with a new shadow of `value` plugged into `input`. Elsewhere (in a reporter slot, or loose) it is left alone |

Steps live in `@makerblocks/boards`: the editor steps in `src/editor-upgrades.json`, a board's in
`boards/<id>/upgrades.json` named by the manifest (`"upgrades": "upgrades.json"`, with the manifest's
`"blocksVersion"`); the validator checks that the steps go up one version at a time without gaps and end at the
manifest's `blocksVersion`. They start at the oldest version the board upgrades from, which need not be 0. The
engine (`upgradeProject`) is pure: JSON in, JSON and a report of the steps applied out.

## As implemented (2026-12-13, amended 2026-12-20 and 2026-12-21)

- **Engine** `@makerblocks/boards` `src/upgrades.ts`: `applyRules`, `projectVersions`, `upgradeProject`,
  `upgradeSprite`, `stampProject`, `stampSprite`, `assertUpgrades`, `EDITOR_FORMAT` (1, raised by each step in
  `src/editor-upgrades.json`, which has none). A bundled board's steps are `boards/<id>/upgrades.json` (loaded with
  the board as `upgrades`, checked against the manifest's `blocksVersion`); the boards with the pin blocks have the
  step of "read digital pin" (2026-12-21). The C3 manifest says `"blocksVersion": 3`, the SuperMini, BOX and
  micro:bit 2; the AMOLED and AI Dog stay at 1. `renameField` carries the value map itself (applied
  only to the values it moves), so re-running a step on a file that already has the new field changes nothing;
  `mapField` (every value) is for stamped steps only. A saved `device` is a descriptor object; anything else is no
  device.
- **VM**: `loadProject` passes the validated JSON through `vm.upgradeProject` (report in `lastProjectUpgrade`)
  before deserializing and emits `PROJECT_NEWER_THAN_EDITOR` for a newer file; `_addSprite3` upgrades a sprite
  for the loaded device; `sb3.serialize` stamps a project with a device (`makerblocks.format`,
  `device.blocksVersion`) and an exported sprite (`makerblocks: {format, deviceId, blocksVersion}`); the board
  registry keeps each board's `upgrades` (`src/devices/project-upgrades.js` finds the board).
- **Boards from a URL**: the GUI's loader fetches `manifest.upgrades` next to the manifest and
  `addBoardFromManifest(manifest, blocks, baseUrl, upgrades)` registers it.
- **GUI**: the `projectNewerThanEditor` alert ("This project was saved by a newer version of MakerBlocks. Some
  blocks may not load.").
- **Decision 9**: the pin plan marks a pin value the board does not have ("pin 0 does not exist on this board:
  choose one of IO1, IO6, IO7, IO20, IO21"; the ✗ tooltip, and the upload is blocked once a board is connected);
  `toDeviceInfo` opens a pin menu on the board's first pin when its declared default is no pin of the board (an
  empty "no pin" default, a pin of the board and any value the menu offers are kept: the engines' SDA/SCL keep
  their pins, SPI's CS and PDM's CLK keep "none").
- **Tests** (with test steps, as no real step exists): boards `test/upgrades.test.js` (rules, versions, a test
  board's chain 1 → 2 → 3, stamps, sprites, the validation of `upgrades.json`, the bundled boards' versions) and
  `test/upgrades-editor.test.js` (an editor step, with `editor-upgrades.json` mocked), `device-info.test.js` (the
  pin default), `pin-plan.test.js` (the missing pin); VM `devices_project-upgrades.js` (a URL board with a step:
  load, stamp, reload; a newer project; a plain project; a sprite round trip); GUI `board-upgrades-url.test.js`.
