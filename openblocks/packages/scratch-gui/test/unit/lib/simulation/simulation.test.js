import {NATIVE_ABI} from '@makerblocks/simulator';

import simulationFiles from '../../../../src/lib/simulation/simulation-files';
import {viewAfter} from '../../../../src/lib/simulation/use-simulation';

// starts a Web Worker by its address, which only webpack knows
jest.mock('../../../../src/lib/simulation/simulator', () => ({__esModule: true, default: jest.fn()}));

const stopped = {status: 'starting', paused: false, states: {a: {pressed: false}}, text: '', error: null, floating: [], drawn: {}};

describe('the simulator’s page side', () => {
    test('a driver goes into /lib; one without a text cannot run', () => {
        expect(simulationFiles([
            {path: '/lib/servo.py', module: 'servo', text: 'x = 1'},
            {path: '/lib/radio.mpy', module: 'radio', bytes: new Uint8Array(4)},
            {path: '/lib/late.py', module: 'late', error: 'not fetched'}
        ], new Map())).toEqual({files: {'lib/servo.py': 'x = 1'}, natives: {}, missing: ['radio', 'late'], outdated: []});
    });

    test('a data file goes along as bytes', () => {
        const bytes = new Uint8Array([1, 2]);
        expect(simulationFiles([{path: '/lib/chip.bin', module: 'chip.bin', bytes, isData: true}], new Map()))
            .toEqual({files: {'lib/chip.bin': bytes}, natives: {}, missing: [], outdated: []});
    });

    test('the machine code of the sound pack is part of the simulator', () => {
        expect(simulationFiles([
            {path: '/lib/streams.py', module: 'streams', text: 'x'},
            {path: '/lib/makerblocks_dsp.mpy', module: 'makerblocks_dsp', bytes: new Uint8Array(4)},
            {path: '/lib/makerblocks_mp3.mpy', module: 'makerblocks_mp3', error: 'not fetched'}
        ], new Map()).missing).toEqual([]);
    });

    test('an extension’s C++ runs as it was built for the simulator; without that the extension is named', () => {
        const wasm = new Uint8Array(4);
        const functions = [{python: 'ir_code'}];
        const packOf = (name, simulated) => ({nativeBlocks: ['a'], pack: {name}, simulated});
        const packs = new Map([
            ['pybit', packOf('Pybit', {abi: NATIVE_ABI, calls: {}, modules: [{module: 'pybit_infrared', wasm, functions}]})],
            ['before', packOf('Before', null)],
            ['old', packOf('Old', {abi: NATIVE_ABI - 1, calls: {}, modules: []})],
            ['plain', {nativeBlocks: [], pack: {name: 'Plain'}, simulated: null}]
        ]);
        expect(simulationFiles([
            {path: '/lib/mc_pybit.py', module: 'mc_pybit', pack: 'pybit', text: 'x'},
            {path: '/lib/pybit_infrared.mpy', module: 'pybit_infrared', pack: 'pybit', bytes: new Uint8Array(4)},
            {path: '/lib/a.py', module: 'a', pack: 'before', text: 'a'},
            {path: '/lib/b.py', module: 'b', pack: 'old', text: 'b'},
            {path: '/lib/c.py', module: 'c', pack: 'plain', text: 'c'}
        ], packs)).toEqual({
            files: {'lib/mc_pybit.py': 'x', 'lib/a.py': 'a', 'lib/b.py': 'b', 'lib/c.py': 'c'},
            natives: {pybit_infrared: {wasm, functions}}, // eslint-disable-line camelcase
            missing: [],
            outdated: ['Before', 'Old']
        });
    });

    test('messages add up, and the end of a long output is kept', () => {
        const view = viewAfter(stopped, [
            {is: 'running'},
            {is: 'states', states: {b: {on: true}}},
            {is: 'print', text: 'a'.repeat(40000)},
            {is: 'print', text: 'end'},
            {is: 'floating', gpio: 5}
        ]);
        expect(view).toMatchObject({
            status: 'running',
            error: null,
            floating: [5],
            states: {a: {pressed: false}, b: {on: true}}
        });
        expect(view.text).toHaveLength(32768);
        expect(view.text.endsWith('aaend')).toBe(true);
        expect(viewAfter(view, [{is: 'ended', error: 'Oops', reset: false}])).toMatchObject({status: 'ended', error: 'Oops'});
        expect(viewAfter(view, [{is: 'ended', error: null, reset: true}]).status).toBe('reset');
        expect(stopped.states).toEqual({a: {pressed: false}});
        const world = {is: 'world', poses: {}, turnings: {}, goals: {}, drawn: {}, rate: 1};
        expect(viewAfter(view, [world, {is: 'ended', error: null, reset: false}]).world).toBe(world);
    });

    test('a pen’s line grows with what it draws, and its start is dropped when it is very long', () => {
        const drew = drawn => ({is: 'world', poses: {}, turnings: {}, goals: {}, drawn, rate: 1});
        const first = viewAfter(stopped, [drew({'pen+1': [[0, 1, 0], [5, 1, 0]]})]);
        const second = viewAfter(first, [drew({}), drew({'pen+1': [[9, 1, 0]], 'pen+2': [[1, 1, 1]]})]);
        expect(second.drawn).toEqual({'pen+1': [[0, 1, 0], [5, 1, 0], [9, 1, 0]], 'pen+2': [[1, 1, 1]]});
        expect(first.drawn['pen+1']).toHaveLength(2);
        const long = viewAfter(second, [drew({'pen+1': new Array(9000).fill([2, 1, 0])})]);
        expect(long.drawn['pen+1']).toHaveLength(8000);
        expect(long.drawn['pen+1'][0]).toEqual([2, 1, 0]);
    });
});
