import React from 'react';
import {fireEvent} from '@testing-library/react';
import {EMPTY_ASSEMBLY, MODULES, buildCircuit, stateAtRest} from '@makerblocks/simulator';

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
const view = {status: 'stopped', paused: false, states: {}, text: '', error: null, floating: [], drawn: {}};
const show = props => {
    const handlers = Object.fromEntries(['onAssembly', 'onBack', 'onChooseBoard', 'onFeed', 'onIn3d', 'onKeys', 'onPause', 'onRedo',
        'onRun', 'onSet', 'onSpeed', 'onStop', 'onUndo'].map(name => [name, jest.fn()]));
    return Object.assign(renderWithIntl(<SimulationTab
        boardName="DevKit"
        camera="off"
        circuit={buildCircuit('esp32-s3-devkitc-1', null)}
        doubts={[]}
        eyes={{hasFile: () => false, paint: () => Promise.resolve(false), watch: () => () => {}}}
        isIn3d={false}
        keys={{}}
        microphone="off"
        missing={[]}
        now={now}
        outdated={[]}
        problems={[]}
        sound={{isMuted: false, onMute: jest.fn(), samplesOf: () => null}}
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

    test('a screen that stays dark: why, once it is sure', () => {
        const circuit = Object.assign(buildCircuit('esp32-s3-devkitc-1', null), {
            devices: [{
                id: 'oled-1',
                is: 'ssd1306',
                module: 'ssd1306',
                name: 'OLED 1',
                pins: {SDA: {gpio: 9, ohms: 0}, SCL: {gpio: 8, ohms: 0}},
                settings: {width: 128, address: 0x3c}
            }]
        });
        const noteFor = (state, status) => {
            const {queryByTestId, unmount} = show({
                circuit,
                view: Object.assign({}, view, {states: {'oled-1': state}, status})
            });
            const note = queryByTestId('simulation-circuit-note');
            const text = note && note.textContent;
            unmount();
            return text;
        };
        expect(noteFor({on: false, why: 'swapped'}, 'running')).toBe(
            'OLED 1 stays dark: SDA and SCL are the wrong way round.');
        expect(noteFor({on: false, why: 'address'}, 'running')).toContain('its address is 0x3C');
        expect(noteFor({on: false, why: 'pins'}, 'ended')).toContain('other pins than SDA IO9 and SCL IO8');
        expect(noteFor({on: false, why: 'idle'}, 'running')).toBe(null);
        expect(noteFor({on: false, why: 'idle'}, 'ended')).toContain('the program does not switch it on');
        expect(noteFor({on: true, why: null}, 'running')).toBe(null);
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
        expect(stopped.queryByTestId('simulation-doubts')).toBeNull();
        stopped.unmount();
        const doubtful = show({doubts: [{names: ['spawn', 'shut'], sentence: 'May not work.'}]});
        expect(doubtful.getByTestId('simulation-doubts').textContent).toContain('spawn, shut – May not work.');
        doubtful.unmount();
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

    test('a microphone: what it hears, a clap, why it hears nothing, and the sign of the real one', () => {
        const wires = {SCK: 'IO5', WS: 'IO4', SD: 'IO6'};
        const pins = Object.fromEntries(Object.entries(wires).map(([pin, pad]) =>
            [pin, {gpio: Number(pad.slice(2)), ohms: 0}]));
        const circuit = Object.assign(buildCircuit('esp32-s3-devkitc-1', null), {
            devices: [{id: 'm', module: 'inmp441', name: 'Mic', is: 'microphone', settings: {}, pins}]
        });
        const heard = state => Object.assign({}, view, {status: 'running', states: {m: state}});
        const {getByTestId, queryByTestId, handlers, unmount} = show({
            circuit, view: heard({source: 'tone', level: 40, why: 'idle'})
        });
        expect(getByTestId('simulation-level').getAttribute('value')).toBe('40');
        expect(queryByTestId('simulation-circuit-note')).toBeNull();
        fireEvent.click(getByTestId('simulation-clap'));
        expect(handlers.onFeed).toHaveBeenCalledWith('m', {clap: true});
        expect(getByTestId('simulation-hears').value).toBe('tone');
        fireEvent.change(getByTestId('simulation-hears'), {target: {value: 'live'}});
        expect(handlers.onSet).toHaveBeenCalledWith('m', {source: 'live'});
        unmount();
        const note = props => {
            const shown = show(Object.assign({circuit}, props));
            const text = shown.queryAllByTestId('simulation-circuit-note').map(({textContent}) => textContent);
            shown.unmount();
            return text;
        };
        expect(note({view: heard({source: 'tone', why: 'pins'})})).toEqual([
            'Mic hears nothing: the program uses other pins than SCK IO5, WS IO4 and SD IO6.'
        ]);
        expect(note({view: heard({source: 'live', why: null}), microphone: 'on'})[0]).toMatch(/^Your microphone is on/);
        expect(note({microphone: 'on', speed: 2})[1]).toBe('Your microphone is heard at the speed 1× only.');
    });

    test('a camera: where its picture comes from, and frames for faces and hands', () => {
        const camera = {id: 'cam', is: 'camera', module: 'raspberry-pi-camera', name: 'Cam', settings: {version: '2'}};
        const circuit = Object.assign(buildCircuit('esp32-s3-devkitc-1', null), {devices: [camera]});
        const {getByTestId, handlers, unmount} = show({circuit});
        const said = () => handlers.onSet.mock.calls[handlers.onSet.mock.calls.length - 1];
        fireEvent.change(getByTestId('simulation-sees'), {target: {value: 'video'}});
        expect(said()).toEqual(['cam', {source: 'video'}]);
        fireEvent.click(getByTestId('simulation-add-hand'));
        const [, {marks: [hand]}] = said();
        expect(hand).toMatchObject({is: 'hand', gesture: '1', x: 0.5, y: 0.5, height: 0.4});
        unmount();

        const face = {is: 'face', x: 0.99, y: 0.5, width: 0.2, height: 0.4};
        const withMarks = show({
            circuit, view: Object.assign({}, view, {states: {cam: {source: 'world', marks: [face, hand]}}})
        });
        const {getAllByTestId} = withMarks;
        const told = () => withMarks.handlers.onSet.mock.calls.pop()[1].marks;
        const [first, second] = getAllByTestId('simulation-seen-frame');
        // not out of the picture
        fireEvent.keyDown(first, {key: 'ArrowRight'});
        expect(told()[0].x).toBe(1);
        fireEvent.keyDown(first, {key: 'Delete'});
        expect(told()).toEqual([hand]);
        fireEvent.focus(second);
        fireEvent.change(withMarks.getByTestId('simulation-gesture'), {target: {value: 'thumb up'}});
        expect(told()).toEqual([face, Object.assign({}, hand, {gesture: 'thumb up'})]);
        fireEvent.change(withMarks.getByTestId('simulation-frame-size'), {target: {value: '80'}});
        expect(told()[1].height).toBe(0.8);
    });

    test('a camera, a display and a card that are not there: what to do', () => {
        const camera = {
            id: 'cam', is: 'camera', module: 'raspberry-pi-camera', name: 'Cam', pins: {}, settings: {version: '2'}
        };
        const board = buildCircuit('waveshare-esp32-p4-wifi6-dev-kit', null);
        const note = props => {
            const shown = show(props);
            const text = shown.queryAllByTestId('simulation-circuit-note').map(({textContent}) => textContent);
            shown.unmount();
            return text;
        };
        const failed = error => ({circuit: board, view: Object.assign({}, view, {status: 'ended', error})});
        expect(note(failed('RuntimeError: no display on the DISPLAY connector'))[0]).toMatch(/needs a display/);
        expect(note(failed('RuntimeError: no camera on the CAMERA connector'))[0]).toMatch(/needs a camera/);
        expect(note(failed('ValueError: no'))).toEqual([]);
        const blind = Object.assign({}, board, {devices: [camera]});
        const states = {cam: {why: 'unwired'}};
        expect(note({circuit: blind, view: Object.assign({}, view, {status: 'running', states})})).toEqual(['Cam sees nothing: its cable goes into the socket CAMERA of a board.']);
        expect(note({circuit: board, camera: 'on'})[0]).toMatch(/^Your camera is on/);

        const {getByTestId, handlers} = show({circuit: board});
        expect(getByTestId('simulation-card-in').checked).toBe(true);
        fireEvent.click(getByTestId('simulation-card-in'));
        expect(handlers.onSet).toHaveBeenLastCalledWith('board/card', {isIn: false});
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
            goals: {'goal+1': {'sphere+1': 3240}},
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
        expect(over.getByTestId('simulation-goals').textContent).toBe('In goal+1: sphere+1 after 3.2 sec');
        fireEvent.click(over.getByTestId('simulation-back'));
        expect(over.handlers.onBack).toHaveBeenCalledTimes(1);
    });

    test('a sensor: what it reads in the world, a reading set by hand, and one without power', () => {
        const part = (is, state, settings = {}) => {
            const device = {id: 'it-1', module: 'tcrt5000', name: 'It 1', is, settings, pins: {}};
            const shown = show({
                circuit: Object.assign(buildCircuit('esp32-s3-devkitc-1', null), {devices: [device]}),
                view: Object.assign({}, view, {status: 'running', states: state ? {'it-1': state} : {}})
            });
            const card = shown.container.querySelector('[data-device="it-1"]');
            return Object.assign(shown, {
                source: shown.getByTestId('simulation-sensor-source'),
                said: () => Array.from(card.querySelectorAll('[data-testid="simulation-readout"] span'))
                    .map(span => span.textContent)
                    .join('')
            });
        };
        const world3d = {source: 'world', beam: null, why: null};
        const said = (is, reading) => {
            const shown = part(is, Object.assign({}, world3d, {reading}));
            const text = shown.said();
            shown.unmount();
            return text;
        };
        expect(said('sonar', 123)).toBe('12.3 cm');
        expect(said('laser', null)).toBe('Nothing in range');
        const grid = part('distance-grid', Object.assign({}, world3d, {reading: 120, cells: [120, null, 4000, 300]}));
        expect(grid.said()).toBe('12 cm');
        const cells = Array.from(grid.getByTestId('simulation-distance-cells').querySelectorAll('rect'));
        expect(cells.map(cell => [cell.getAttribute('x'), cell.getAttribute('y')])).toEqual(
            [['0', '0'], ['1', '0'], ['0', '1'], ['1', '1']]);
        expect(cells.map(cell => cell.getAttribute('fill'))).toEqual(
            ['hsl(40, 80%, 55%)', '#20242e', 'hsl(230, 80%, 55%)', 'hsl(63, 80%, 55%)']);
        grid.unmount();
        expect(said('line-sensor', 0.04)).toBe('4% of the light comes back');
        expect(said('light-sensor', 1200)).toBe('1,200 lx');
        expect(said('motion-sensor', true)).toBe('Something moves');
        expect(said('magnet-switch', false)).toBe('No magnet near');

        const before = part('sonar', null);
        expect(before.said()).toBe('');
        fireEvent.change(before.source, {target: {value: 'hand'}});
        expect(before.handlers.onSet).toHaveBeenLastCalledWith('it-1', {source: 'hand', reading: 200});
        before.unmount();

        const hand = {source: 'hand', beam: null, why: null};
        const light = part('light-sensor', Object.assign({}, hand, {reading: 100}));
        const slider = light.getByLabelText('Reading of It 1');
        expect(slider.value).toBe('2');
        fireEvent.change(slider, {target: {value: '3'}});
        expect(light.handlers.onSet).toHaveBeenLastCalledWith('it-1', {source: 'hand', reading: 1000});
        fireEvent.change(slider, {target: {value: '0'}});
        expect(light.handlers.onSet).toHaveBeenLastCalledWith('it-1', {source: 'hand', reading: 0});
        fireEvent.change(light.source, {target: {value: 'world'}});
        expect(light.handlers.onSet).toHaveBeenLastCalledWith('it-1', {source: 'world'});
        light.unmount();

        const color = part('colour-sensor', Object.assign({}, hand, {reading: '#00ff00'}));
        fireEvent.change(color.getByLabelText('Reading of It 1'), {target: {value: '#0000ff'}});
        expect(color.handlers.onSet).toHaveBeenLastCalledWith('it-1', {source: 'hand', reading: '#0000ff'});
        color.unmount();

        const moves = part('motion-sensor', Object.assign({}, hand, {reading: false}));
        fireEvent.click(moves.getByLabelText('Something moves'));
        expect(moves.handlers.onSet).toHaveBeenLastCalledWith('it-1', {source: 'hand', reading: true});
        moves.unmount();

        const dead = part('sonar', {source: 'world', reading: null, beam: null, why: 'power'});
        expect(dead.container.textContent).toContain('It 1 measures nothing: it has no power.');
    });

    test('a basic part says what it does, and what is around a sensor is set with sliders', () => {
        const shown = (is, state, settings = {}) => show({
            circuit: Object.assign(buildCircuit('esp32-s3-devkitc-1', null), {
                devices: [{id: 'it-1', module: 'relay', name: 'It 1', is, settings, pins: {}}]
            }),
            view: Object.assign({}, view, {status: 'running', states: state ? {'it-1': state} : {}})
        });
        const said = (...what) => {
            const one = shown(...what);
            const text = one.container.textContent;
            one.unmount();
            return text;
        };
        expect(said('transistor', {isOn: true})).toContain('Conducts');
        expect(said('diode', null)).toContain('Does not conduct');
        expect(said('relay', {isOn: true})).toContain('COM is connected to NO');
        expect(said('levers', {levers: {1: true}}, {isDouble: true})).toContain('COM is connected to L2');
        expect(said('regulator', {volts: 3.3, isLow: false})).toContain('Gives 3.3 V');
        expect(said('regulator', {volts: 2.1, isLow: true})).toContain('its input voltage is too low');
        expect(said('load', {isOn: false, strength: 0, why: 'pin'})).toContain('a pin is too weak for it');
        expect(said('load', {isOn: true, strength: 0.5, why: null}, {isShaking: true})).toContain('Vibrates at 50%');
        expect(said('tilt-switch', {source: 'world', reading: true, why: null})).toContain('Tipped over');

        expect(said('logic', {high: '1Y 3Y', why: null})).toContain('High: 1Y 3Y');
        expect(said('clocked', {high: '', why: 'power'})).toContain('It 1 does nothing: it has no power.');
        expect(said('timer', {high: 'OUT', frequency: 5.8304, why: null})).toContain('High: OUT · 5.83 times a second');
        expect(said('mux', {joined: 'C3', common: 'SIG', why: null}, {common: 'SIG'}))
            .toContain('SIG is connected to C3');
        expect(said('comparator', {high: '', why: 'feedback'})).toContain('it is not simulated');
        expect(said('plain-block', {asked: true, why: 'plain'})).toContain('all its readings are 0');
        expect(said('plain-block', {asked: false, why: 'power'})).toContain('it has no power');

        const measures = ['temperature', 'pressure'];
        expect(said('sensing-resistor', null, {measures})).toContain('22°C');
        const sensor = shown('sensing-resistor', {readings: {temperature: 5, pressure: 990}}, {measures});
        expect(sensor.container.textContent).toContain('990 hPa');
        fireEvent.change(sensor.getByLabelText('Temperature at It 1'), {target: {value: '-10'}});
        expect(sensor.handlers.onSet).toHaveBeenLastCalledWith('it-1', {readings: {temperature: -10}});
        sensor.unmount();

        const gas = {type: 'mq-gas', measures: ['gas'], needs: 4.5, acts: 'low'};
        expect(said('gauge', {readings: {gas: 2}, volts: 0, position: 0.5, why: 'volts'}, gas))
            .toContain('It 1 does not measure: it needs 4.5 V or more.');
        const board = shown('gauge', {readings: {gas: 50}, volts: 2.5, position: 0.3, why: null}, gas);
        expect(board.container.textContent).toContain('Gives 2.5 V');
        fireEvent.change(board.getByLabelText('Switching level of It 1'), {target: {value: '70'}});
        expect(board.handlers.onSet).toHaveBeenLastCalledWith('it-1', {position: 0.7});
        board.unmount();
        expect(said('current-sensor', {amps: -0.25, why: null})).toContain('-0.25 A');
        expect(said('dht', {readings: {temperature: 20, humidity: 40}, why: 'power'}, {measures: ['humidity']}))
            .toContain('It 1 measures nothing: it has no power.');
    });

    test('a stick, an encoder, a remote control and a phone: what a hand does to them', () => {
        const part = (is, module, state, settings = {}) => {
            const shown = show({
                circuit: Object.assign(buildCircuit('esp32-s3-devkitc-1', null), {
                    devices: [{id: 'it-1', module, name: 'It 1', is, settings, pins: {}}]
                }),
                view: Object.assign({}, view, {status: 'running', states: {'it-1': state}})
            });
            return Object.assign(shown, {
                last: () => shown.handlers.onSet.mock.calls.pop()
            });
        };
        const stick = part('stick', 'joystick-module', {x: 0.5, y: 0.5, pressed: false});
        const cap = stick.getByTestId('simulated-stick');
        fireEvent.keyDown(cap, {key: 'ArrowRight'});
        expect(stick.last()).toEqual(['it-1', {x: 1, y: 0.5}]);
        fireEvent.keyDown(cap, {key: 'ArrowUp'});
        expect(stick.last()).toEqual(['it-1', {x: 0.5, y: 0}]);
        fireEvent.keyUp(cap, {key: 'ArrowUp'});
        expect(stick.last()).toEqual(['it-1', {x: 0.5, y: 0.5}]);
        fireEvent.keyDown(cap, {key: ' '});
        expect(stick.last()).toEqual(['it-1', {pressed: true}]);
        fireEvent.keyUp(cap, {key: ' '});
        expect(stick.last()).toEqual(['it-1', {pressed: false}]);
        stick.unmount();

        const encoder = part('encoder', 'ky-040', {steps: 3, pressed: false});
        fireEvent.click(encoder.getByLabelText('Turn It 1 one click to the right'));
        expect(encoder.last()).toEqual(['it-1', {steps: 4}]);
        fireEvent.click(encoder.getByLabelText('Turn It 1 one click to the left'));
        expect(encoder.last()).toEqual(['it-1', {steps: 2}]);
        encoder.unmount();

        const receiver = part('infrared-receiver', 'ir-receiver', {button: 0x45, why: null}, {remote: 0});
        const [first, second] = receiver.getByLabelText('Remote control').querySelectorAll('button');
        expect(first.getAttribute('aria-pressed')).toBe('true');
        expect(first.title).toBe('Code 0x45');
        fireEvent.keyDown(second, {key: 'Enter'});
        expect(receiver.last()).toEqual(['it-1', {button: 0x46}]);
        fireEvent.keyUp(first, {key: 'Enter'});
        expect(receiver.last()).toEqual(['it-1', {button: null}]);
        receiver.unmount();

        const phone = part('serial-radio', 'hc-05-bluetooth', {heard: 'hello\n', why: 'baud'}, {baud: 9600});
        expect(phone.getByLabelText('The phone shows').textContent).toBe('hello\n');
        expect(phone.container.textContent).toContain('it works at 9600 baud');
        fireEvent.change(phone.getByLabelText('Text from the phone'), {target: {value: 'on'}});
        fireEvent.click(phone.getByText('Send'));
        expect(phone.handlers.onFeed).toHaveBeenLastCalledWith('it-1', {say: 'on\n'});
        phone.unmount();

        const headset = part('bluetooth-adapter', 'bluetooth-adapter',
            {connected: 'Headset', doing: null, hasButtons: true, volume: 50, why: null});
        expect(headset.getByTestId('simulation-bluetooth').textContent).toBe('Connected: Headset, volume 50 %');
        fireEvent.click(headset.getByLabelText('Button of the headset: next'));
        expect(headset.handlers.onFeed).toHaveBeenLastCalledWith('it-1', {press: 'next'});
        headset.unmount();
        const free = part('bluetooth-adapter', 'bluetooth-adapter',
            {connected: null, doing: 'finds', hasButtons: false, volume: 50, why: 'unwired'});
        expect(free.getByTestId('simulation-bluetooth').textContent).toBe('Searches for speakers and headsets');
        expect(free.queryByLabelText('Button of the headset: next')).toBe(null);
        expect(free.container.textContent).toContain('LRC, BCLK and DIN must be connected');
        free.unmount();

        const text = (...what) => {
            const shown = part(...what);
            const said = shown.container.textContent;
            shown.unmount();
            return said;
        };
        expect(text('stepper', '28byj-48', {from: 92, to: 92, since: 0, speed: 360, why: 'fast'})).toContain('2°');
        expect(text('stepper', '28byj-48', {from: 92, to: 92, since: 0, speed: 360, why: 'fast'}))
            .toContain('It 1 does not keep up');
        expect(text('bus-switch', 'tca9548a', {joined: '0 6', why: null}))
            .toContain('SDA/SCL is connected to SD0/SC0, SD6/SC6');
        expect(text('expander', 'pcf8574-module', {high: 'P0 P3', why: null})).toContain('High: P0 P3');
        expect(text('level-shifter', 'level-shifter', {why: 'power'})).toContain('connect LV to 3V3');
    });

    test('an e-paper board: its sheet as large as it is, the refresh, and why there is none', () => {
        // jsdom draws nothing
        const canvas = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
            createImageData: (width, height) => ({data: new Uint8ClampedArray(width * height * 4)}),
            putImageData: jest.fn()
        });
        const paper = (panel, more) => show({
            circuit: Object.assign(buildCircuit('esp32-s3-devkitc-1', null), {
                devices: [{
                    id: 'it-1', module: 'waveshare-epaper-driver-hat', name: 'It 1', is: 'paper', settings: {panel}, pins: {}
                }]
            }),
            view: Object.assign({}, view, {
                status: 'running', states: {'it-1': Object.assign({}, stateAtRest({is: 'paper', settings: {panel}}), more)}
            })
        });
        // the picture of a small panel has its true size; there is room for one of 98 mm
        const rest = [['2.9" V2', 29.3], ['5.65" (F)', 85.7], ['13.3" (K)', 92.1]].map(([panel, height]) => {
            const {container, getByTestId, unmount} = paper(panel, {isBusy: panel.startsWith('2.9')});
            expect(getByTestId('simulated-screen')).toBeTruthy();
            expect(container.textContent.includes('The new picture is coming')).toBe(panel.startsWith('2.9'));
            const all = container.querySelector('[data-device="it-1"] svg').getAttribute('viewBox')
                .split(' ');
            unmount();
            return Math.round(Number(all[3]) - height);
        });
        expect(rest).toEqual([rest[0], rest[0], rest[0]]);
        const without = paper('–', {on: false, why: 'panel'});
        expect(without.queryByTestId('simulated-screen')).toBe(null);
        expect(without.container.textContent).toContain('It 1 has no panel: choose yours');
        without.unmount();
        expect(paper('2.9" V2', {why: 'pwr'}).container.textContent).toContain('It 1 is switched off: connect PWR');
        canvas.mockRestore();
    });

    test('a colour screen: a dark glass as large as it is, its picture, and why there is none', () => {
        // jsdom draws nothing
        const canvas = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({
            createImageData: (width, height) => ({data: new Uint8ClampedArray(width * height * 4)}),
            putImageData: jest.fn()
        });
        const screen = (panel, more) => {
            const device = {
                id: 'it-1', module: 'st7789', name: 'It 1', is: 'colour-screen', settings: {panel}, pins: {}
            };
            const shown = show({
                circuit: Object.assign(buildCircuit('esp32-s3-devkitc-1', null), {devices: [device]}),
                view: Object.assign({}, view, {
                    status: 'running', states: {'it-1': Object.assign({}, stateAtRest(device), more)}
                })
            });
            const [, , width, height] = shown.container.querySelector('[data-device="it-1"] svg')
                .getAttribute('viewBox')
                .split(' ')
                .map(Number);
            const found = {
                size: [width, height].map(Math.round),
                said: shown.container.textContent,
                hasPicture: Boolean(shown.queryByTestId('simulated-screen'))
            };
            shown.unmount();
            return found;
        };
        const long = screen('2.25"');
        expect(long.hasPicture).toBe(false);
        // the small one is as its module, a larger one needs more room
        expect(long.size).toEqual([71, 24]);
        expect(screen('2.8"').size).toEqual([73, 50]);
        const picture = new Uint16Array(284 * 76);
        expect(screen('2.25"', {on: true, light: 1, picture}).hasPicture).toBe(true);
        expect(screen('2.25"', {why: 'light'}).said).toContain('It 1 shows a picture, but its backlight is off');
        expect(screen('2.25"', {why: 'power'}).said).toContain('It 1 does nothing: it has no power');
        canvas.mockRestore();
    });

    test('a motor and its driver: how fast, blocked, and why it stands still', () => {
        const devices = [
            {id: 'motor-1', module: 'dc-motor', name: 'Motor 1', is: 'motor', settings: {}, pins: {}},
            {id: 'driver-1', module: 'drv8833', name: 'Driver 1', is: 'bridge', settings: {}, pins: {}}
        ];
        const text = (motor, driver, turning) => {
            const shown = show({
                circuit: Object.assign(buildCircuit('esp32-s3-devkitc-1', null), {devices}),
                view: Object.assign({}, view, {
                    status: 'running',
                    states: {'motor-1': motor, 'driver-1': driver},
                    world: {poses: {}, turnings: {'motor-1': turning}, goals: {}, rate: 1}
                })
            });
            const said = shown.container.textContent;
            shown.unmount();
            return said;
        };
        const on = {volts: [4.8, null], why: null};
        const free = {angle: 90, load: 0, isBlocked: false};
        const turns = text({volts: -4.8, share: -0.8, rpm: -160, why: null}, on, free);
        expect(turns).toContain('-4.8 V, up to 160 turns a minute');
        expect(turns).not.toContain('Blocked');
        expect(text({volts: 4.8, share: 0.8, rpm: 160, why: null}, on, Object.assign({}, free, {isBlocked: true})))
            .toContain('Blocked: it is not strong enough');
        const off = {volts: null, share: 0, rpm: 0, why: null};
        expect(text(off, on, free)).toContain('No voltage');
        expect(text(Object.assign({}, off, {why: 'pin'}), on, free)).toContain('a pin is too weak for a motor');
        expect(text(Object.assign({}, off, {why: 'unwired'}), on, free)).toContain('Motor 1 does not turn');
        expect(text(off, {volts: [null, null], why: 'power'}, free)).toContain('Driver 1 has no power');
        expect(text(off, {volts: [null, null], why: 'asleep'}, free)).toContain('Driver 1 is switched off');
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
            'board/leg-back-right', 'board/status-light', 'board/lamp', 'board/battery', 'board/speaker',
            'board/microphone']);
        const card = id => container.querySelector(`[data-device="${id}"]`);
        expect(card('board').querySelector('[data-testid="simulated-screen"]')).not.toBeNull();
        expect(card('board').querySelectorAll('polygon').length).toBeGreaterThan(20);
        expect(card('board/leg-front-left').textContent).toBe('Front left leg45°');
        expect(card('board/leg-front-left').querySelector('[data-angle="45"]')).not.toBeNull();
        expect(card('board/battery').textContent).toBe('Battery3.90 V');
        fireEvent.change(getByLabelText('Voltage of Battery'), {target: {value: '3.3'}});
        expect(handlers.onSet).toHaveBeenLastCalledWith('board/battery', {volts: 3.3});
    });

    test('a robot arm: each joint has a drawing of its own, and its joysticks sit turned round', () => {
        const gripper = {from: 45, to: 45, since: 0, speed: 600};
        const {container, getByLabelText, handlers} = show({
            circuit: buildCircuit('siyeenove-earm', null),
            view: Object.assign({}, view, {status: 'running', states: {'board/gripper': gripper}})
        });
        const cards = Array.from(container.querySelectorAll('[data-device]')).map(card => card.dataset.device);
        expect(cards).toEqual(['board', 'board/base', 'board/rear-arm', 'board/forearm', 'board/gripper', 'board/buzzer']);
        const card = container.querySelector('[data-device="board/gripper"]');
        expect(card.textContent).toBe('Gripper45°');
        // the wheel of 16 teeth turns the claws of 12 further than itself, against each other
        expect(Array.from(card.querySelectorAll('[data-angle]')).map(({dataset}) => dataset.angle))
            .toEqual(['45', '30', '150']);
        fireEvent.keyDown(getByLabelText('Left joystick'), {key: 'ArrowRight'});
        expect(handlers.onSet).toHaveBeenLastCalledWith('board/stick-left', {x: 0, y: 0.5});
        fireEvent.keyDown(getByLabelText('Right joystick'), {key: 'ArrowUp'});
        expect(handlers.onSet).toHaveBeenLastCalledWith('board/stick-right', {x: 0.5, y: 1});
    });

    test('a part made of devices has a card of its own, and so has what is hidden on it', () => {
        const parts = [
            {id: 'board', part: 'bbc-microbit', name: 'm'},
            {id: 'pybit', part: 'siyeenove-pybit', name: 'Car'}
        ];
        const {container, getByLabelText, handlers} = show({
            circuit: buildCircuit('bbc-microbit', {
                parts,
                nets: {pins: new Map(), netOf: new Map()},
                addressOf: () => null
            }),
            view: Object.assign({}, view, {status: 'running',
                states: {
                    'pybit/chip': {volts: 4.5, colours: [[255, 0, 0], [0, 0, 0]]},
                    'pybit/wheel-left': {why: null}
                }})
        });
        const cards = Array.from(container.querySelectorAll('[data-device]')).map(card => card.dataset.device);
        expect(cards.filter(id => id.startsWith('pybit'))).toEqual(['pybit', 'pybit/chip', 'pybit/line-left',
            'pybit/line-centre', 'pybit/line-right', 'pybit/sonar', 'pybit/infrared', 'pybit/lamps']);
        const card = id => container.querySelector(`[data-device="${id}"]`);
        expect(card('pybit').querySelector('h3').textContent).toBe('Car');
        expect(card('pybit').querySelectorAll('[data-module="wheel-motor-n20"]')).toHaveLength(2);
        expect(card('pybit/line-left').textContent).toContain('Left line sensor');
        fireEvent.change(getByLabelText('Voltage of Battery and headlights'), {target: {value: '3.6'}});
        expect(handlers.onSet).toHaveBeenLastCalledWith('pybit/chip', {volts: 3.6});
    });

    test('a watch: what is inside it or on its side has a control of its own', () => {
        const states = {
            'board/clock': {time: '2026-01-02 03:04:05'},
            'board/vibration': {strength: 0.5},
            'board/motion': {source: 'hand', reading: [10, -20], isShaking: false}
        };
        const {container, getByLabelText, getByTestId, handlers} = show({
            circuit: buildCircuit('lilygo-t-watch-s3', null),
            view: Object.assign({}, view, {states})
        });
        const cards = Array.from(container.querySelectorAll('[data-device]')).map(card => card.dataset.device);
        expect(cards.sort()).toEqual(['board', 'board/clock', 'board/crown', 'board/motion', 'board/speaker',
            'board/vibration']);
        const card = id => container.querySelector(`[data-device="${id}"]`);
        expect(card('board/clock').textContent).toMatch(/^ClockJan 2, 2026, 3:04:05\sAM$/);
        expect(card('board/vibration').textContent).toBe('Vibration motorVibrates at 50%');

        fireEvent.change(getByTestId('simulation-tilt-front'), {target: {value: '45'}});
        expect(handlers.onSet).toHaveBeenLastCalledWith('board/motion', {source: 'hand', reading: [10, 45]});
        fireEvent.click(getByTestId('simulation-shake'));
        expect(handlers.onFeed).toHaveBeenLastCalledWith('board/motion', {shake: true});

        fireEvent.click(getByLabelText('Is charging'));
        expect(handlers.onSet).toHaveBeenLastCalledWith('board/crown', {isCharging: true});
        fireEvent.keyDown(card('board/crown').querySelector('[role="button"]'), {key: 'Enter'});
        expect(handlers.onSet).toHaveBeenLastCalledWith('board/crown', {pressed: true});
    });

    test('which parts of the boards have a control of their own', () => {
        const own = board => {
            const {container, unmount} = show({circuit: buildCircuit(board, null)});
            const cards = Array.from(container.querySelectorAll('[data-device]')).map(card => card.dataset.device);
            unmount();
            return cards.slice(1).map(id => id.replace('board/', ''));
        };
        expect(own('esp32-s3-devkitc-1')).toEqual([]);
        expect(own('makergo-esp32c3-supermini')).toEqual([]);
        // its light is between its two boards
        expect(own('spotpear-c3-minitv-144')).toEqual(['k1', 'k2', 'boot', 'led']);
        // both on its underside
        expect(own('lilygo-t-dongle-s3')).toEqual(['boot', 'card', 'led']);
        expect(own('spotpear-s3-lcd-128-box'))
            .toEqual(['boot', 'card', 'led', 'speaker', 'microphone', 'battery']);
        expect(own('waveshare-esp32-p4-wifi6-dev-kit')).toEqual(['boot', 'card', 'microphone', 'speaker']);
        expect(own('waveshare-s3-touch-lcd-169')).toEqual(['pwr', 'boot', 'buzzer', 'motion', 'clock', 'battery']);
    });

    test('a board that cannot tell whether its battery charges offers nothing for it', () => {
        const charging = board => {
            const {queryByTestId, unmount} = show({circuit: buildCircuit(board, null)});
            const box = queryByTestId('simulation-charging');
            unmount();
            return box !== null;
        };
        expect(['spotpear-s3-amoled-143', 'spotpear-s3-lcd-128-box'].map(charging)).toEqual([true, false]);
    });

    test('a touch screen: a key touches its middle until it is let go', () => {
        const circuit = buildCircuit('spotpear-s3-lcd-128-box', null);
        const {getByLabelText, handlers, unmount} = show({circuit});
        fireEvent.keyDown(getByLabelText('Touch screen'), {key: 'Enter'});
        expect(handlers.onSet).toHaveBeenLastCalledWith('board/touch', {touch: [0.5, 0.5]});
        unmount();
        const touched = show({
            circuit,
            view: Object.assign({}, view, {states: {'board/touch': {touch: [0.5, 0.5]}}})
        });
        fireEvent.keyUp(touched.getByLabelText('Touch screen'), {key: 'Enter'});
        expect(touched.handlers.onSet).toHaveBeenLastCalledWith('board/touch', {touch: null});
    });

    test('a screen’s lit pixels become runs', () => {
        const pixels = new Uint8Array(16);
        pixels.set([1, 1, 0, 2], 0);
        pixels[15] = 128;
        expect(litPath(pixels, 8, false)).toBe('M0 0.5h2M3 1.5h1M7 15.5h1');
        expect(litPath(new Uint8Array(8), 8, true)).toHaveLength(8 * 'M0 0.5h8'.length);
    });

    describe('the keys of the computer', () => {
        const circuit = buildCircuit('spotpear-c3-minitv-144', null);
        const running = Object.assign({}, view, {status: 'running'});
        const down = (code, more) => fireEvent.keyDown(document.body,
            Object.assign({code, key: code.slice(-1).toLowerCase()}, more));
        const up = code => fireEvent.keyUp(document.body, {code});

        test('hold the buttons, two at a time, while the program runs', () => {
            const {handlers, unmount} = show({circuit, view: running});
            down('Digit1');
            down('Digit1', {repeat: true});
            down('Digit2');
            down('Digit3', {ctrlKey: true});
            expect(handlers.onSet.mock.calls)
                .toEqual([['board/k1', {pressed: true}], ['board/k2', {pressed: true}]]);
            up('Digit1');
            fireEvent.blur(window);
            expect(handlers.onSet.mock.calls.slice(2))
                .toEqual([['board/k1', {pressed: false}], ['board/k2', {pressed: false}]]);
            unmount();
            const stopped = show({circuit});
            down('Digit1');
            expect(stopped.handlers.onSet).not.toHaveBeenCalled();
        });

        test('press nothing while the person writes', () => {
            const {getByTestId, handlers} = show({circuit, view: running});
            fireEvent.keyDown(getByTestId('simulation-speed'), {code: 'Digit1', key: '1'});
            expect(handlers.onSet).not.toHaveBeenCalled();
        });

        test('are chosen on the card; one that is taken is moved or shared only when asked to', () => {
            const {container, getByRole, getByTestId, handlers, queryByRole} = show({circuit, view: running});
            const field = getByTestId('simulation-key-board/k1');
            expect(field.textContent).toBe('Key1');
            const choose = (code, key) => fireEvent.keyDown(field, {code, key});
            fireEvent.click(field);
            expect(field.textContent).toBe('Press a key…');
            choose('ArrowLeft', 'ArrowLeft');
            expect(getByRole('alert').textContent).toContain('needs that key');
            choose('KeyQ', 'q');
            expect(handlers.onKeys).toHaveBeenLastCalledWith({'board/k1': 'KeyQ'});
            // the program did not get it
            expect(handlers.onSet).not.toHaveBeenCalled();
            fireEvent.click(field);
            choose('Digit2', '2');
            expect(getByRole('alert').textContent).toContain('2 already presses K2.');
            fireEvent.click(getByRole('button', {name: 'Move it here'}));
            expect(handlers.onKeys).toHaveBeenLastCalledWith({'board/k1': 'Digit2', 'board/k2': null});
            fireEvent.click(field);
            choose('Digit2', '2');
            fireEvent.click(getByRole('button', {name: 'Use it for both'}));
            expect(handlers.onKeys).toHaveBeenLastCalledWith({'board/k1': 'Digit2', 'board/k2': 'Digit2'});
            fireEvent.click(field);
            fireEvent.click(getByRole('button', {name: 'No key'}));
            expect(handlers.onKeys).toHaveBeenLastCalledWith({'board/k1': null});
            fireEvent.click(field);
            choose('Escape', 'Escape');
            expect(handlers.onKeys).toHaveBeenCalledTimes(4);
            expect(queryByRole('alert')).toBe(null);
            expect(container.querySelector('[data-asking="true"]')).toBe(null);
        });
    });

    test('a gesture from the menu of a touch screen', () => {
        const circuit = buildCircuit('spotpear-s3-lcd-128-box', null);
        const {getByTestId, handlers, unmount} = show({circuit});
        expect(getByTestId('simulation-do-gesture').disabled).toBe(true);
        unmount();
        const board = show({
            circuit,
            keys: {'board/touch:double-tap': 'KeyD'},
            view: Object.assign({}, view, {status: 'running'})
        });
        const menu = board.getByTestId('simulation-gesture');
        expect(Array.from(menu.options, ({text}) => text)).toEqual(
            ['swipe up', 'swipe down', 'swipe left', 'swipe right', 'tap', 'double tap', 'long press']);
        fireEvent.change(menu, {target: {value: 'swipe-left'}});
        fireEvent.click(board.getByTestId('simulation-do-gesture'));
        fireEvent.keyDown(document.body, {code: 'KeyD', key: 'd'});
        expect(board.handlers.onFeed.mock.calls).toEqual(
            [['board/touch', {gesture: 'swipe-left'}], ['board/touch', {gesture: 'double-tap'}]]);
        expect(handlers.onFeed).not.toHaveBeenCalled();
    });
});
