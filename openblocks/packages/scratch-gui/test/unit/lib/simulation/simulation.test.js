import simulationFiles from '../../../../src/lib/simulation/simulation-files';
import {viewAfter} from '../../../../src/lib/simulation/use-simulation';

// starts a Web Worker by its address, which only webpack knows
jest.mock('../../../../src/lib/simulation/simulator', () => ({__esModule: true, default: jest.fn()}));

const stopped = {status: 'starting', paused: false, states: {a: {pressed: false}}, text: '', error: null, floating: []};

describe('the simulator’s page side', () => {
    test('a driver goes into /lib; one without a text cannot run', () => {
        expect(simulationFiles([
            {path: '/lib/servo.py', module: 'servo', text: 'x = 1'},
            {path: '/lib/radio.mpy', module: 'radio', bytes: new Uint8Array(4)},
            {path: '/lib/late.py', module: 'late', error: 'not fetched'}
        ])).toEqual({files: {'lib/servo.py': 'x = 1'}, missing: ['radio', 'late']});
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
        const world = {is: 'world', poses: {}, turnings: {}, goals: {}, rate: 1};
        expect(viewAfter(view, [world, {is: 'ended', error: null, reset: false}]).world).toBe(world);
    });
});
