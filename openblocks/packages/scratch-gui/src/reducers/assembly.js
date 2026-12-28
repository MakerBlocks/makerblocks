/**
 * OpenBlock / MakerBlocks: where the parts of the Simulation tab's 3D view sit and what is built around them, with its
 * undo history. `source` says where it came from, so the tab hands only the user's edits to the VM.
 */
import {EMPTY_ASSEMBLY} from '@makerblocks/simulator';

const LOAD = 'scratch-gui/assembly/LOAD';
const CHANGE = 'scratch-gui/assembly/CHANGE';
const UNDO = 'scratch-gui/assembly/UNDO';
const REDO = 'scratch-gui/assembly/REDO';

const HISTORY_LIMIT = 100;

const initialState = {
    assembly: EMPTY_ASSEMBLY,
    past: [],
    future: [],
    source: 'project'
};

const reducer = function (state, action) {
    if (typeof state === 'undefined') state = initialState;
    switch (action.type) {
    case LOAD:
        return {assembly: action.assembly || EMPTY_ASSEMBLY, past: [], future: [], source: 'project'};
    case CHANGE:
        if (action.assembly === state.assembly) return state;
        return {
            assembly: action.assembly,
            past: [...state.past, state.assembly].slice(-HISTORY_LIMIT),
            future: [],
            source: 'user'
        };
    case UNDO:
        if (!state.past.length) return state;
        return {
            assembly: state.past[state.past.length - 1],
            past: state.past.slice(0, -1),
            future: [state.assembly, ...state.future],
            source: 'user'
        };
    case REDO:
        if (!state.future.length) return state;
        return {
            assembly: state.future[0],
            past: [...state.past, state.assembly],
            future: state.future.slice(1),
            source: 'user'
        };
    default:
        return state;
    }
};

/**
 * A project brought its assembly, or none.
 * @param {?object} assembly - the assembly, or null
 * @returns {object} the action
 */
const loadAssembly = assembly => ({type: LOAD, assembly});

/**
 * The user moved or built something: one undo step.
 * @param {object} assembly - the edited assembly
 * @returns {object} the action
 */
const changeAssembly = assembly => ({type: CHANGE, assembly});

const undoAssembly = () => ({type: UNDO});
const redoAssembly = () => ({type: REDO});

export {
    reducer as default,
    initialState as assemblyInitialState,
    changeAssembly,
    loadAssembly,
    redoAssembly,
    undoAssembly
};
