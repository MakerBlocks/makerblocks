/**
 * OpenBlock / MakerBlocks: what sits on a simulated board and has a control of its own, by its name.
 */
import {MODULES, insideOf} from '@makerblocks/simulator';
import {defineMessages} from 'react-intl';

import {drawingOf, faceOf, seenFrom, sideOf, turnedModule} from '../../lib/simulation/sides';

const messages = defineMessages({
    'board/display': {
        id: 'gui.simulation.device.display',
        defaultMessage: 'Display',
        description: 'The 25 lamps on a simulated micro:bit'
    },
    'board/light': {
        id: 'gui.simulation.device.lightOfLamps',
        defaultMessage: 'Light on the display',
        description: 'The lamps of a simulated micro:bit used as a light sensor'
    },
    'board/button-a': {
        id: 'gui.simulation.device.buttonA',
        defaultMessage: 'Button A',
        description: 'A button on a simulated micro:bit'
    },
    'board/button-b': {
        id: 'gui.simulation.device.buttonB',
        defaultMessage: 'Button B',
        description: 'A button on a simulated micro:bit'
    },
    'board/logo': {
        id: 'gui.simulation.device.logo',
        defaultMessage: 'Logo',
        description: 'The logo on a simulated micro:bit, which feels a finger'
    },
    'board/compass': {
        id: 'gui.simulation.device.compass',
        defaultMessage: 'Compass',
        description: 'The compass built into a simulated micro:bit'
    },
    'board/temperature': {
        id: 'gui.simulation.device.thermometer',
        defaultMessage: 'Thermometer',
        description: 'The thermometer in the chip of a simulated micro:bit'
    },
    'board/microphone-lamp': {
        id: 'gui.simulation.device.microphoneLamp',
        defaultMessage: 'Microphone light',
        description: 'The small lamp that shines while the microphone of a simulated micro:bit is used'
    },
    'board/radio': {
        id: 'gui.simulation.device.radio',
        defaultMessage: 'Radio: another micro:bit',
        description: 'A second micro:bit, which the person is: it talks to the simulated one by radio'
    },
    'board/leg-front-left': {
        id: 'gui.simulation.device.legFrontLeft',
        defaultMessage: 'Front left leg',
        description: 'A leg of a simulated robot dog, left and right as the dog sees it'
    },
    'board/leg-front-right': {
        id: 'gui.simulation.device.legFrontRight',
        defaultMessage: 'Front right leg',
        description: 'A leg of a simulated robot dog, left and right as the dog sees it'
    },
    'board/leg-back-left': {
        id: 'gui.simulation.device.legBackLeft',
        defaultMessage: 'Back left leg',
        description: 'A leg of a simulated robot dog, left and right as the dog sees it'
    },
    'board/leg-back-right': {
        id: 'gui.simulation.device.legBackRight',
        defaultMessage: 'Back right leg',
        description: 'A leg of a simulated robot dog, left and right as the dog sees it'
    },
    'board/status-light': {
        id: 'gui.simulation.device.statusLight',
        defaultMessage: 'Status light',
        description: 'The small colour light on a simulated board'
    },
    'board/lamp': {
        id: 'gui.simulation.device.lamp',
        defaultMessage: 'Lamp',
        description: 'The lamp of a simulated robot dog, made of two colour lights'
    },
    'board/battery': {
        id: 'gui.simulation.device.battery',
        defaultMessage: 'Battery',
        description: 'The battery of a simulated board'
    },
    'board/speaker': {
        id: 'gui.simulation.device.speaker',
        defaultMessage: 'Speaker',
        description: 'The loudspeaker built into a simulated board'
    },
    'board/microphone': {
        id: 'gui.simulation.device.microphone',
        defaultMessage: 'Microphone',
        description: 'The microphone built into a simulated board'
    },
    'board/buzzer': {
        id: 'gui.simulation.device.buzzer',
        defaultMessage: 'Buzzer',
        description: 'The buzzer built into a simulated board'
    },
    'board/motion': {
        id: 'gui.simulation.device.motion',
        defaultMessage: 'Motion sensor',
        description: 'The acceleration sensor built into a simulated board'
    },
    'board/clock': {
        id: 'gui.simulation.device.clock',
        defaultMessage: 'Clock',
        description: 'The clock chip built into a simulated board'
    },
    'board/vibration': {
        id: 'gui.simulation.device.vibration',
        defaultMessage: 'Vibration motor',
        description: 'The motor that makes a simulated watch vibrate'
    },
    'board/crown': {
        id: 'gui.simulation.device.crown',
        defaultMessage: 'Crown and battery',
        description: 'The knob at the side of a simulated watch, which is a button, and the watch\'s battery'
    },
    'board/base': {
        id: 'gui.simulation.device.armBase',
        defaultMessage: 'Base',
        description: 'The turning base of a simulated robot arm'
    },
    'board/rear-arm': {
        id: 'gui.simulation.device.rearArm',
        defaultMessage: 'Rear arm',
        description: 'The part of a simulated robot arm between its shoulder and its elbow'
    },
    'board/forearm': {
        id: 'gui.simulation.device.forearm',
        defaultMessage: 'Forearm',
        description: 'The part of a simulated robot arm between its elbow and its gripper'
    },
    'board/gripper': {
        id: 'gui.simulation.device.gripper',
        defaultMessage: 'Gripper',
        description: 'The gripper of a simulated robot arm'
    },
    'board/stick-left': {
        id: 'gui.simulation.device.stickLeft',
        defaultMessage: 'Left joystick',
        description: 'The left one of the two joysticks of a simulated robot arm'
    },
    'board/stick-right': {
        id: 'gui.simulation.device.stickRight',
        defaultMessage: 'Right joystick',
        description: 'The right one of the two joysticks of a simulated robot arm'
    }
});

/**
 * @param {object} intl - react-intl's
 * @param {string} id - the device of something on the board
 * @param {string} name - its name in the module's file
 * @returns {string} its name in the person's language, where there is one
 */
const nameOf = (intl, id, name) => (messages[id] ? intl.formatMessage(messages[id]) : name);

/** What has nothing to press or to see on the board itself, or more to say than what is seen there. */
const UNSEEN = [
    'accelerometer', 'amplifier', 'battery', 'chip-thermometer', 'clock-chip', 'compass', 'level-microphone',
    'light-sensor', 'microbit-motion', 'microphone', 'radio', 'servo', 'sounder', 'vibration'
];

const LIGHTS = ['apa102', 'led', 'pixels'];

/**
 * Whether what a device shows is hidden in the board's drawing: a light under something of the board that is drawn over
 * it, or a button on another side.
 */
const isHidden = (board, {is, module}, {at, turn}) => {
    const side = sideOf(board);
    if (is === 'switch') {
        return !Object.values(turnedModule(MODULES[module], turn).spots).some(spot => faceOf(side, spot).isSeen);
    }
    if (!LIGHTS.includes(is)) return false;
    const [x, y, near] = seenFrom(side, at);
    return board.shape.map(body => drawingOf(body, side)).some(body => (
        body.near > near && Math.abs(x - body.x) < body.width / 2 && Math.abs(y - body.y) < body.height / 2));
};

/**
 * What sits on the board but does not show itself in the board's flat drawing: it is on another side, inside, or has
 * more to it than what is seen.
 * @param {object} intl - react-intl's
 * @param {object} circuit - the simulated hardware (`buildCircuit`)
 * @returns {Array<object>} its devices that get a control of their own, named in the person's language
 */
const ownDevices = (intl, circuit) => {
    const board = MODULES[circuit.board];
    const places = Object.fromEntries(insideOf(board).map(({path, pose}) => [`board/${path}`, pose]));
    return circuit.devices
        .filter(({id, is, module}) => id.startsWith('board/') && (
            UNSEEN.includes(is) || sideOf(MODULES[module]) !== sideOf(board) ||
            isHidden(board, {is, module}, places[id])))
        .map(device => Object.assign({}, device, {name: nameOf(intl, device.id, device.name)}));
};

/**
 * @param {string} board - the board's id
 * @param {number} gpio - one of its pins, as the simulator counts them
 * @returns {string} as it is printed on the board
 */
const pinName = (board, gpio) => `${board === 'bbc-microbit' ? 'P' : 'IO'}${gpio}`;

export {ownDevices as default, nameOf, pinName};
