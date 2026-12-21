import codeReducer, {
    editCode,
    setCodeEditorValue,
    setCodePanelVisible,
    toggleLock
} from '../../../src/reducers/code';

describe('code reducer (OpenBlock / MakerBlocks)', () => {
    test('starts locked, unedited, with the code panel hidden', () => {
        const state = codeReducer(void 0, {type: 'anything'});
        expect(state.isCodeEditorLocked).toBe(true);
        expect(state.isCodeEdited).toBe(false);
        expect(state.isCodePanelVisible).toBe(false);
    });

    test('code from the blocks is not an edit; typed or loaded code is, until the editor is locked again', () => {
        let state = codeReducer(void 0, setCodeEditorValue('print(1)\n'));
        expect(state.codeEditorValue).toBe('print(1)\n');
        expect(state.isCodeEdited).toBe(false);
        state = codeReducer(state, toggleLock());
        expect(state.isCodeEditorLocked).toBe(false);
        state = codeReducer(state, editCode('print(2)\n'));
        expect(state.codeEditorValue).toBe('print(2)\n');
        expect(state.isCodeEdited).toBe(true);
        state = codeReducer(state, toggleLock());
        expect(state.isCodeEditorLocked).toBe(true);
        expect(state.isCodeEdited).toBe(false);
    });

    test('the code panel is shown and hidden', () => {
        let state = codeReducer(void 0, setCodePanelVisible(true));
        expect(state.isCodePanelVisible).toBe(true);
        state = codeReducer(state, setCodePanelVisible(0));
        expect(state.isCodePanelVisible).toBe(false);
    });
});
