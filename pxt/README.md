# pxt/: MakeCode extensions MakerBlocks writes itself

When we meet a part that has no good MakeCode extension, we write one here, one folder per part. Each folder is a
normal MakeCode extension (`pxt.json`, TypeScript, `_locales/`), so it works in Microsoft's MakeCode too: in
MakeCode, **Extensions**, paste `github:MakerBlocks/makerblocks/pxt/<folder>`.

The MakerBlocks editor does not import these: MakeCode can say less than our editor (one I2C bus, no wiring tab), so
each extension has a pack of its own for the editor, written by hand with the same blocks:

| In `pxt/<folder>/` | In `openblocks/packages/makerblocks-boards/` |
|---|---|
| the MakeCode extension: `pxt.json`, `*.ts`, `test.ts`, `_locales/<lang>/<name>-strings.json`, `README.md`, `LICENSE` | `packs/pxt-<folder>/`: `pack.json`, `blocks.json`, the MicroPython driver, `icon.svg` |
| | `parts/<part>/`: the module for the wiring tab, with `pack: pxt-<folder>` |
| | the driver's host test: `board-firmware/tests/pack_<name>.py` |

The editor's files stay where every tool already looks for packs and parts (the build, the generator's tests, the
parts survey). `test/pxt-extensions.test.js` in the boards package keeps the two sides together: the same blocks,
by MakeCode `blockId` `<prefix>_<opcode>` and pack `opcode`, with the same words; the editor's may add the I2C
bus (" on I2C [ENGINE]").

## Adding one

1. A folder `pxt/<chips-or-part>/`, lower case with dashes.
2. The MakeCode extension, MIT licence (a `LICENSE` file in the folder; the rest of the repository is AGPL-3.0, so
   the extension can be used anywhere MakeCode extensions are). Write it fresh: an existing extension may be read
   as a reference and named in the README, but not copied unless its licence allows it.
3. Its block texts in all six other languages of the app (de, es, ja, ko, zh-CN, zh-TW) in `_locales/`.
4. The pack `packs/pxt-<folder>/`, with the same blocks; its texts go into the app's language packs
   (`npm run makerblocks:l10n` in scratch-gui, then the six other locales).
5. A wiring part if the part is a module people wire, in `parts/`, listed in `parts/index.yaml`.
6. The driver's host test in `board-firmware/tests/`, and a hardware check before it is called ready.

## The extensions

| Folder | Chips | Pack | Wiring part |
|---|---|---|---|
| [pca8574-pcf8574](pca8574-pcf8574/) | PCF8574, PCF8574T, PCF8574A, PCF8574AT, PCA8574, PCA8574A, PCA8574AD | `pxt-pca8574-pcf8574` | `pcf8574-module` |
