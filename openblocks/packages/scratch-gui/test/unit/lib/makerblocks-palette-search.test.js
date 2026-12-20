/**
 * OpenBlock / MakerBlocks: the block palette search (docs/design-palette-search.md), pure parts.
 */
import {
    blockText,
    entryMatches,
    matchEntries,
    queryWords,
    searchGotoKey,
    searchToolboxXML,
    snapshotPalette,
    toolboxBlockCategories
} from '../../../src/lib/makerblocks-palette-search';

const field = text => ({getText: () => text});
const input = (fields, target = null) => ({fieldRow: fields, connection: target ? {targetBlock: () => target} : null});
const block = (type, inputs, shadow = false) => ({type, inputList: inputs, isShadow: () => shadow});

const ENTRIES = [
    {type: 'makerblocks_display_drawPixel', text: 'draw pixel x: 10 y: 10 in', category: 'Display', categoryId: 'makerblocks_display', xml: '<block type="makerblocks_display_drawPixel"/>'},
    {type: 'makerblocks_display_drawLine', text: 'draw line from x: 10 y: 10 to x: 50 y: 50', category: 'Display', categoryId: 'makerblocks_display', xml: '<block type="makerblocks_display_drawLine"/>'},
    {type: 'motion_movesteps', text: 'move 10 steps', category: 'Motion', categoryId: 'motion', xml: '<block type="motion_movesteps"/>'},
    {type: 'makerblocks_sound_playTone', text: 'play tone 440 Hz for 200 ms', category: 'Sound', categoryId: 'makerblocks_sound', xml: '<block type="makerblocks_sound_playTone"/>'}
];

describe('queryWords and matching', () => {
    test('a query is split into lower-case words; blank queries have none', () => {
        expect(queryWords('  Draw  PIXEL ')).toEqual(['draw', 'pixel']);
        expect(queryWords('')).toEqual([]);
        expect(queryWords(null)).toEqual([]);
    });
    test('every word must occur in the text, the type or the category', () => {
        expect(entryMatches(ENTRIES[0], ['pixel'])).toBe(true);
        expect(entryMatches(ENTRIES[0], ['draw', 'pix'])).toBe(true);
        expect(entryMatches(ENTRIES[0], ['display'])).toBe(true); // the category
        expect(entryMatches(ENTRIES[0], ['drawpixel'])).toBe(true); // the type
        expect(entryMatches(ENTRIES[0], ['pixel', 'line'])).toBe(false);
    });
    test('matchEntries keeps palette order and returns everything for a blank query', () => {
        expect(matchEntries(ENTRIES, 'draw').map(e => e.type)).toEqual(['makerblocks_display_drawPixel', 'makerblocks_display_drawLine']);
        expect(matchEntries(ENTRIES, '10').map(e => e.type)).toEqual(['makerblocks_display_drawPixel', 'makerblocks_display_drawLine', 'motion_movesteps']);
        expect(matchEntries(ENTRIES, '   ')).toHaveLength(4);
        expect(matchEntries(ENTRIES, 'nothing here')).toEqual([]);
    });
});

describe('blockText', () => {
    test('joins the fields of the block and of the blocks plugged into its inputs (the shadows)', () => {
        const shadow = block('math_number', [input([field('10')])], true);
        const b = block('makerblocks_display_drawPixel', [input([field('draw pixel x:')], shadow), input([field('y:')], shadow), input([field('in')])]);
        expect(blockText(b)).toBe('draw pixel x: 10 y: 10 in');
    });
    test('tolerates blocks without inputs or fields without text', () => {
        expect(blockText({type: 'x'})).toBe('');
        expect(blockText(block('x', [input([{}, field('')])]))).toBe('');
    });
});

describe('searchToolboxXML', () => {
    test('one Search category with the matching blocks, separated, and the count', () => {
        const {xml, count} = searchToolboxXML(ENTRIES, 'draw');
        expect(count).toBe(2);
        expect(xml).toContain('<category name="Search" toolboxitemid="makerblocksSearch"');
        expect(xml).toContain('<block type="makerblocks_display_drawPixel"/><sep gap="36"/><block type="makerblocks_display_drawLine"/>');
        expect(xml).not.toContain('motion_movesteps');
    });
    test('each run of matches from one category starts with a button naming it, which goes to that category', () => {
        const {xml, categories} = searchToolboxXML(ENTRIES, '10');
        const heading = (name, id) => `<button text="${name} ›" callbackKey="${searchGotoKey(id)}"></button>`;
        expect(xml).toContain(`${heading('Display', 'makerblocks_display')}<sep gap="8"/>` +
            '<block type="makerblocks_display_drawPixel"/><sep gap="36"/><block type="makerblocks_display_drawLine"/>' +
            `<sep gap="36"/>${heading('Motion', 'motion')}<sep gap="8"/><block type="motion_movesteps"/>`);
        expect(xml.match(/<button /g)).toHaveLength(2);
        expect(categories).toEqual([{id: 'makerblocks_display', name: 'Display'}, {id: 'motion', name: 'Motion'}]);
    });
    test('a category without an id is named by a label (nothing to go to); names and keys are escaped', () => {
        const entries = [
            {type: 'a', text: 'a', category: 'Odd', categoryId: '', xml: '<block type="a"/>'},
            {type: 'b', text: 'b', category: 'R&D "x"', categoryId: 'r&d', xml: '<block type="b"/>'}
        ];
        const {xml, categories} = searchToolboxXML(entries, ' ', {});
        expect(xml).toContain('<label text="Odd"></label>');
        expect(xml).toContain('<button text="R&amp;D &quot;x&quot; ›" callbackKey="MAKERBLOCKS_SEARCH_GOTO:r&amp;d">');
        expect(categories).toEqual([{id: 'r&d', name: 'R&D "x"'}]);
    });
    test('searchGotoKey is one callback key per category id', () => {
        expect(searchGotoKey('motion')).toBe('MAKERBLOCKS_SEARCH_GOTO:motion');
        expect(searchGotoKey('motion')).not.toBe(searchGotoKey('looks'));
    });
    test('a label instead of blocks when nothing matches, with the query escaped', () => {
        const {xml, count} = searchToolboxXML(ENTRIES, 'a<b', {empty: 'No blocks match "a<b"'});
        expect(count).toBe(0);
        expect(xml).toContain('<label text="No blocks match &quot;a&lt;b&quot;"></label>');
    });
});

describe('the toolbox and the flyout', () => {
    const ScratchBlocks = {
        Xml: {
            textToDom: text => new DOMParser().parseFromString(text, 'text/xml').documentElement,
            blockToDom: b => {
                const el = document.createElementNS('http://www.w3.org/1999/xhtml', 'block');
                el.setAttribute('type', b.type);
                el.setAttribute('id', 'flyout-id');
                el.setAttribute('x', '5');
                return el;
            },
            domToText: el => el.outerHTML
        }
    };
    const toolbox = '<xml><category name="Display" toolboxitemid="disp"><block type="a"/><sep gap="36"/><block type="b"/></category>' +
        '<category name="Sound" id="snd"><label text="hi"/><block type="c"/></category></xml>';
    test('toolboxBlockCategories lists the block elements with their category name and id, in order', () => {
        expect(toolboxBlockCategories(ScratchBlocks, toolbox)).toEqual([
            {type: 'a', category: 'Display', categoryId: 'disp'},
            {type: 'b', category: 'Display', categoryId: 'disp'},
            {type: 'c', category: 'Sound', categoryId: 'snd'}
        ]);
        expect(toolboxBlockCategories(ScratchBlocks, '<nonsense')).toEqual([]);
    });
    test('snapshotPalette reads the flyout blocks, names their categories and drops flyout ids', () => {
        const blocks = [block('a', [input([field('A')])]), block('sh', [], true), block('c', [input([field('C')])])];
        const workspace = {getFlyout: () => ({getWorkspace: () => ({getTopBlocks: () => blocks})})};
        const entries = snapshotPalette(ScratchBlocks, workspace, toolbox);
        expect(entries.map(e => [e.type, e.text, e.category, e.categoryId])).toEqual([
            ['a', 'A', 'Display', 'disp'], ['c', 'C', 'Sound', 'snd']
        ]);
        expect(entries[0].xml).toBe('<block type="a"></block>');
        expect(snapshotPalette(ScratchBlocks, {}, toolbox)).toEqual([]);
    });
    test('the toolbox XML is parsed with Blockly.utils.xml where Blockly.Xml no longer has textToDom', () => {
        const blockly12 = {utils: {xml: {textToDom: ScratchBlocks.Xml.textToDom}}, Xml: {}};
        expect(toolboxBlockCategories(blockly12, toolbox).map(c => c.categoryId)).toEqual(['disp', 'disp', 'snd']);
    });
    test('with the flyout\'s contents, each block takes the category of the toolbox name label above it', () => {
        // the continuous flyout: every category starts with a label of its name; Variables is built on the fly
        // (its blocks are in no toolbox XML), and a label inside a category that names no category is skipped
        const label = text => ({getType: () => 'label', getElement: () => ({getButtonText: () => text})});
        const item = b => ({getType: () => 'block', getElement: () => b});
        const a = block('a', [input([field('A')])]);
        const v = block('data_setvariableto', [input([field('set')])]);
        const c = block('c', [input([field('C')])]);
        const contents = [label('Display'), item(a), label('Variables'), item(v), label('Display'), item(c),
            {getType: () => 'sep', getElement: () => null}, item(block('sh', [], true))];
        const items = [
            {getId: () => 'disp', getName: () => 'Display'}, {getId: () => 'sep-1'},
            {getId: () => 'variables', getName: () => 'Variables'}, {getId: () => 'snd', getName: () => 'Sound'}
        ];
        const workspace = {
            getToolbox: () => ({getToolboxItems: () => items}),
            getFlyout: () => ({getContents: () => contents, getWorkspace: () => ({getTopBlocks: () => []})})
        };
        const entries = snapshotPalette(ScratchBlocks, workspace, '<xml/>');
        expect(entries.map(e => [e.type, e.category, e.categoryId])).toEqual([
            ['a', 'Display', 'disp'], ['data_setvariableto', 'Variables', 'variables'], ['c', 'Variables', 'variables']
        ]);
    });
});
