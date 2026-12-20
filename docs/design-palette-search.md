# Design: the block palette search (session 14, 2026-09-12)

The user asked for a search at the top of the block palette. Decisions (amendable):

1. **Where.** A bar above the palette, spanning the blocks area; the search field sits at the palette's
   left. Blockly's injection div (categories, flyout, workspace) starts 2.25 rem lower to make room.
2. **What matches.** Every word of the query, case-insensitively, against the block's text as shown in
   the palette (its fields and the defaults of its shadow inputs), its type and its category name. The
   snapshot of the palette is taken from the flyout while it shows the full toolbox (the flyout renders
   every category in one list) and kept while a query is set.
3. **What is shown.** One "Search" category with the matching blocks in palette order (their defaults
   kept), a count next to the field, and a "No blocks match" label when nothing does. An empty query, the
   clear button or Escape brings the full palette back.
4. **Rebuilds.** A toolbox rebuild while a query is set (a sprite or device switch, a pack added) restores
   the full palette for a fresh snapshot and re-applies the query.


Session 16 (2026-09-13), the user's clean-up of the palette around the bar; decided after a mock-up
(`test-results/badge-options.png`: A a wider column, B the badge on the bubble, C a coloured ring; B chosen):

6. **The category badge sits on the colour bubble**, on its lower-right corner like a notification dot with
   a thin ring in the palette's background, so the label is the name alone and never wraps; the feature
   glyphs (bus icons) live in the tooltip only, on the badge and on the whole row.
7. **The category column fits its widest name**: measured with the label's font on every toolbox rebuild,
   a floor of 60 px (Scratch's own width, so a vanilla board looks as before) and a ceiling of 96 px; the
   extension button below follows the column.
8. **The bar covers the palette only**: as wide as the column plus the flyout (it follows the drag handle),
   the column and the flyout start 2.25 rem lower, the workspace keeps its whole height and the watermark
   (the sprite's thumbnail at the code area's top right) its corner.

Session of 2026-12-21, the user's request: a search result should show where its block lives.

9. **Each run of results from one category starts with that category's name**, as a flyout button
   ("Display ›"); clicking it clears the search and selects the category in the full palette, so the block is
   shown among its neighbours. A category without a toolbox id (none today) gets a plain label instead.
   The snapshot now takes each block's category from the flyout itself (every category starts with a label of
   its name), which also covers Variables and My Blocks; the toolbox XML route stays as the fallback and parses
   with `Blockly.utils.xml.textToDom` (Blockly 12 has no `Xml.textToDom`, so until now no block had a category
   and decision 2's match on the category name never worked).

## As implemented

`lib/makerblocks-palette-search.js` (pure: `queryWords`, `blockText`, `entryMatches`, `matchEntries`,
`searchToolboxXML`, `searchGotoKey`, `toolboxBlockCategories`, `flyoutBlockCategories`; `snapshotPalette` and
`toolboxCategories` read the live flyout and toolbox),
`components/makerblocks-palette-search/` (the bar, `data-testid` `palette-search`, `palette-search-count`,
`palette-search-clear`), `containers/blocks.jsx` (`handlePaletteSearch`, `clearPaletteSearch`,
`applyPaletteSearch`, re-applied after `updateToolbox`; decision 9: `applyPaletteSearch` registers a button
callback per heading, `handlePaletteSearchGoto` clears the search and selects the category), `components/blocks/blocks.css` (the injection
div's top offset). Tests: `test/unit/lib/makerblocks-palette-search.test.js`, Playwright
`palette-search.spec.js`.
Decisions 6–8: `lib/makerblocks-palette-layout.js` (pure `categoryColumnWidth`, `paletteBarWidth`,
`paletteBarHeight`, `measureLabels`; `fitCategoryColumn` sets `--makerblocks-category-width` on the toolbox
div and the blocks wrapper, `installPaletteOffset` wraps the flyout instance's `position()` to push it down
by the bar's height and shorten it, `followPaletteWidth` keeps `--makerblocks-palette-width` on the wrapper
from a ResizeObserver on the flyout and the column), wired in `containers/blocks.jsx`
`installPaletteLayout` (a MutationObserver refits after a toolbox rebuild); `lib/makerblocks-badges.js`
`decorateCategory` appends the badge to `.categoryBubble` (`makerblocks-category-badge--corner`);
`blocks.css` (the injection div back at the top, the column's `top` and height, the label width from the
custom property), `makerblocks-palette-search.css` (the bar's width), `extension-button.css`. Tests:
`test/unit/lib/makerblocks-palette-layout.test.js`, the badge cases in `makerblocks-badges.test.js`.
