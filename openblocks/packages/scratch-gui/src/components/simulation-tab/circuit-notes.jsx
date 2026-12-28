/**
 * OpenBlock / MakerBlocks: what the Simulation tab says about single parts of the circuit (docs/design-simulation.md):
 * why a screen stays dark.
 */
import PropTypes from 'prop-types';
import React from 'react';
import {defineMessages, useIntl} from 'react-intl';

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

const pinName = reach => (reach && 'gpio' in reach ? `IO${reach.gpio}` : '–');

/**
 * Why a screen shows nothing, once that is known: a program may take its time to switch one on.
 * @param {object} state - the screen's state
 * @param {string} status - `status` of the run
 * @returns {?string} a key of darkMessages
 */
const darkReason = (state, status) => {
    if (!state || state.on || !state.why || status === 'stopped') return null;
    return state.why === 'idle' && status !== 'ended' ? null : state.why;
};

const CircuitNotes = ({circuit, view}) => {
    const intl = useIntl();
    const notes = [];
    circuit.devices.forEach(({id, is, name, pins, settings}) => {
        if (is !== 'ssd1306') return;
        const why = darkReason(view.states[id], view.status);
        if (!why) return;
        notes.push(intl.formatMessage(darkMessages[why], {
            name,
            sda: pinName(pins.SDA),
            scl: pinName(pins.SCL),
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
    circuit: PropTypes.shape({devices: PropTypes.arrayOf(PropTypes.object)}).isRequired,
    view: PropTypes.shape({states: PropTypes.objectOf(PropTypes.object), status: PropTypes.string}).isRequired
};

export default CircuitNotes;
