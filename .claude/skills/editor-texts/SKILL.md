---
name: editor-texts
description: How to add or change any text a person sees in the MakerBlocks editor, in all seven languages (en, zh-cn, zh-tw, ja, es, ko, de) - react-intl messages, block and part texts, the l10n reference and the locale files. Use it with every new button, label, message, card, block, part description or board note, when the l10n unit tests fail, and when a translation is corrected, even if the user only asks for the feature and says nothing about languages.
---

# Texts in seven languages

A feature is not done until its texts are there in en, zh-cn, zh-tw, ja, es, ko and de. A unit test fails while one is missing.

## Steps

All in `openblocks/packages/scratch-gui`.

1. **Write the English where it belongs:** `defineMessages` with an `id` starting `gui.`, a `defaultMessage` and a `description` that says
   where it stands and what `{values}` are; texts of blocks, parts and boards in their own files in `makerblocks-boards`.
2. **Write the six translations** in a file outside the repository, always in this order:
   ```json
   { "gui.simulation.example": ["de", "es", "ja", "ko", "zh-cn", "zh-tw"] }
   ```
   `python3 ../../../.claude/skills/editor-texts/scripts/add_texts.py <file.json>` puts them into
   `src/lib/makerblocks-l10n/locales/`. It is for `gui.` ids of a group that exists already (`gui.simulation.…`); the first id of a new
   group, and texts that are not `gui.` messages, go in by hand.
3. **Refresh the English reference:** `npm run makerblocks:l10n`.
4. **Check:** `npx jest test/unit/lib/makerblocks-l10n.test.js`, and look at the longest language (mostly German or Spanish) in the window: does it fit?

## How they read

- Short and plain; children read them. Say what to do, not only what is wrong.
- Keep `{values}` and plural forms whole. Names of pins, parts and Python stay as they are.
- Korean in 해요체. Full-width "：" in Chinese.
- The same thing has the same word everywhere. Search the locale file for the English word's other uses first.

| | de | es | ja | ko | zh-cn | zh-tw |
|---|---|---|---|---|---|---|
| Wiring tab | „Verkabelung“ | pestaña Cableado | 「配線」タブ | 배선 탭 | “接线”标签页 | 「接線」分頁 |

Taiwan has words of its own: 喇叭 (speaker), 馬達 (motor), 腳位 (pin).
