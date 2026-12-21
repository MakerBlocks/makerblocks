# How MakerBlocks is organised, and how to change it

This page explains where everything lives (code, releases, the website, the guide), why it is set up that way, and
how to make each kind of change. [`CONTRIBUTING.md`](CONTRIBUTING.md) has the rules for pull requests; `README.md`
has the map of the code and the checks to run.

## Where things live

MakerBlocks uses two GitHub repositories in the `MakerBlocks` organisation.

| What | Where | Edited by |
|---|---|---|
| All source code: the editor, board definitions, firmware sources, BLE bridge, tools, CI | [MakerBlocks/makerblocks](https://github.com/MakerBlocks/makerblocks), branch `main` | pull requests |
| Firmware images, toolchains, the built website | the [Releases](https://github.com/MakerBlocks/makerblocks/releases) of MakerBlocks/makerblocks | the release tools and workflows |
| The guide (user documentation) | source in `docs/guide/` here; published as the [wiki](https://github.com/MakerBlocks/makerblocks.github.io/wiki) of MakerBlocks/makerblocks.github.io | pull requests to `docs/guide/` |
| The test site | https://makerblocks.github.io/makerblocks/ (GitHub Pages of MakerBlocks/makerblocks) | deployed on every push to `main` |
| The public site | https://makerblocks.github.io/ (GitHub Pages of [MakerBlocks/makerblocks.github.io](https://github.com/MakerBlocks/makerblocks.github.io)) | deployed on every `vX.Y.Z` release |

The site repository holds no source code: only its README and the workflow that publishes the site
(`deploy/site-repo/deploy.yml` here is that workflow's source).

Not in git at all:

- **Third-party sources** (MicroPython, LVGL, ESP-IDF, CODAL, micro:bit MicroPython, MakeCode's runtime headers).
  The builds download them at pinned commits, check them, and apply our patches, which are in this repository
  (`board-firmware/patches/`, `tools/makecode-import/firmware/`). They land in `.tools/` or a work folder, both
  ignored by git.
- **Build outputs**: firmware images, header bundles, the built site. They go into releases and onto the sites.

## Releases are not part of git

A release is a GitHub feature built on a git tag:

- **The tag is in git.** It marks the commit the release was built from, and comes with every clone.
- **The rest is stored by GitHub** beside the repository: the title, the notes and the attached files (images,
  `SHA256SUMS`, licences, header bundles, `site.tar.gz`). They never enter git history, so the repository stays
  small however many firmware versions are published. A clone does not fetch them; the tools download them by URL
  or with `gh release download`. Moving the repository to another host would carry the tags but not the releases.
- **Tags are permanent.** A ruleset ("release tags stay") stops anyone deleting or moving a release tag, so a
  firmware version always leads back to the exact commit it was built from.

The kinds of release:

| Tag | What | Made by |
|---|---|---|
| `fw-<board folder>-<API version>-<commit>`, e.g. `fw-spotpear-c3-minitv-144-1.9.0-cd8d9de6f5` | an ESP32 board's firmware, built from that commit | `make release-<BOARD>` in `board-firmware/` |
| `fw-bbc-microbit-<version>`, e.g. `fw-bbc-microbit-1.1.1_2.1.2` | the official micro:bit MicroPython, unchanged | `make release-microbit` |
| `fw-bbc-microbit-2.1.2_makerblocks<N>` | our micro:bit firmware, which loads C++ extension modules | `board-firmware/tools/release.py --alternative makerblocks` |
| `toolchain-clang-wasm*-<LLVM version>-<n>` | clang compiled to WebAssembly, for compiling extension C++ in the browser | the `toolchain-clang-wasm` workflow |
| `toolchain-native-build-tests-<n>` | inputs for the compiler tests in CI; not for users | by hand (`toolchain/native-build-tests.json` pins its files) |
| `vX.Y.Z` | an editor release: runs every check, then publishes the site; the editor's About box shows this tag | pushing the tag (`.github/workflows/release.yml`) |

## How the pieces connect

- **A push to `main`** runs CI (`ci.yml`) and deploys the test site (`test-site.yml`).
- **Building a site** (test or public) copies, for every board, the firmware release its manifest names plus the
  5 newest older ones (`board-firmware/tools/site_firmware.py`), and the clang.wasm toolchain
  (`toolchain/site-toolchain.sh`). The editor downloads firmware and compilers from the site it runs on, never
  from GitHub directly. A release a manifest names must therefore exist before that manifest reaches `main`.
- **A `vX.Y.Z` tag** runs `release.yml`: the checks, then a release with the built site as `site.tar.gz`, then a
  `repository_dispatch` that makes the site repository download and publish it, then the guide job, which
  copies `docs/guide/` into the wiki. Both need the secret `SITE_DISPATCH_TOKEN` (a token that can write to
  MakerBlocks/makerblocks.github.io and its wiki).

## Decisions, and why

- **Two repositories.** GitHub serves an organisation's root site (`makerblocks.github.io`) only from a
  repository of that name, and any other repository's site under a sub-path. Keeping the code in its own
  repository gives it a test site of its own (`/makerblocks/`) that changes on every merge, while the public
  site changes only on a release.
- **One squashed starting commit.** MakerBlocks started on 2026-12-20 from the tree of SpotPear Blocks
  (Spotpear-Scratch/nextgen-spotpear-scratch at `c5853b0`), squashed into one commit. The history before it is in
  that repository; `docs/HISTORY.md` summarises it.
- **Everything of ours is named MakerBlocks.** Packages (`@makerblocks/*`), firmware modules (`makerblocks`,
  `makerblocks_*`), the C3's block opcodes, the project file's section and the ABI marker the firmware reports
  (`MakerBlocks ABI` / `MakerBlocks ESP ABI`) were all renamed, so every firmware was rebuilt.
- **Boards keep their makers' names.** Board folders and ids (`spotpear-c3-minitv-144`, `bbc-microbit`) and the
  firmware build names (`SPOTPEARC3`) are product names, so they stay. That is also why ESP32 release tags
  start with `fw-spotpear-`.
- **No compatibility with what came before.** Projects saved by the 2025 SpotPear site (`.ob`) or by SpotPear
  Blocks do not open, and a board running their firmware counts as "other software" and is offered the
  MakerBlocks firmware.
- **Merge commits only, never squash or rebase.** A firmware image is labelled with the short hash of the commit
  it was built from, so that commit has to stay on `main` exactly as it was.
- **The editor's version is its git tag.** The build reads it from git (`git describe`), so the About box shows
  which build is which: a release shows its tag (`v2.0.0`), a test-site build the release it follows, how many
  changes came after it and its commit (`v2.0.0 + 3 · 5e1f0aa`), and a build before the first release
  "Development build" and its commit. No file holds the version, so a release needs no version-bump commit.
- **Append-only function tables.** Our firmware exposes a table of functions (magic `MBFT`) that compiled
  extension modules call by position. New firmware only appends to it; removing or reordering an entry makes a
  new ABI. Modules built for an older firmware of the same ABI keep working.
- **The guide is written by pull request.** `docs/guide/` is reviewed like code and released with the editor it
  describes; the wiki is its published copy, edited only by the release workflow (see "The guide (the wiki)"
  below). Automated changes to the guide come as pull requests too. A two-way sync between the wiki and the
  repository, and wiki pages owned by their authors, were considered and not chosen: both let edits skip review.

## How to make changes

### Code (editor, boards, tools)

1. Fork or branch, make the change with its tests, run the checks of the parts you changed (`README.md`,
   "Verification").
2. Open a pull request with a [Conventional Commits](https://www.conventionalcommits.org/) title. CI must be
   green; a maintainer merges it with a merge commit.
3. The test site shows the change a few minutes after the merge.

### A part with no MakeCode extension yet

Write one in `pxt/<chips-or-part>/`, with the same blocks as a pack for the editor and a wiring part:
[pxt/README.md](pxt/README.md) says how. The first is the PCF8574 / PCA8574 I/O expander.

### The guide (the wiki)

The guide is written by pull request, like the code. The wiki only shows it: the release workflow replaces every
wiki page with its file from `docs/guide/` (one Markdown file per page, `_Sidebar.md` for the menu), so an edit made
in the wiki itself is lost at the next release. Editing the wiki is limited to the maintainers for that reason.

To change a page:

1. Open the page in the wiki and follow its **Edit this page** link (at the top of every page). GitHub opens the
   file in `docs/guide/` in its editor; without write access it makes a fork for you first.
2. Make the change. The **Preview** tab shows it much as the wiki will. Links between pages use the page name
   without `.md` (`[Boards](Boards)`), as the wiki does.
3. Choose **Propose changes** and open the pull request, with a title such as `docs(guide): explain the BOX's
   buttons`. A maintainer reviews it like any other change; CI checks the repository as usual.
4. Once merged, the change is in `main` at once and appears in the wiki with the next `vX.Y.Z` release, together
   with the editor it describes.

For a new page, add a file to `docs/guide/` (its name is the page name, words joined with `-`), start it with the
same two lines as the other pages (where its source is, and the **Edit this page** link to its own file), and add
it to `_Sidebar.md`. Larger changes can also be made in a clone of the repository like any code.

Why this way: every change to the guide is reviewed and has a history next to the code it describes, the guide
always matches the released editor, and generated or automated edits (for example after a change to a board)
arrive the same way, as pull requests, so nothing overwrites anyone's work.

### A board definition

Board folders are in `openblocks/packages/makerblocks-boards/boards/`; `README.md`, "Creating your own board
support package for Scratch", walks through one. A change that saved projects would notice needs an upgrade step
(see `CONTRIBUTING.md`).

### Firmware

1. Change the sources (`board-firmware/`, or `tools/makecode-import/firmware/` for the micro:bit) through a pull
   request like any code, and merge it.
2. Build from the merged commit on `main` (`make build-<BOARD>` in `board-firmware/`; the image's version is that
   commit), run the checks (`make test`, `make check-api`, `tools/check-function-tables.sh`), and test the image
   on the board.
3. Stage it (`make stage-<BOARD>`) and publish the release (`make release-<BOARD>`, after
   `make release-<BOARD> DRY_RUN=1`). The release has to exist before the next step.
4. Open a pull request that points the board's manifest at the new release (the changes `make stage-<BOARD>`
   made). Once merged, the test site offers the new firmware.

`board-firmware/README.md` and `docs/release-checklist.md` have the details.

### An editor release

Follow `docs/release-checklist.md`, then push a `vX.Y.Z` tag on `main` (`git tag -a v2.0.0 -m "MakerBlocks
v2.0.0"` on the commit to release, then `git push origin v2.0.0`). The release workflow checks everything again,
builds the site at the tag (so its About box shows `v2.0.0`), publishes the public site and updates the wiki. The
tag cannot be moved or deleted afterwards: if the release fails, fix it and release the next version.
