/**
 * OpenBlock / MakerBlocks: the block palette search (docs/design-palette-search.md).
 *
 * The flyout renders every category's blocks in one list, so with the full toolbox shown a snapshot of its top
 * blocks is the whole palette: each entry keeps the block's type, its text (fields and the defaults of its
 * shadows), its category's name and id and its XML (defaults included). A query is matched word by word against
 * text, type and category; the matches become a toolbox with a single "Search" category that the workspace shows
 * in place of the full one until the query is cleared. Each run of matches from one category starts with a button
 * naming that category; its callback key (`searchGotoKey`) tells the workspace which category to go back to.
 * Pure functions except `snapshotPalette` and `toolboxCategories`, which read the live flyout and toolbox.
 */

const SEARCH_CATEGORY_ID = 'makerblocksSearch';
const SEARCH_COLOUR = '#4C97FF';
const SEARCH_SECONDARY_COLOUR = '#3373CC';
const GOTO_KEY_PREFIX = 'MAKERBLOCKS_SEARCH_GOTO:';

/**
 * The flyout button callback key of a search result's category heading.
 * @param {string} categoryId - the category's toolbox item id
 * @returns {string} the key the workspace registers a callback under
 */
const searchGotoKey = categoryId => `${GOTO_KEY_PREFIX}${categoryId}`;

/**
 * @param {string} text - anything
 * @returns {string} the text XML-escaped for an attribute
 */
const xmlEscape = text => String(text).replace(/[<>&'"]/g, c => ({
    '<': '&lt;', '>': '&gt;', '&': '&amp;', '\'': '&apos;', '"': '&quot;'
}[c]));

/**
 * The words of a query.
 * @param {string} query - what the user typed
 * @returns {Array<string>} lower-case words, empty for a blank query
 */
const queryWords = query => String(query || '')
    .toLowerCase()
    .split(/\s+/)
    .filter(word => word.length > 0);

/**
 * The text a block shows: its fields in order, and the fields of the blocks plugged into its inputs (the
 * shadows carry the palette defaults).
 * @param {object} block - a Blockly block
 * @returns {string} the words, space-separated
 */
const blockText = block => {
    const parts = [];
    const visit = (b, depth) => {
        if (!b || depth > 4 || !Array.isArray(b.inputList)) return;
        b.inputList.forEach(input => {
            (input.fieldRow || []).forEach(field => {
                const text = typeof field.getText === 'function' ? field.getText() : '';
                if (text) parts.push(String(text));
            });
            const target = input.connection && typeof input.connection.targetBlock === 'function' ?
                input.connection.targetBlock() : null;
            if (target) visit(target, depth + 1);
        });
    };
    visit(block, 0);
    return parts.join(' ')
        .replace(/\s+/g, ' ')
        .trim();
};

/**
 * The category name and id of every block of a toolbox, in flyout order (labels, buttons and separators skipped).
 * @param {object} ScratchBlocks - scratch-blocks
 * @param {string} toolboxXML - the full toolbox
 * @returns {Array<{type: string, category: string, categoryId: string}>} one entry per block element, in order;
 * the id is the category's `toolboxitemid` (or `id`), empty when it has neither
 */
const toolboxBlockCategories = (ScratchBlocks, toolboxXML) => {
    const out = [];
    // Blockly 12 (scratch-blocks 2) has textToDom in utils.xml only; older ones in Xml
    const xmlUtils = ScratchBlocks.utils && ScratchBlocks.utils.xml;
    const textToDom = xmlUtils && xmlUtils.textToDom ? xmlUtils.textToDom : ScratchBlocks.Xml.textToDom;
    let dom;
    try {
        dom = textToDom(toolboxXML);
    } catch (e) {
        return out;
    }
    Array.from(dom.children).forEach(category => {
        if (category.tagName.toLowerCase() !== 'category') return;
        const name = category.getAttribute('name') || '';
        const categoryId = category.getAttribute('toolboxitemid') || category.getAttribute('id') || '';
        Array.from(category.children).forEach(child => {
            if (child.tagName.toLowerCase() === 'block') {
                out.push({type: child.getAttribute('type') || '', category: name, categoryId});
            }
        });
    });
    return out;
};

/**
 * Strips the attributes a flyout block carries that a toolbox entry must not (ids, positions).
 * @param {Element} dom - a block element
 * @returns {Element} the same element
 */
const cleanBlockDom = dom => {
    dom.removeAttribute('id');
    dom.removeAttribute('x');
    dom.removeAttribute('y');
    Array.from(dom.getElementsByTagName('*')).forEach(el => el.removeAttribute('id'));
    return dom;
};

/**
 * The toolbox's categories in order, from the live toolbox.
 * @param {object} workspace - the main workspace
 * @returns {Array<{id: string, name: string}>} the named items (separators have no name)
 */
const toolboxCategories = workspace => {
    const toolbox = typeof workspace.getToolbox === 'function' ? workspace.getToolbox() : null;
    if (!toolbox || typeof toolbox.getToolboxItems !== 'function') return [];
    return toolbox.getToolboxItems()
        .filter(item => typeof item.getName === 'function')
        .map(item => ({id: item.getId(), name: item.getName()}));
};

/**
 * The flyout's blocks with their categories, read from its contents: the continuous flyout starts every category
 * with a label of its name, so a block belongs to the last such label above it. This covers the categories
 * built on the fly (Variables, My Blocks), whose blocks are in no toolbox XML. A label is taken as a category's
 * only when it names a category after the current one, so a label inside a category never moves back.
 * @param {Array<object>} contents - the flyout's items (`getType()`: label, block, sep, button; `getElement()`)
 * @param {Array<{id: string, name: string}>} categories - from `toolboxCategories`
 * @returns {Array<{block: object, category: string, categoryId: string}>} the blocks that are not shadows
 */
const flyoutBlockCategories = (contents, categories) => {
    const out = [];
    let index = -1;
    let current = {id: '', name: ''};
    contents.forEach(item => {
        const type = typeof item.getType === 'function' ? item.getType() : item.type;
        const element = typeof item.getElement === 'function' ? item.getElement() : item.element;
        if (type === 'label' && element && typeof element.getButtonText === 'function') {
            const text = element.getButtonText();
            const next = categories.findIndex((category, i) => i > index && category.name === text);
            if (next >= 0) {
                index = next;
                current = categories[next];
            }
        } else if (type === 'block' && element && !element.isShadow()) {
            out.push({block: element, category: current.name, categoryId: current.id});
        }
    });
    return out;
};

/**
 * A snapshot of the palette from the live flyout, which must be showing the full toolbox.
 * @param {object} ScratchBlocks - scratch-blocks
 * @param {object} workspace - the main workspace (its flyout holds the palette)
 * @param {string} toolboxXML - the full toolbox, for the category names when the flyout cannot give its contents
 * @returns {Array<{type: string, text: string, category: string, categoryId: string, xml: string}>} the palette
 * entries
 */
const snapshotPalette = (ScratchBlocks, workspace, toolboxXML) => {
    const flyout = workspace && typeof workspace.getFlyout === 'function' ? workspace.getFlyout() : null;
    const flyoutWorkspace = flyout && typeof flyout.getWorkspace === 'function' ? flyout.getWorkspace() : null;
    if (!flyoutWorkspace) return [];
    const entryOf = (block, category, categoryId) => {
        const dom = cleanBlockDom(ScratchBlocks.Xml.blockToDom(block));
        return {type: block.type, text: blockText(block), category, categoryId, xml: ScratchBlocks.Xml.domToText(dom)};
    };
    if (typeof flyout.getContents === 'function') {
        return flyoutBlockCategories(flyout.getContents(), toolboxCategories(workspace))
            .map(({block, category, categoryId}) => entryOf(block, category, categoryId));
    }
    const blocks = flyoutWorkspace.getTopBlocks(true).filter(block => !block.isShadow());
    const categories = toolboxBlockCategories(ScratchBlocks, toolboxXML);
    let cursor = 0;
    return blocks.map(block => {
        // The toolbox's block elements and the flyout's blocks come in the same order; walk both by type.
        let category = '';
        let categoryId = '';
        for (let i = cursor; i < categories.length; i++) {
            if (categories[i].type === block.type) {
                category = categories[i].category;
                categoryId = categories[i].categoryId;
                cursor = i + 1;
                break;
            }
        }
        return entryOf(block, category, categoryId);
    });
};

/**
 * Whether a palette entry matches every word of a query.
 * @param {{type: string, text: string, category: string}} entry - a palette entry
 * @param {Array<string>} words - from `queryWords`
 * @returns {boolean} true when every word occurs in the text, the type or the category
 */
const entryMatches = (entry, words) => {
    const haystack = `${entry.text} ${entry.type} ${entry.category}`.toLowerCase();
    return words.every(word => haystack.includes(word));
};

/**
 * The entries matching a query, in palette order.
 * @param {Array<object>} entries - from `snapshotPalette`
 * @param {string} query - what the user typed
 * @returns {Array<object>} the matches (every entry for a blank query)
 */
const matchEntries = (entries, query) => {
    const words = queryWords(query);
    if (!words.length) return entries.slice();
    return entries.filter(entry => entryMatches(entry, words));
};

/**
 * The heading of a run of matches from one category: a button that goes back to the category, or a plain label
 * when the category has no id to go to.
 * @param {{category: string, categoryId: string}} entry - the run's first entry
 * @returns {string} flyout XML
 */
const categoryHeading = entry => (entry.categoryId ?
    `<button text="${xmlEscape(`${entry.category} ›`)}" callbackKey="${xmlEscape(searchGotoKey(entry.categoryId))}">` +
        '</button>' :
    `<label text="${xmlEscape(entry.category)}"></label>`);

/**
 * The toolbox shown while a query is set: one category with the matching blocks, each run of them from one
 * category under a heading naming it, or a label when none match.
 * @param {Array<object>} entries - from `snapshotPalette`
 * @param {string} query - what the user typed
 * @param {object} [texts] - `title` (the category name) and `empty` (the label when nothing matches)
 * @returns {{xml: string, count: number, categories: Array<{id: string, name: string}>}} the toolbox XML, how many
 * blocks it holds and the categories its headings go to (one callback each, `searchGotoKey`)
 */
const searchToolboxXML = (entries, query, texts = {}) => {
    const matches = matchEntries(entries, query);
    const title = texts.title || 'Search';
    const empty = texts.empty || `No blocks match "${query}"`;
    const categories = [];
    const parts = [];
    matches.forEach((entry, i) => {
        const previous = matches[i - 1];
        const newRun = !previous || previous.category !== entry.category || previous.categoryId !== entry.categoryId;
        if (newRun && entry.category) {
            parts.push(`${categoryHeading(entry)}<sep gap="8"/>`);
            if (entry.categoryId && !categories.some(c => c.id === entry.categoryId)) {
                categories.push({id: entry.categoryId, name: entry.category});
            }
        }
        parts.push(entry.xml);
        if (i < matches.length - 1) parts.push('<sep gap="36"/>');
    });
    const body = matches.length ? parts.join('') : `<label text="${xmlEscape(empty)}"></label>`;
    const xml = `<xml style="display: none">` +
        `<category name="${xmlEscape(title)}" toolboxitemid="${SEARCH_CATEGORY_ID}" ` +
        `colour="${SEARCH_COLOUR}" secondaryColour="${SEARCH_SECONDARY_COLOUR}">${body}</category></xml>`;
    return {xml, count: matches.length, categories};
};

export {
    SEARCH_CATEGORY_ID,
    blockText,
    cleanBlockDom,
    entryMatches,
    flyoutBlockCategories,
    matchEntries,
    queryWords,
    searchGotoKey,
    searchToolboxXML,
    snapshotPalette,
    toolboxBlockCategories
};
