/**
 * OpenBlock / MakerBlocks: notes shown in a block's tooltip in place of its own, from more than one source: why it
 * is greyed out (lib/wiring/part-sync-controller.js), its pin problems (lib/makerblocks-pin-plan.js), what it
 * does to programming without the cable (lib/ota-advice.js), that only the stage has it (lib/code-generator.js) and
 * what it may not do in the simulation (lib/makerblocks-badges.js). Each source sets or clears its own note; the
 * tooltip shows the notes in a fixed order, and the block's own tooltip comes back once it has none. The note about the
 * simulation does not take its place: it follows it.
 */

/** The sources, in the order their notes are shown. */
const NOTE_ORDER = ['unused', 'pins', 'ota', 'stage', 'simulation'];

/** Per block: its own tooltip and its notes by source. */
const blockNotes = new WeakMap();

/**
 * Sets or clears one source's note on a block.
 * @param {object} block - a Blockly block
 * @param {string} source - one of `NOTE_ORDER`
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
    if (texts.length === 1 && entry.notes.simulation) {
        const {own, notes} = entry;
        block.setTooltip(() => [typeof own === 'function' ? own() : own, notes.simulation]
            .filter(part => typeof part === 'string' && part)
            .join('\n\n'));
    } else if (texts.length) {
        block.setTooltip(texts.join('\n\n'));
    } else {
        block.setTooltip(entry.own);
        blockNotes.delete(block);
    }
};

export {setBlockNote};
