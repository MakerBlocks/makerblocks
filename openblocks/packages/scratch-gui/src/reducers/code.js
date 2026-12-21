import {loadCodePanelVisible} from '../lib/makerblocks-code-panel';

const UPDATE_CODE = 'scratch-gui/code/UPDATE_CODE';
const EDIT_CODE = 'scratch-gui/code/EDIT_CODE';
const TOGGLE_LOCK = 'scratch-gui/code/TOGGLE_LOCK';
const SET_CODE_PANEL_VISIBLE = 'scratch-gui/code/SET_CODE_PANEL_VISIBLE';

const initialState = {
    codeEditorValue: '',
    isCodeEditorLocked: true,
    // OpenBlock / MakerBlocks: the code was typed or loaded from a file since the editor was unlocked; locking
    // it again replaces that with the code made from the blocks
    isCodeEdited: false,
    // OpenBlock / MakerBlocks: the code panel shows in upload mode (lib/makerblocks-code-panel.js)
    isCodePanelVisible: loadCodePanelVisible()
};

const reducer = function (state, action) {
    if (typeof state === 'undefined') state = initialState;
    switch (action.type) {
    case UPDATE_CODE:
        return Object.assign({}, state, {
            codeEditorValue: action.value
        });
    case EDIT_CODE:
        return Object.assign({}, state, {
            codeEditorValue: action.value,
            isCodeEdited: true
        });
    case TOGGLE_LOCK:
        return Object.assign({}, state, {
            isCodeEditorLocked: !state.isCodeEditorLocked,
            isCodeEdited: false
        });
    case SET_CODE_PANEL_VISIBLE:
        return Object.assign({}, state, {
            isCodePanelVisible: action.visible
        });
    default:
        return state;
    }
};

/**
 * @param {string} value - the code made from the blocks
 * @returns {object} the action
 */
const setCodeEditorValue = value => ({
    type: UPDATE_CODE,
    value: value
});

/**
 * OpenBlock / MakerBlocks: code the person typed into the unlocked editor or loaded from a file.
 * @param {string} value - the code
 * @returns {object} the action
 */
const editCode = value => ({
    type: EDIT_CODE,
    value: value
});

const toggleLock = () => ({
    type: TOGGLE_LOCK
});

/**
 * OpenBlock / MakerBlocks: show or hide the code panel in upload mode.
 * @param {boolean} visible - whether it shows
 * @returns {object} the action
 */
const setCodePanelVisible = visible => ({
    type: SET_CODE_PANEL_VISIBLE,
    visible: Boolean(visible)
});

export {
    reducer as default,
    initialState as codeInitialState,
    editCode,
    setCodeEditorValue,
    setCodePanelVisible,
    toggleLock
};
