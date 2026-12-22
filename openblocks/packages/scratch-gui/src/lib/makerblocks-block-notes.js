/**
 * OpenBlock / MakerBlocks: notes shown in a block's tooltip in place of its own, from more than one source: why it
 * is greyed out (lib/wiring/part-sync-controller.js), its pin problems (lib/makerblocks-pin-plan.js) and what it
 * does to programming without the cable (lib/ota-advice.js). Each source sets or clears its own note; the tooltip
 * shows the notes in a fixed order, and the block's own tooltip comes back
 * once it has none.
 */

/** The sources, in the order their notes are shown. */
const NOTE_ORDER = ['unused', 'pins', 'ota'];

/** Per block: its own tooltip and its notes by source. */
const blockNotes = new WeakMap();

/**
 * Sets or clears one source's note on a block.
 * @param {object} block - a Blockly block
 * @param {string} source - `unused`, `pins` or `ota`
 * @param {?string} text - the note, or null to clear it
 */
const setBlockNote = (block, source, text) => {
    if (!block || typeof block.setTooltip !== 'function') return;
    let entry = blockNotes.get(block);
    if (!entry) {
        if (!text) return;
        entry = {own: block.tooltip, notes: {}};
        blockNotes.set(block, entry);
    }
    if ((entry.notes[source] || null) === (text || null)) return;
    if (text) entry.notes[source] = text;
    else delete entry.notes[source];
    const texts = NOTE_ORDER.map(name => entry.notes[name]).filter(Boolean);
    if (texts.length) {
        block.setTooltip(texts.join('\n\n'));
    } else {
        block.setTooltip(entry.own);
        blockNotes.delete(block);
    }
};

export {setBlockNote};
