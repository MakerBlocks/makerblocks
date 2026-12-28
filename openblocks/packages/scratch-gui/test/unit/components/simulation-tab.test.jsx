import React from 'react';
import {fireEvent} from '@testing-library/react';
import {EMPTY_ASSEMBLY, MODULES, buildCircuit} from '@makerblocks/simulator';

import {renderWithIntl} from '../../helpers/intl-helpers.jsx';
import {litPath} from '../../../src/components/simulation-tab/module-view.jsx';
import SimulationTab from '../../../src/components/simulation-tab/simulation-tab.jsx';

// jsdom has no WebGL: what a browser without it does
jest.mock('../../../src/lib/simulation/world-scene', () => ({
    __esModule: true,
    default: class {
        constructor () {
            throw new Error('Error creating WebGL context.');
        }
    }
}));

const world = {
    assembly: EMPTY_ASSEMBLY,
    canRedo: false,
    canUndo: false,
    moduleOf: use => MODULES[use],
    nameOf: id => id
};
const now = () => 1500;
const view = {status: 'stopped', paused: false, states: {}, text: '', error: null, floating: []};
const show = props => {
    const handlers = Object.fromEntries(['onAssembly', 'onBack', 'onChooseBoard', 'onIn3d', 'onPause', 'onRedo', 'onRun',
        'onSet', 'onSpeed', 'onStop', 'onUndo'].map(name => [name, jest.fn()]));
    return Object.assign(renderWithIntl(<SimulationTab
        boardName="DevKit"
        circuit={buildCircuit('esp32-s3-devkitc-1', null)}
        isIn3d={false}
        missing={[]}
        now={now}
        problems={[]}
        speed={1}
        supported={['DevKit', 'Other']}
        view={view}
        world={world}
        {...handlers}
        {...props}
    />), {handlers});
};

describe('the Simulation tab', () => {
    test('a board it does not know: which ones it does', () => {
        const {container, getByRole, handlers} = show({boardName: 'Watch', circuit: null});
        expect(container.textContent).toContain('Watch cannot be simulated yet');
        expect(container.textContent).toContain('DevKit, Other');
        fireEvent.click(getByRole('button'));
        expect(handlers.onChooseBoard).toHaveBeenCalledTimes(1);
    });

    test('a program that cannot run: every reason is said', () => {
        expect(show().queryByRole('alert')).toBe(null);
        const {getByRole} = show({problems: ['Servo 1 SIG is not wired', 'Two blocks use IO5']});
        expect(getByRole('alert').textContent).toBe(
            'The program cannot run yet:Servo 1 SIG is not wiredTwo blocks use IO5');
    });

    test('the button on the board is held by a pointer or a key', () => {
        const {getByRole, handlers} = show();
        const boot = getByRole('button', {name: 'BOOT'});
        fireEvent.pointerDown(boot);
        expect(handlers.onSet).toHaveBeenLastCalledWith('board/boot', {pressed: true});
        fireEvent.keyDown(boot, {key: 'a'});
        expect(handlers.onSet).toHaveBeenCalledTimes(1);
        fireEvent.keyDown(boot, {key: ' '});
        expect(handlers.onSet).toHaveBeenCalledTimes(2);
    });

    test('a held button is let go once', () => {
        const {getByRole, handlers} = show({view: Object.assign({}, view, {states: {'board/boot': {pressed: true}}})});
        const boot = getByRole('button', {name: 'BOOT'});
        expect(boot.getAttribute('aria-pressed')).toBe('true');
        fireEvent.pointerUp(boot);
        expect(handlers.onSet).toHaveBeenCalledWith('board/boot', {pressed: false});
    });

    test('run and stop, the notes and the error', () => {
        const stopped = show({isRealtimeMode: true, missing: ['radio']});
        fireEvent.click(stopped.getByTestId('simulation-run'));
        expect(stopped.handlers.onRun).toHaveBeenCalledTimes(1);
        expect(stopped.container.textContent).toContain('set the program mode to Upload');
        expect(stopped.container.textContent).toContain('radio');
        stopped.unmount();
        const running = show({view: Object.assign({}, view, {status: 'running', floating: [5]})});
        expect(running.container.textContent).toContain('IO5');
        fireEvent.click(running.getByTestId('simulation-pause'));
        expect(running.handlers.onPause).toHaveBeenCalledWith(true);
        fireEvent.click(running.getByTestId('simulation-stop'));
        expect(running.handlers.onStop).toHaveBeenCalledTimes(1);
        running.unmount();
        const failed = show({view: Object.assign({}, view, {status: 'ended', text: 'one\n', error: 'NameError'})});
        expect(failed.getByTestId('simulation-console').textContent).toBe('one\nNameError');
        expect(failed.getByTestId('simulation-status').textContent).toBe('The program stopped with an error');
    });

    test('3D is a choice; without WebGL the parts are flat, and a note says why', async () => {
        const flat = show();
        fireEvent.click(flat.getByTestId('simulation-3d'));
        expect(flat.handlers.onIn3d).toHaveBeenCalledWith(true);
        flat.unmount();
        const {container, findByText, queryByTestId} = show({isIn3d: true});
        expect(queryByTestId('simulation-world')).not.toBeNull();
        await findByText(/cannot draw in 3D/);
        expect(queryByTestId('simulation-world')).toBeNull();
        expect(queryByTestId('simulation-3d')).toBeNull();
        expect(container.querySelector('[data-device="board"]')).not.toBeNull();
    });

    test('a moved world: what is in the goal, a blocked servo, too slow a computer, and the way back', () => {
        const items = [['goal+1', 'goal.80x40x80'], ['sphere+1', 'sphere.30x30x30']].map(([id, use]) => (
            {id, use, place: {at: [0, 0, 0], turn: [0, 0, 0, 1]}}));
        const servo = {id: 'servo-1', module: 'servo', name: 'Servo 1', is: 'servo', settings: {}, pins: {}};
        const circuit = Object.assign(buildCircuit('esp32-s3-devkitc-1', null), {devices: [servo]});
        const moved = {
            poses: {},
            turnings: {'servo-1': {angle: 41.7, load: 1, isBlocked: true}},
            goals: {'goal+1': ['sphere+1']},
            rate: 0.6
        };
        const props = {
            circuit,
            view: Object.assign({}, view, {status: 'running', world: moved}),
            world: Object.assign({}, world, {assembly: {version: 1, items}})
        };
        const flat = show(props);
        expect(flat.container.querySelector('[data-device="servo-1"]').textContent).toContain('42°Blocked');
        expect(flat.getByTestId('simulation-rate').textContent).toContain('60%');
        expect(flat.queryByTestId('simulation-back')).toBeNull();
        flat.unmount();
        const over = show(Object.assign({}, props, {
            isIn3d: true,
            view: Object.assign({}, view, {status: 'ended', world: moved})
        }));
        expect(over.getByTestId('simulation-goals').textContent).toBe('In goal+1: sphere+1');
        fireEvent.click(over.getByTestId('simulation-back'));
        expect(over.handlers.onBack).toHaveBeenCalledTimes(1);
    });

    test('a board seen from the front: what is not seen there has a control of its own', () => {
        const states = {
            'board/leg-front-left': {from: 90, to: 45, since: 0, speed: 600},
            'board/screen': {on: true, pixels: new Uint8Array(1024).fill(1), contrast: 255}
        };
        const {container, getByLabelText, handlers} = show({
            circuit: buildCircuit('spotpear-s3-ai-dog', null),
            view: Object.assign({}, view, {states})
        });
        const cards = Array.from(container.querySelectorAll('[data-device]')).map(card => card.dataset.device);
        expect(cards).toEqual(['board', 'board/leg-front-left', 'board/leg-front-right', 'board/leg-back-left',
            'board/leg-back-right', 'board/status-light', 'board/lamp', 'board/battery']);
        const card = id => container.querySelector(`[data-device="${id}"]`);
        expect(card('board').querySelector('[data-testid="simulated-screen"]')).not.toBeNull();
        expect(card('board').querySelectorAll('polygon').length).toBeGreaterThan(20);
        expect(card('board/leg-front-left').textContent).toBe('Front left leg45°');
        expect(card('board/leg-front-left').querySelector('[data-angle="45"]')).not.toBeNull();
        expect(card('board/battery').textContent).toBe('Battery3.90 V');
        fireEvent.change(getByLabelText('Voltage of Battery'), {target: {value: '3.3'}});
        expect(handlers.onSet).toHaveBeenLastCalledWith('board/battery', {volts: 3.3});
    });

    test('a screen’s lit pixels become runs', () => {
        const pixels = new Uint8Array(16);
        pixels.set([1, 1, 0, 2], 0);
        pixels[15] = 128;
        expect(litPath(pixels, 8, false)).toBe('M0 0.5h2M3 1.5h1M7 15.5h1');
        expect(litPath(new Uint8Array(8), 8, true)).toHaveLength(8 * 'M0 0.5h8'.length);
    });
});
