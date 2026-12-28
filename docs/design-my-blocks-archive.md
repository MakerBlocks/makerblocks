# Design: an archive of My Blocks (2026-12-29)

The user asked for a way to keep My Blocks and use them again: export some of a project's My Blocks to a file, and add
any number of them to another project from a file or a web address. Two buttons under "Make a Block" in the My Blocks
category do it: **+ Add from archive** and **Export**. Both work in live and in upload mode.

## The archive

1. **An archive is a project file (.sb3).** There is no format of our own: any project or sprite file (.sprite3) can be
   opened as an archive, and an export opens as a project, also in Scratch as far as Scratch knows the blocks. Files of
   Scratch 2 are refused with a hint to open and save them first.
2. **What a My Block needs is exported with it**: the My Blocks it uses, also through others (their row says so and
   cannot be unticked), its variables and lists with their values, its messages, its comments, and the records of the
   block packs its blocks come from. The wiring diagram is saved only when a chosen block names a part of it. Costumes,
   sounds, monitors, board settings and scripts outside the chosen My Blocks are not saved; a block that names a
   costume or sound says so in its row.
3. A My Block stays with its sprite: an export has the project's sprites that own a chosen block, and the stage.

## Adding from an archive

4. **The list** shows the archive's My Blocks by sprite, drawn from their signature. Ticked at first: those that lack
   nothing and that the sprite does not have; of several with the same signature only the first. They go into the
   selected sprite (or the stage).
5. **A signature the sprite has already**: *Keep mine* (at first), *Replace mine* (the project's calls keep working), or
   *Add as "jump 2 ( )"*. A block that needs one that is kept uses the project's.
6. **Variables, lists and messages** of the same name and type are used, with the project's value; others are made with
   the archive's value. A variable for all sprites whose name another sprite has as its own becomes the sprite's own.
7. **Boards.** Blocks that the board in use has too (the same block and the same Python) become its blocks, as when a
   project changes its board (`design-board-switch.md`); a pin the board lacks is named in the row. Other blocks of
   another board leave the row unticked with the board's name; they can be added, are drawn, and do nothing on this
   board.
8. **Block packs and extensions** are loaded as they are when a project opens. A pack that cannot be found comes in
   grey, and its row is not ticked at first.
9. **What cannot be added** (disabled, with the reason): blocks of a pack that only works with another board, and blocks
   or boards this editor does not know. The workspace has no definition to draw them from.
10. **One undo takes the whole import back**, with its variables; redo brings them back with values and comments. Packs
    and extensions that were loaded stay.
11. The wiring diagram of an archive is never merged into the project's. Setup blocks inside an added My Block get
    their parts as they do when a person adds them.

## Web addresses

12. Only `http(s)`, at most 50 MB, without cookies, referrer or anything else about the person or the project. Without
    a scheme `https://` is taken. A file's page on GitHub (`/blob/` or `/raw/`) is read from
    `raw.githubusercontent.com`.
13. A site that does not let other pages read its files cannot be told from one that does not answer; the message says
    to download the file and open it from the computer.
14. The last five addresses that worked are kept in this browser (`localStorage` `makerblocks.myBlocksArchives`).

## Left out

- Dropping a file on the dialog, a catalogue of archives, addresses of project pages on scratch.mit.edu, and adding to
  several sprites at once.
- Copying costumes and sounds.

## As implemented

- scratch-vm: `serialization/my-blocks.js` (what the My Blocks of a sprite use), `my-blocks-export.js`,
  `my-blocks-import.js` (`readArchive` lists, `planImport` says what a choice brings, `prepareImport` loads packs and
  makes the blocks); `VirtualMachine` `listMyBlocks`, `exportMyBlocks`, `readMyBlocks`, `planMyBlocks`,
  `prepareMyBlocks`. The file is parsed as data: nothing in it runs.
- scratch-gui: `lib/my-blocks-archive/` (`archive-url.js`, `choices.js` for the rows, `place.js` for the workspace),
  `components/my-blocks-archive/`, `containers/add-my-blocks.jsx` and `export-my-blocks.jsx`, the buttons in
  `containers/blocks.jsx` `getProceduresCategory`. The blocks go through the workspace's events, so the VM, the Python,
  the wiring and undo follow as for any other change. scratch-blocks ends the event group whenever it makes a comment,
  so `place.js` makes the blocks without events and then fires one creation event per definition.
- Tests: `scratch-vm/test/unit/serialization_my-blocks.js`; `scratch-gui/test/unit/lib/my-blocks-archive/`,
  `test/unit/containers/my-blocks-archive.test.jsx`; Playwright `my-blocks-archive.spec.js`, which also puts every
  block of the C3's palette through an export and an import and compares the Python.
