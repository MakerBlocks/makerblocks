import {EMPTY_ASSEMBLY} from '@makerblocks/simulator';
import reducer, {
    assemblyInitialState,
    changeAssembly,
    loadAssembly,
    redoAssembly,
    undoAssembly
} from '../../../src/reducers/assembly';

const assembly = n => ({version: 1, items: [{id: `ball+${n}`, use: 'ball', place: {at: [n, 0, 0], turn: [0, 0, 0, 1]}}]});

describe('assembly reducer', () => {
    test('starts empty; a project without one empties it', () => {
        const state = reducer(undefined, {type: 'init'}); // eslint-disable-line no-undefined
        expect(state).toEqual(assemblyInitialState);
        const loaded = reducer(reducer(state, changeAssembly(assembly(1))), loadAssembly(null));
        expect(loaded).toEqual({assembly: EMPTY_ASSEMBLY, past: [], future: [], source: 'project'});
    });

    test('an edit is one undo step; undo and redo walk the history', () => {
        const [a, b, c] = [assembly(1), assembly(2), assembly(3)];
        let state = reducer(reducer(assemblyInitialState, loadAssembly(a)), changeAssembly(b));
        expect(reducer(state, changeAssembly(b))).toBe(state);
        state = reducer(reducer(state, changeAssembly(c)), undoAssembly());
        expect(state).toEqual({assembly: b, past: [a], future: [c], source: 'user'});
        state = reducer(state, redoAssembly());
        expect(state).toMatchObject({assembly: c, past: [a, b], future: []});
        expect(reducer(state, redoAssembly())).toBe(state);
        expect(reducer(assemblyInitialState, undoAssembly())).toBe(assemblyInitialState);
    });
});
