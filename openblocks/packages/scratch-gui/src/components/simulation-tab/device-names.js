/**
 * OpenBlock / MakerBlocks: what sits on a simulated board and has a control of its own, by its name.
 */
import {MODULES} from '@makerblocks/simulator';
import {defineMessages} from 'react-intl';

import {sideOf} from '../../lib/simulation/sides';

const messages = defineMessages({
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
    }
});

/**
 * What sits on the board but is not to be seen in the board's flat drawing, as that shows another side.
 * @param {object} intl - react-intl's
 * @param {object} circuit - the simulated hardware (`buildCircuit`)
 * @returns {Array<object>} its devices that get a control of their own, named in the person's language
 */
const ownDevices = (intl, circuit) => circuit.devices
    .filter(({id, module}) => id.startsWith('board/') &&
        sideOf(MODULES[module]) !== sideOf(MODULES[circuit.board]))
    .map(device => Object.assign({}, device, messages[device.id] && {name: intl.formatMessage(messages[device.id])}));

export default ownDevices;
