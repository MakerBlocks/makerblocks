import {EMPTY_ASSEMBLY} from '@makerblocks/simulator';
import reducer, {
    assemblyInitialState,
    changeAssembly,
    changeKeys,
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
        expect(loaded).toEqual({assembly: EMPTY_ASSEMBLY, past: [], future: [], keys: {}, source: 'project'});
    });

    test('an edit is one undo step; undo and redo walk the history', () => {
        const [a, b, c] = [assembly(1), assembly(2), assembly(3)];
        let state = reducer(reducer(assemblyInitialState, loadAssembly(a)), changeAssembly(b));
        expect(reducer(state, changeAssembly(b))).toBe(state);
        state = reducer(reducer(state, changeAssembly(c)), undoAssembly());
        expect(state).toEqual({assembly: b, past: [a], future: [c], keys: {}, source: 'user'});
        state = reducer(state, redoAssembly());
        expect(state).toMatchObject({assembly: c, past: [a, b], future: []});
        expect(reducer(state, redoAssembly())).toBe(state);
        expect(reducer(assemblyInitialState, undoAssembly())).toBe(assemblyInitialState);
    });

    test('the keys of the parts come with the project, and are no step to undo', () => {
        const [a, b] = [assembly(1), assembly(2)];
        const saved = {'board/k1': 'KeyQ', 'board/k2': null, 'x': 'Enter', 'y': 7};
        let state = reducer(assemblyInitialState, loadAssembly(a, saved));
        expect(state).toMatchObject({assembly: a, keys: {'board/k1': 'KeyQ', 'board/k2': null}, source: 'project'});
        expect(Object.keys(state.keys)).toHaveLength(2);
        state = reducer(reducer(state, changeAssembly(b)), changeKeys({'board/k1': 'KeyW'}));
        expect(state).toMatchObject({past: [a], source: 'user'});
        expect(reducer(state, undoAssembly())).toMatchObject({assembly: a, keys: {'board/k1': 'KeyW'}});
    });
});
