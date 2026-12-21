/**
 * OpenBlock / MakerBlocks: whether the code panel (the Python editor and the board's console) shows in upload
 * mode. It is hidden until the person shows it with the code button next to the program mode switch; the browser
 * remembers the choice.
 */

const STORAGE_KEY = 'makerblocks.codePanel';

/**
 * @param {?Storage} storage - where the choice is kept (localStorage), null where there is none
 * @returns {boolean} whether the code panel was last shown
 */
const loadCodePanelVisible = (storage = typeof localStorage === 'undefined' ? null : localStorage) => {
    try {
        return Boolean(storage) && storage.getItem(STORAGE_KEY) === 'shown';
    } catch (e) {
        return false; // storage refused (private mode, blocked cookies)
    }
};

/**
 * @param {boolean} visible - whether the code panel shows
 * @param {?Storage} storage - where the choice is kept (localStorage), null where there is none
 */
const saveCodePanelVisible = (visible, storage = typeof localStorage === 'undefined' ? null : localStorage) => {
    try {
        if (storage) storage.setItem(STORAGE_KEY, visible ? 'shown' : 'hidden');
    } catch (e) {
        // storage refused: the choice lasts for this page only
    }
};

export {
    STORAGE_KEY,
    loadCodePanelVisible,
    saveCodePanelVisible
};
