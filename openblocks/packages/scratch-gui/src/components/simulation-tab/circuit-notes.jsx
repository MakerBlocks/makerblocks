/**
 * OpenBlock / MakerBlocks: what the Simulation tab says about single parts of the circuit (docs/design-simulation.md):
 * why a screen stays dark, a loudspeaker is not heard or a microphone hears nothing, and that the computer's own
 * microphone or camera is on.
 */
import PropTypes from 'prop-types';
import React from 'react';
import {defineMessages, useIntl} from 'react-intl';

import {pinName} from './device-names';
import {SENSING} from './sensor-card.jsx';
import {SOUNDING} from '../../lib/simulation/use-sound';
import styles from './simulation-tab.css';

const darkMessages = defineMessages({
    power: {
        id: 'gui.simulation.dark.power',
        defaultMessage: '{name} stays dark: it has no power. Connect VCC to 3V3 and GND to GND.',
        description: 'Note on the Simulation tab: why a screen shows nothing'
    },
    unwired: {
        id: 'gui.simulation.dark.unwired',
        defaultMessage: '{name} stays dark: SDA or SCL is not wired to the board.',
        description: 'Note on the Simulation tab: why a screen shows nothing'
    },
    swapped: {
        id: 'gui.simulation.dark.swapped',
        defaultMessage: '{name} stays dark: SDA and SCL are the wrong way round.',
        description: 'Note on the Simulation tab: why a screen shows nothing'
    },
    pins: {
        id: 'gui.simulation.dark.pins',
        defaultMessage: '{name} stays dark: the program uses I2C on other pins than SDA {sda} and SCL {scl}.',
        description: 'Note on the Simulation tab: why a screen shows nothing. sda, scl: the pins it is wired to'
    },
    address: {
        id: 'gui.simulation.dark.address',
        defaultMessage: '{name} stays dark: its address is {address}, and the program asks for another one.',
        description: 'Note on the Simulation tab: why a screen shows nothing'
    },
    idle: {
        id: 'gui.simulation.dark.idle',
        defaultMessage: '{name} stays dark: the program does not switch it on. Use the block that sets it up.',
        description: 'Note on the Simulation tab: why a screen shows nothing'
    }
});

const soundMessages = defineMessages({
    unwired: {
        id: 'gui.simulation.sound.unwired',
        defaultMessage: '{name} is silent: both of its ends must be connected.',
        description: 'Note on the Simulation tab about a buzzer or loudspeaker'
    },
    wires: {
        id: 'gui.simulation.sound.wires',
        defaultMessage: '{name} gets no sound: its wires LRC, BCLK and DIN must be connected.',
        description: 'Note on the Simulation tab about an I2S amplifier or a Bluetooth adapter'
    },
    current: {
        id: 'gui.simulation.sound.current',
        defaultMessage: '{name} takes more current than a pin can give: a real pin would be damaged. ' +
            'Use an amplifier or a transistor.',
        description: 'Note on the Simulation tab about a loudspeaker wired straight to a pin'
    },
    speed: {
        id: 'gui.simulation.sound.speed',
        defaultMessage: 'There is sound at the speed {speed} only.',
        description: 'Note on the Simulation tab while a circuit with a buzzer runs slower or faster. speed: "1×"'
    }
});

const deafMessages = defineMessages({
    power: {
        id: 'gui.simulation.deaf.power',
        defaultMessage: '{name} hears nothing: it has no power. Connect VDD to 3V3 and GND to GND.',
        description: 'Note on the Simulation tab: why a microphone gives the program no sound'
    },
    unwired: {
        id: 'gui.simulation.deaf.unwired',
        defaultMessage: '{name} hears nothing: SCK, WS or SD is not wired to the board.',
        description: 'Note on the Simulation tab: why a microphone gives the program no sound'
    },
    channel: {
        id: 'gui.simulation.deaf.channel',
        defaultMessage: '{name} hears nothing: connect L/R to GND.',
        description: 'Note on the Simulation tab: why a microphone gives the program no sound'
    },
    pins: {
        id: 'gui.simulation.deaf.pins',
        defaultMessage: '{name} hears nothing: the program uses other pins than SCK {sck}, WS {ws} and SD {sd}.',
        description: 'Note on the Simulation tab: why a microphone gives the program no sound. sck, ws, sd: its pins'
    },
    idle: {
        id: 'gui.simulation.deaf.idle',
        defaultMessage: 'The program does not use {name}. Use the block that sets it up.',
        description: 'Note on the Simulation tab about a microphone the program never read'
    }
});

const liveMessages = defineMessages({
    asking: {
        id: 'gui.simulation.live.asking',
        defaultMessage: 'Allow the browser to use your microphone.',
        description: 'Note on the Simulation tab while the browser asks for the microphone of the computer'
    },
    on: {
        id: 'gui.simulation.live.on',
        defaultMessage: 'Your microphone is on. The sound stays in this browser and is not saved. ' +
            'Stop switches it off.',
        description: 'Note on the Simulation tab while a simulated microphone hears the microphone of the computer. ' +
            'Stop: the button that ends the program'
    },
    refused: {
        id: 'gui.simulation.live.refused',
        defaultMessage: 'The browser does not allow the microphone. You can change that beside the address bar.',
        description: 'Note on the Simulation tab after the person or the browser refused the microphone'
    },
    missing: {
        id: 'gui.simulation.live.missing',
        defaultMessage: 'There is no microphone, or another program uses it.',
        description: 'Note on the Simulation tab when the microphone of the computer cannot be opened'
    },
    insecure: {
        id: 'gui.simulation.live.insecure',
        defaultMessage: 'Your microphone works on a page with https or on localhost only.',
        description: 'Note on the Simulation tab on a page where browsers give no microphone'
    },
    speed: {
        id: 'gui.simulation.live.speed',
        defaultMessage: 'Your microphone is heard at the speed {speed} only.',
        description: 'Note on the Simulation tab while the program runs slower or faster. speed: "1×"'
    }
});

const liveCameraMessages = defineMessages({
    asking: {
        id: 'gui.simulation.liveCamera.asking',
        defaultMessage: 'Allow the browser to use your camera. The program waits for it.',
        description: 'Note on the Simulation tab while the browser asks for the camera of the computer'
    },
    on: {
        id: 'gui.simulation.liveCamera.on',
        defaultMessage: 'Your camera is on. The pictures stay in this browser and are not saved. Stop switches it off.',
        description: 'Note on the Simulation tab while a simulated camera sees what the camera of the computer sees. ' +
            'Stop: the button that ends the program'
    },
    refused: {
        id: 'gui.simulation.liveCamera.refused',
        defaultMessage: 'The browser does not allow the camera. You can change that beside the address bar.',
        description: 'Note on the Simulation tab after the person or the browser refused the camera'
    },
    missing: {
        id: 'gui.simulation.liveCamera.missing',
        defaultMessage: 'There is no camera, or another program uses it.',
        description: 'Note on the Simulation tab when the camera of the computer cannot be opened'
    },
    insecure: {
        id: 'gui.simulation.liveCamera.insecure',
        defaultMessage: 'Your camera works on a page with https or on localhost only.',
        description: 'Note on the Simulation tab on a page where browsers give no camera'
    }
});

const socketMessages = defineMessages({
    display: {
        id: 'gui.simulation.socket.display',
        defaultMessage: 'The program needs a display. Add one on the Wiring tab: its cable goes into DISPLAY, and it ' +
            'needs 5V and GND.',
        description: 'Note on the Simulation tab after a program failed because the board has no display; DISPLAY, ' +
            '5V and GND are printed on the board'
    },
    camera: {
        id: 'gui.simulation.socket.camera',
        defaultMessage: 'The program needs a camera. Add one on the Wiring tab: its cable goes into CAMERA.',
        description: 'Note on the Simulation tab after a program failed because the board has no camera; CAMERA is ' +
            'printed on the board'
    }
});

const blindMessages = defineMessages({
    unwired: {
        id: 'gui.simulation.blind.unwired',
        defaultMessage: '{name} sees nothing: its cable goes into the socket CAMERA of a board.',
        description: 'Note on the Simulation tab about a camera that is not connected; CAMERA is printed on the board'
    },
    late: {
        id: 'gui.simulation.blind.late',
        defaultMessage: 'A picture for {name} did not come in time, so the program got a black one.',
        description: 'Note on the Simulation tab about a simulated camera'
    }
});

const deviceMessages = defineMessages({
    sensorPower: {
        id: 'gui.simulation.sensor.power',
        defaultMessage: '{name} measures nothing: it has no power. Connect its plus pin and GND.',
        description: 'Note on the Simulation tab: why a simulated sensor gives the program no reading'
    },
    sensorVolts: {
        id: 'gui.simulation.sensor.volts',
        defaultMessage: '{name} does not measure: it needs {volts} V or more.',
        description: 'Note on the Simulation tab about a simulated sensor whose supply is too low'
    },
    motorPin: {
        id: 'gui.simulation.motor.pin',
        defaultMessage: '{name} does not turn: a pin is too weak for a motor. Use a motor driver with its own supply.',
        description: 'Note on the Simulation tab about a motor wired straight to a pin of the board'
    },
    motorUnwired: {
        id: 'gui.simulation.motor.unwired',
        defaultMessage: '{name} does not turn: connect both of its wires to a motor driver.',
        description: 'Note on the Simulation tab about a motor with a wire missing'
    },
    chipPower: {
        id: 'gui.simulation.chip.power',
        defaultMessage: '{name} does nothing: it has no power. Connect its plus pin and its ground pin.',
        description: 'Note on the Simulation tab about a chip without a supply'
    },
    chipFeedback: {
        id: 'gui.simulation.chip.feedback',
        defaultMessage: '{name} compares two voltages here. As an amplifier, with its output joined to its minus ' +
            'input, it is not simulated.',
        description: 'Note on the Simulation tab about an operational amplifier with feedback'
    },
    shifterPower: {
        id: 'gui.simulation.shifterPower',
        defaultMessage: '{name} does nothing: connect LV to 3V3, HV to 5V and GND to GND.',
        description: 'Why a simulated logic level converter does not work; LV, HV, 3V3, 5V and GND are pin names'
    },
    baud: {
        id: 'gui.simulation.baud',
        defaultMessage: '{name} shows wrong letters: it works at {baud} baud, and the program uses another speed.',
        description: 'Why what a simulated Bluetooth serial module gets cannot be read'
    },
    stepperFast: {
        id: 'gui.simulation.stepperFast',
        defaultMessage: '{name} does not keep up: the program switches its coils too fast. Wait 1 ms or more after ' +
            'each half step, and 2 ms after a whole one.',
        description: 'Why a simulated stepper motor loses steps'
    },
    paperPanel: {
        id: 'gui.simulation.paper.panel',
        defaultMessage: '{name} has no panel: choose yours in the settings of the part on the Wiring tab.',
        description: 'Note on the Simulation tab about an e-paper driver board; the panel is the e-paper itself'
    },
    paperOff: {
        id: 'gui.simulation.paper.off',
        defaultMessage: '{name} is switched off: connect PWR to 3V3, or to a pin that the program sets high.',
        description: 'Note on the Simulation tab about an e-paper driver board; PWR and 3V3 are pin names'
    },
    screenLight: {
        id: 'gui.simulation.screenLight',
        defaultMessage: '{name} shows a picture, but its backlight is off: connect BL as the setup block says, and ' +
            'set the level that lights it.',
        description: 'Note on the Simulation tab about a colour screen that stays dark; BL is a pin name'
    },
    plainBlock: {
        id: 'gui.simulation.plainBlock',
        defaultMessage: '{name} is only a block here: all its readings are 0.',
        description: 'Note on the Simulation tab: a block in place of a module the simulator does not know was read'
    },
    loadPin: {
        id: 'gui.simulation.load.pin',
        defaultMessage: '{name} does nothing: a pin is too weak for it. Use a transistor and a supply of its own.',
        description: 'Note on the Simulation tab about a solenoid or vibration motor wired straight to a pin'
    },
    loadUnwired: {
        id: 'gui.simulation.load.unwired',
        defaultMessage: '{name} does nothing: connect both of its wires.',
        description: 'Note on the Simulation tab about a solenoid or vibration motor with a wire missing'
    },
    driverPower: {
        id: 'gui.simulation.driver.power',
        defaultMessage: '{name} has no power for its motors. Connect a battery to its motor supply and to GND.',
        description: 'Note on the Simulation tab about a motor driver'
    },
    driverAsleep: {
        id: 'gui.simulation.driver.asleep',
        defaultMessage: '{name} is switched off: its pin SLP or STBY must be high.',
        description: 'Note on the Simulation tab about a motor driver that sleeps'
    }
});

/** The behaviours of chips that only need a supply to work. */
const CHIPS = [
    'backpack', 'bus-switch', 'clock-chip', 'clock-display', 'clocked', 'colour-screen', 'comparator', 'expander',
    'infrared-receiver', 'logic', 'matrix', 'mux', 'paper', 'plain-block', 'sd-card', 'serial-radio', 'stepper',
    'timer', 'touch-pad'
];
/** The sensors that measure what the person sets. */
const MEASURING = ['climate', 'current-sensor', 'dht', 'gauge', 'thermometer'];

/** The message for the reason why a sensor, a motor or its driver does nothing. */
const deviceReason = (is, why) => {
    if (!why) return null;
    if (why === 'baud') return deviceMessages.baud;
    if (why === 'panel') return deviceMessages.paperPanel;
    if (why === 'pwr') return deviceMessages.paperOff;
    if (why === 'light') return deviceMessages.screenLight;
    if (why === 'plain') return deviceMessages.plainBlock;
    if (why === 'fast') return deviceMessages.stepperFast;
    if (is === 'level-shifter') return deviceMessages.shifterPower;
    if (why === 'volts') return deviceMessages.sensorVolts;
    if ([...SENSING, ...MEASURING].includes(is)) return deviceMessages.sensorPower;
    if (is === 'motor') return why === 'pin' ? deviceMessages.motorPin : deviceMessages.motorUnwired;
    if (CHIPS.includes(is)) return why === 'feedback' ? deviceMessages.chipFeedback : deviceMessages.chipPower;
    if (is === 'load') return why === 'pin' ? deviceMessages.loadPin : deviceMessages.loadUnwired;
    if (is === 'bridge') return why === 'power' ? deviceMessages.driverPower : deviceMessages.driverAsleep;
    return null;
};

const reachName = (board, reach) => (reach && 'gpio' in reach ? pinName(board, reach.gpio) : '–');

/**
 * Why a screen shows or a microphone hears nothing, once that is known: a program may take its time to set one up.
 * @param {object} state - the part's state
 * @param {string} status - `status` of the run
 * @returns {?string} a key of darkMessages or deafMessages
 */
const lateReason = (state, status) => {
    if (!state || state.on || !state.why || status === 'stopped') return null;
    return state.why === 'idle' && status !== 'ended' ? null : state.why;
};

/** What a program without a display or a camera fails with (dsi_panel.py and the camera driver of the firmware). */
const SOCKETS = [
    [/no .*(?:display|panel) on the DISPLAY connector/, socketMessages.display],
    [/no camera on the CAMERA connector/, socketMessages.camera]
];

const CircuitNotes = ({camera, circuit, microphone, speed, view}) => {
    const intl = useIntl();
    const notes = SOCKETS.filter(([failure]) => failure.test(view.error))
        .map(([, message]) => intl.formatMessage(message));
    if (camera !== 'off') notes.push(intl.formatMessage(liveCameraMessages[camera]));
    if (microphone !== 'off') notes.push(intl.formatMessage(liveMessages[microphone]));
    if (microphone === 'on' && speed !== 1) {
        notes.push(intl.formatMessage(liveMessages.speed, {speed: `${intl.formatNumber(1)}×`}));
    }
    if (speed !== 1 && circuit.devices.some(({is}) => SOUNDING.includes(is))) {
        notes.push(intl.formatMessage(soundMessages.speed, {speed: `${intl.formatNumber(1)}×`}));
    }
    circuit.devices.forEach(({id, is, name, pins, settings}) => {
        const state = view.states[id];
        if (SOUNDING.includes(is) && state && state.why && view.status !== 'stopped') {
            notes.push(intl.formatMessage(soundMessages[is === 'sounder' ? state.why : 'wires'], {name}));
        }
        const reason = view.status === 'stopped' ? null : deviceReason(is, state && state.why);
        if (reason) {
            notes.push(intl.formatMessage(reason, {
                name, volts: intl.formatNumber(settings.needs || 0), baud: String(settings.baud)
            }));
        }
        if (is === 'camera' && state && state.why && view.status !== 'stopped') {
            notes.push(intl.formatMessage(blindMessages[state.why], {name}));
        }
        if (is === 'microphone') {
            // the board's own microphone is there whether the program needs it or not
            const deaf = id.includes('/') ? null : lateReason(state, view.status);
            if (deaf) {
                notes.push(intl.formatMessage(deafMessages[deaf], {
                    name,
                    sck: reachName(circuit.board, pins.SCK),
                    ws: reachName(circuit.board, pins.WS),
                    sd: reachName(circuit.board, pins.SD)
                }));
            }
        }
        if (is !== 'ssd1306') return;
        const why = lateReason(state, view.status);
        if (!why) return;
        notes.push(intl.formatMessage(darkMessages[why], {
            name,
            sda: reachName(circuit.board, pins.SDA),
            scl: reachName(circuit.board, pins.SCL),
            address: `0x${Number(settings.address).toString(16)
                .toUpperCase()}`
        }));
    });
    return notes.map(text => (
        <p
            className={styles.note}
            data-testid="simulation-circuit-note"
            key={text}
        >
            {text}
        </p>
    ));
};
CircuitNotes.propTypes = {
    /** The computer's own camera (`useCamera`) */
    camera: PropTypes.string.isRequired,
    circuit: PropTypes.shape({devices: PropTypes.arrayOf(PropTypes.object)}).isRequired,
    /** The computer's own microphone (`useMicrophone`) */
    microphone: PropTypes.string.isRequired,
    speed: PropTypes.number.isRequired,
    view: PropTypes.shape({states: PropTypes.objectOf(PropTypes.object), status: PropTypes.string}).isRequired
};

export default CircuitNotes;
