---
name: test-and-preview
description: How to test and preview a change to the MakerBlocks editor or simulator - which suites to run after which change, in which order to build, the browser tests in parallel, known failures that are not yours, and the preview of a branch. Use it before every commit in openblocks/, when a test fails or hangs, when a change does not show up in the editor, and whenever the user asks whether it works, to run the tests, or to update the preview or test server.
---

# Testing and previewing

Paths are from `openblocks/packages/`. `npx: command not found` on the maintainer's machine: `export PATH=$HOME/.local/node/bin:$PATH`.

## Build order

The editor uses the **built** packages. A change that does not show up is nearly always an old `dist`:

1. `makerblocks-boards`: `npm run build` after a change to a board, part or pack.
2. `makerblocks-simulator`: `npm run build`, or only `npx vite build` when nothing but modules changed; `npm run bundle` after Python.
3. `scratch-gui`: `BUILD_TYPE=dev npx webpack`.

## What to run

| Changed | Run |
|---|---|
| Simulator | in its package: `npx tsc --noEmit`, `npx vitest run <file>`; before a commit the whole suite and `npm run lint` |
| Editor | `npx jest <file>`; before a commit `npm run test:unit -- --silent --maxWorkers=4` and `npx eslint --quiet --ext .js,.jsx <files>` |
| Texts | also `npm run makerblocks:l10n` (skill `editor-texts`) |
| Anything in a window or the 3D view | the webpack build, then the browser tests, and look at it yourself |
| Firmware's Python | `make test` in `board-firmware` |

The browser tests run on the finished build in four parts:

```bash
.claude/skills/test-and-preview/scripts/browser-suite.sh <folder for the logs, outside the repo>
```

Use fewer workers (`--maxWorkers=3`) while the computer is busy with other work: `uptime` first.

## When a test fails

- **Timing:** pulse, sound and infrared tests need a computer with time to spare. Run the one file alone before you call it a fault.
  Two passes alone and a failure only under load is worth saying, not hiding.
- **Hanging:** the program still has an interrupt, a sound or a timer. End it in the test (`pin.irq(None)`).
- **Known unreliable:** `block-packs.spec.js` (a wait that is too short) and, once, `board-compatibility.spec.js`.
- **"Cannot find module dist/…":** see the build order.
- Never raise a time limit or skip a test to get to green without telling the user.

## A preview

A preview serves **committed work from a finished build**, never the folder being edited: commit, build, copy `scratch-gui/build`
to a folder named after the commit, switch to it, and fetch the page once to see that it answers. The page needs https (or localhost) for
USB, Bluetooth and the microphone.

On the maintainer's machine a script does all of this for the simulator's branch: `~/claude-work/scratch/makerblocks/8604/update.sh`
(`--built` uses the build that is there). Other previews on that machine belong to other branches: do not touch them unasked.

## Report

The numbers of each suite, what was not run, and what was only tried on the simulator and never on a real board.
