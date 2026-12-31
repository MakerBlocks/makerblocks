/**
 * OpenBlock / MakerBlocks: what sits on a simulated board, or on a part such as a robot car, and has a control of its
 * own, by its name.
 */
import {MODULES, innerDevice, insideOf} from '@makerblocks/simulator';
import {defineMessages} from 'react-intl';

import {drawingOf, faceOf, seenFrom, sideOf, turnedModule} from '../../lib/simulation/sides';

const messages = defineMessages({
    'display': {
        id: 'gui.simulation.device.display',
        defaultMessage: 'Display',
        description: 'The 25 lamps on a simulated micro:bit'
    },
    'light': {
        id: 'gui.simulation.device.lightOfLamps',
        defaultMessage: 'Light on the display',
        description: 'The lamps of a simulated micro:bit used as a light sensor'
    },
    'button-a': {
        id: 'gui.simulation.device.buttonA',
        defaultMessage: 'Button A',
        description: 'A button on a simulated micro:bit'
    },
    'button-b': {
        id: 'gui.simulation.device.buttonB',
        defaultMessage: 'Button B',
        description: 'A button on a simulated micro:bit'
    },
    'logo': {
        id: 'gui.simulation.device.logo',
        defaultMessage: 'Logo',
        description: 'The logo on a simulated micro:bit, which feels a finger'
    },
    'compass': {
        id: 'gui.simulation.device.compass',
        defaultMessage: 'Compass',
        description: 'The compass built into a simulated micro:bit'
    },
    'temperature': {
        id: 'gui.simulation.device.thermometer',
        defaultMessage: 'Thermometer',
        description: 'The thermometer in the chip of a simulated micro:bit'
    },
    'microphone-lamp': {
        id: 'gui.simulation.device.microphoneLamp',
        defaultMessage: 'Microphone light',
        description: 'The small lamp that shines while the microphone of a simulated micro:bit is used'
    },
    'radio': {
        id: 'gui.simulation.device.radio',
        defaultMessage: 'Radio: another micro:bit',
        description: 'A second micro:bit, which the person is: it talks to the simulated one by radio'
    },
    'leg-front-left': {
        id: 'gui.simulation.device.legFrontLeft',
        defaultMessage: 'Front left leg',
        description: 'A leg of a simulated robot dog, left and right as the dog sees it'
    },
    'leg-front-right': {
        id: 'gui.simulation.device.legFrontRight',
        defaultMessage: 'Front right leg',
        description: 'A leg of a simulated robot dog, left and right as the dog sees it'
    },
    'leg-back-left': {
        id: 'gui.simulation.device.legBackLeft',
        defaultMessage: 'Back left leg',
        description: 'A leg of a simulated robot dog, left and right as the dog sees it'
    },
    'leg-back-right': {
        id: 'gui.simulation.device.legBackRight',
        defaultMessage: 'Back right leg',
        description: 'A leg of a simulated robot dog, left and right as the dog sees it'
    },
    'status-light': {
        id: 'gui.simulation.device.statusLight',
        defaultMessage: 'Status light',
        description: 'The small colour light on a simulated board'
    },
    'lamp': {
        id: 'gui.simulation.device.lamp',
        defaultMessage: 'Lamp',
        description: 'The lamp of a simulated robot dog, made of two colour lights'
    },
    'battery': {
        id: 'gui.simulation.device.battery',
        defaultMessage: 'Battery',
        description: 'The battery of a simulated board'
    },
    'speaker': {
        id: 'gui.simulation.device.speaker',
        defaultMessage: 'Speaker',
        description: 'The loudspeaker built into a simulated board'
    },
    'microphone': {
        id: 'gui.simulation.device.microphone',
        defaultMessage: 'Microphone',
        description: 'The microphone built into a simulated board'
    },
    'card': {
        id: 'gui.simulation.device.card',
        defaultMessage: 'SD card',
        description: 'The slot for a memory card on a simulated board'
    },
    'buzzer': {
        id: 'gui.simulation.device.buzzer',
        defaultMessage: 'Buzzer',
        description: 'The buzzer built into a simulated board'
    },
    'motion': {
        id: 'gui.simulation.device.motion',
        defaultMessage: 'Motion sensor',
        description: 'The acceleration sensor built into a simulated board'
    },
    'clock': {
        id: 'gui.simulation.device.clock',
        defaultMessage: 'Clock',
        description: 'The clock chip built into a simulated board'
    },
    'vibration': {
        id: 'gui.simulation.device.vibration',
        defaultMessage: 'Vibration motor',
        description: 'The motor that makes a simulated watch vibrate'
    },
    'crown': {
        id: 'gui.simulation.device.crown',
        defaultMessage: 'Crown and battery',
        description: 'The knob at the side of a simulated watch, which is a button, and the watch\'s battery'
    },
    'base': {
        id: 'gui.simulation.device.armBase',
        defaultMessage: 'Base',
        description: 'The turning base of a simulated robot arm'
    },
    'rear-arm': {
        id: 'gui.simulation.device.rearArm',
        defaultMessage: 'Rear arm',
        description: 'The part of a simulated robot arm between its shoulder and its elbow'
    },
    'forearm': {
        id: 'gui.simulation.device.forearm',
        defaultMessage: 'Forearm',
        description: 'The part of a simulated robot arm between its elbow and its gripper'
    },
    'gripper': {
        id: 'gui.simulation.device.gripper',
        defaultMessage: 'Gripper',
        description: 'The gripper of a simulated robot arm'
    },
    'stick-left': {
        id: 'gui.simulation.device.stickLeft',
        defaultMessage: 'Left joystick',
        description: 'The left one of the two joysticks of a simulated robot arm'
    },
    'stick-right': {
        id: 'gui.simulation.device.stickRight',
        defaultMessage: 'Right joystick',
        description: 'The right one of the two joysticks of a simulated robot arm'
    },
    'chip': {
        id: 'gui.simulation.device.carBattery',
        defaultMessage: 'Battery and headlights',
        description: 'On a simulated robot car (Pybit): the person sets the voltage of its battery and sees its lights'
    },
    'line-left': {
        id: 'gui.simulation.device.lineLeft',
        defaultMessage: 'Left line sensor',
        description: 'Under the front of a simulated robot car, left and right as the car sees it'
    },
    'line-centre': {
        id: 'gui.simulation.device.lineCentre',
        defaultMessage: 'Middle line sensor',
        description: 'Under the front of a simulated robot car'
    },
    'line-right': {
        id: 'gui.simulation.device.lineRight',
        defaultMessage: 'Right line sensor',
        description: 'Under the front of a simulated robot car, left and right as the car sees it'
    },
    'sonar': {
        id: 'gui.simulation.device.sonar',
        defaultMessage: 'Ultrasonic sensor',
        description: 'The distance sensor on the front of a simulated robot car'
    },
    'infrared': {
        id: 'gui.simulation.device.infrared',
        defaultMessage: 'Infrared receiver',
        description: 'What receives the remote control on a simulated robot car'
    },
    'lamps': {
        id: 'gui.simulation.device.lampsUnder',
        defaultMessage: 'Lights under the car',
        description: 'Two colour lights on the underside of a simulated robot car'
    }
});

/**
 * @param {object} intl - react-intl's
 * @param {string} id - the device of something on a board or a part: `<item>/<name>`
 * @param {string} name - its name in the module's file
 * @returns {string} its name in the person's language, where there is one
 */
const nameOf = (intl, id, name) => {
    const message = messages[id.slice(id.indexOf('/') + 1)];
    return message ? intl.formatMessage(message) : name;
};

/** What has nothing to press or to see where it sits, or more to say than what is seen there. */
const UNSEEN = [
    'accelerometer', 'amplifier', 'battery', 'bluetooth-adapter', 'card-slot', 'chip-thermometer', 'clock-chip',
    'compass', 'infrared-receiver', 'level-microphone', 'light-sensor', 'line-sensor', 'microbit-motion', 'microphone',
    'pybit-chip', 'radio', 'servo', 'sonar', 'sounder', 'vibration'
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
 * What sits on the board, or on a part, but does not show itself in the flat drawing of that: it is on another side,
 * inside, or has more to it than what is seen.
 * @param {object} intl - react-intl's
 * @param {object} circuit - the simulated hardware (`buildCircuit`)
 * @param {object} host - what it sits on: the `id` of an item, and its `module`
 * @returns {Array<object>} its devices that get a control of their own, named in the person's language
 */
const ownDevices = (intl, circuit, host) => {
    const board = MODULES[host.module];
    const places = Object.fromEntries(insideOf(board).map(({path, pose}) => [innerDevice(host.id, path), pose]));
    return circuit.devices
        .filter(({id, is, module}) => id in places && (
            UNSEEN.includes(is) || sideOf(MODULES[module]) !== sideOf(board) ||
            isHidden(board, {is, module}, places[id])))
        .map(device => Object.assign({}, device, {name: nameOf(intl, device.id, device.name)}));
};

/**
 * Everything there is, with what sits in it: each thing, then its inner modules.
 * @param {object} intl - react-intl's
 * @param {Array<{id: string, module: string, name: string}>} things - what has a card
 * @returns {Array<{id: string, module: string, name: string, card: string}>} `card` is the thing on whose card it is
 */
const devicesInside = (intl, things) => {
    const cards = new Set(things.map(({id}) => id));
    return things.flatMap(({id: card, module, name}) => [
        {id: card, module, name, card},
        ...(MODULES[module] ? insideOf(MODULES[module]) : [])
            .map(({path, use, name: inner}) => {
                const id = innerDevice(card, path);
                return {id, module: use, name: nameOf(intl, id, inner), card};
            })
            .filter(({id}) => !cards.has(id))
    ]);
};

/**
 * @param {string} board - the board's id
 * @param {number} gpio - one of its pins, as the simulator counts them
 * @returns {string} as it is printed on the board
 */
const pinName = (board, gpio) => `${board === 'bbc-microbit' ? 'P' : 'IO'}${gpio}`;

export {ownDevices as default, devicesInside, nameOf, pinName};
