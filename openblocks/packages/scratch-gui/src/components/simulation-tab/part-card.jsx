/**
 * OpenBlock / MakerBlocks: what a simulated basic part does (docs/design-simulation.md): whether a transistor conducts,
 * what a relay joins, what a regulator gives, and sliders for what is around a sensor.
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback} from 'react';
import {defineMessages, useIntl} from 'react-intl';
import {QUANTITIES} from '@makerblocks/simulator';

import styles from './simulation-tab.css';

const messages = defineMessages({
    conducts: {
        id: 'gui.simulation.part.conducts',
        defaultMessage: 'Conducts',
        description: 'A simulated transistor, diode or optocoupler lets a current through'
    },
    conductsNot: {
        id: 'gui.simulation.part.conductsNot',
        defaultMessage: 'Does not conduct',
        description: 'A simulated transistor, diode or optocoupler lets no current through'
    },
    joined: {
        id: 'gui.simulation.part.joined',
        defaultMessage: '{one} is connected to {other}',
        description: 'Which contacts of a simulated relay or switch touch, such as "COM is connected to NO"'
    },
    switchedOn: {
        id: 'gui.simulation.part.switchedOn',
        defaultMessage: 'Switched on',
        description: 'A simulated solenoid gets enough voltage to pull'
    },
    switchedOff: {
        id: 'gui.simulation.part.switchedOff',
        defaultMessage: 'Switched off',
        description: 'A simulated solenoid does not get enough voltage to pull'
    },
    gives: {
        id: 'gui.simulation.part.gives',
        defaultMessage: 'Gives {volts} V',
        description: 'The voltage at the output of a simulated voltage regulator'
    },
    givesNothing: {
        id: 'gui.simulation.part.givesNothing',
        defaultMessage: 'Has no input voltage',
        description: 'A simulated voltage regulator without a supply'
    },
    tooLow: {
        id: 'gui.simulation.part.tooLow',
        defaultMessage: 'Too little: its input voltage is too low.',
        description: 'Warning at a simulated voltage regulator'
    },
    atRest: {
        id: 'gui.simulation.part.atRest',
        defaultMessage: 'What it does to a changing voltage is not simulated.',
        description: 'Note at a simulated coil'
    },
    atRestCapacitor: {
        id: 'gui.simulation.part.atRestCapacitor',
        defaultMessage: 'It sets the time of a 555 timer. What else it does to a changing voltage is not simulated.',
        description: 'Note at a simulated capacitor'
    },
    high: {
        id: 'gui.simulation.part.high',
        defaultMessage: 'High: {pins}',
        description: 'The outputs of a simulated chip that are high, such as "High: QA QC"'
    },
    allLow: {
        id: 'gui.simulation.part.allLow',
        defaultMessage: 'No output is high',
        description: 'What a simulated logic chip gives'
    },
    noChannel: {
        id: 'gui.simulation.part.noChannel',
        defaultMessage: 'No channel is connected',
        description: 'A simulated multiplexer is switched off'
    },
    frequency: {
        id: 'gui.simulation.part.frequency',
        defaultMessage: '{frequency} times a second',
        description: 'How often a simulated 555 timer switches its output on and off'
    },
    amperes: {
        id: 'gui.simulation.part.amperes',
        defaultMessage: '{current} A',
        description: 'The current that a simulated current sensor measures'
    },
    level: {
        id: 'gui.simulation.part.level',
        defaultMessage: 'Switches at',
        description: 'Label of a slider: the screw on a sensor board that sets when its digital output switches'
    },
    levelOf: {
        id: 'gui.simulation.part.levelOf',
        defaultMessage: 'Switching level of {name}',
        description: 'Accessibility label of the slider for the screw on a sensor board'
    },
    angle: {
        id: 'gui.simulation.angle',
        defaultMessage: '{angle}°',
        description: 'The angle a simulated servo is at'
    },
    stick: {
        id: 'gui.simulation.part.stick',
        defaultMessage: 'Drag the stick or use the arrow keys. A click presses it.',
        description: 'How to use a simulated joystick'
    },
    refreshing: {
        id: 'gui.simulation.part.refreshing',
        defaultMessage: 'The new picture is coming …',
        description: 'A simulated e-paper display refreshes, which takes from half a second to half a minute'
    },
    around: {
        id: 'gui.simulation.part.around',
        defaultMessage: '{quantity} at {name}',
        description: 'Accessibility label of a slider: what there is around a sensor, such as "Temperature at DHT11"'
    },
    hectopascal: {
        id: 'gui.simulation.part.hectopascal',
        defaultMessage: '{value} hPa',
        description: 'The air pressure at a simulated sensor'
    }
});

const quantityMessages = defineMessages({
    temperature: {
        id: 'gui.simulation.quantity.temperature',
        defaultMessage: 'Temperature',
        description: 'What a simulated sensor measures'
    },
    humidity: {
        id: 'gui.simulation.quantity.humidity',
        defaultMessage: 'Air humidity',
        description: 'What a simulated sensor measures'
    },
    pressure: {
        id: 'gui.simulation.quantity.pressure',
        defaultMessage: 'Air pressure',
        description: 'What a simulated sensor measures'
    },
    moisture: {
        id: 'gui.simulation.quantity.moisture',
        defaultMessage: 'Water in the soil',
        description: 'What a simulated soil moisture sensor measures, in percent'
    },
    rain: {
        id: 'gui.simulation.quantity.rain',
        defaultMessage: 'Rain on the plate',
        description: 'How much of the plate of a simulated rain sensor is wet, in percent'
    },
    water: {
        id: 'gui.simulation.quantity.water',
        defaultMessage: 'Water level',
        description: 'How deep a simulated water level sensor is in water'
    },
    gas: {
        id: 'gui.simulation.quantity.gas',
        defaultMessage: 'Gas in the air',
        description: 'What a simulated gas sensor measures, in percent of the most it can tell'
    },
    flame: {
        id: 'gui.simulation.quantity.flame',
        defaultMessage: 'Flame',
        description: 'How strong a flame is in front of a simulated flame sensor, in percent'
    },
    bend: {
        id: 'gui.simulation.quantity.bend',
        defaultMessage: 'Bent by',
        description: 'How far a simulated flex sensor is bent, in degrees'
    },
    force: {
        id: 'gui.simulation.quantity.force',
        defaultMessage: 'Pressed with',
        description: 'How hard a simulated force sensor is pressed, as a weight in grams'
    }
});

const UNITS = {temperature: 'celsius', water: 'millimeter', bend: 'degree', force: 'gram'};

const formatQuantity = (intl, quantity, value) => {
    if (quantity === 'pressure') {
        return intl.formatMessage(messages.hectopascal, {value: intl.formatNumber(value, {useGrouping: false})});
    }
    if (UNITS[quantity]) return intl.formatNumber(value, {style: 'unit', unit: UNITS[quantity]});
    return intl.formatNumber(value / 100, {style: 'percent'});
};

const QuantitySlider = ({device, quantity, value, onSet}) => {
    const intl = useIntl();
    const {least, most} = QUANTITIES[quantity];
    const handleChange = useCallback(event => {
        onSet(device.id, {readings: {[quantity]: Number(event.target.value)}});
    }, [device.id, onSet, quantity]);
    const name = intl.formatMessage(quantityMessages[quantity]);
    return (
        <div className={styles.sensor}>
            <span>{name}</span>
            <input
                aria-label={intl.formatMessage(messages.around, {name: device.name, quantity: name})}
                className={styles.slider}
                max={most}
                min={least}
                step={most - least > 1000 ? 10 : 1}
                type="range"
                value={value}
                onChange={handleChange}
            />
            <span>{formatQuantity(intl, quantity, value)}</span>
        </div>
    );
};
const DEVICE = PropTypes.shape({
    id: PropTypes.string,
    is: PropTypes.string,
    name: PropTypes.string,
    settings: PropTypes.objectOf(PropTypes.any)
});
QuantitySlider.propTypes = {
    device: DEVICE.isRequired,
    onSet: PropTypes.func.isRequired,
    quantity: PropTypes.string.isRequired,
    value: PropTypes.number.isRequired
};

/** Sliders for everything a sensor measures that the 3D world does not have. */
const QuantitySliders = ({device, state, onSet}) => (device.settings.measures.map(quantity => (
    <QuantitySlider
        device={device}
        key={quantity}
        quantity={quantity}
        value={state.readings ? state.readings[quantity] : QUANTITIES[quantity].usual}
        onSet={onSet}
    />
)));
QuantitySliders.propTypes = {
    device: DEVICE.isRequired,
    onSet: PropTypes.func.isRequired,
    state: PropTypes.objectOf(PropTypes.any).isRequired
};

/** The screw that sets when the digital output of a sensor board switches. */
const LevelSlider = ({device, state, onSet}) => {
    const intl = useIntl();
    const {position = 0.5} = state;
    const handleChange = useCallback(event => {
        onSet(device.id, {position: Number(event.target.value) / 100});
    }, [device.id, onSet]);
    return (
        <div className={styles.sensor}>
            <span>{intl.formatMessage(messages.level)}</span>
            <input
                aria-label={intl.formatMessage(messages.levelOf, {name: device.name})}
                className={styles.slider}
                max="100"
                min="0"
                type="range"
                value={Math.round(position * 100)}
                onChange={handleChange}
            />
            <span>{intl.formatNumber(position, {style: 'percent'})}</span>
        </div>
    );
};
LevelSlider.propTypes = {
    device: DEVICE.isRequired,
    onSet: PropTypes.func.isRequired,
    state: PropTypes.objectOf(PropTypes.any).isRequired
};

const joined = (intl, other, one = 'COM') => intl.formatMessage(messages.joined, {one, other});
const outputs = (intl, {high}) => (high ? intl.formatMessage(messages.high, {pins: high}) :
    intl.formatMessage(messages.allLow));
const gives = (intl, volts) =>
    intl.formatMessage(messages.gives, {volts: intl.formatNumber(volts, {maximumFractionDigits: 2})});
const conducts = (intl, {isOn}) => intl.formatMessage(isOn ? messages.conducts : messages.conductsNot);

/** For each basic part with something to say: what it does now. */
const DOES = {
    'transistor': conducts,
    'mosfet': conducts,
    'diode': conducts,
    'optocoupler': conducts,
    'relay': (intl, {isOn}) => joined(intl, isOn ? 'NO' : 'NC'),
    'levers': (intl, {levers}, {isDouble}) => (isDouble ? joined(intl, levers && levers['1'] ? 'L2' : 'L1') : null),
    'load': (intl, {isOn}) => intl.formatMessage(isOn ? messages.switchedOn : messages.switchedOff),
    'regulator': (intl, {volts}) => (typeof volts === 'number' ?
        gives(intl, volts) : intl.formatMessage(messages.givesNothing)),
    'gauge': (intl, {volts}) => (typeof volts === 'number' ? gives(intl, volts) : null),
    'current-sensor': (intl, {amps = 0}) =>
        intl.formatMessage(messages.amperes, {current: intl.formatNumber(amps, {maximumFractionDigits: 3})}),
    'at-rest': (intl, state, {isOpen}) => intl.formatMessage(isOpen ? messages.atRestCapacitor : messages.atRest),
    'logic': outputs,
    'clocked': outputs,
    'comparator': outputs,
    'timer': (intl, state) => [
        outputs(intl, state),
        state.frequency ? intl.formatMessage(messages.frequency, {
            frequency: intl.formatNumber(state.frequency, {maximumSignificantDigits: 3})
        }) : null
    ].filter(Boolean).join(' · '),
    'expander': outputs,
    'bus-switch': (intl, state) => (state.joined ?
        joined(intl, state.joined.replace(/\d/g, 'SD$&/SC$&').replace(/ /g, ', '), 'SDA/SCL') :
        intl.formatMessage(messages.noChannel)),
    'paper': (intl, {isBusy}) => (isBusy ? intl.formatMessage(messages.refreshing) : null),
    'stick': intl => intl.formatMessage(messages.stick),
    'stepper': (intl, {to = 90}) => intl.formatMessage(messages.angle, {
        angle: intl.formatNumber(to - 90, {maximumFractionDigits: 1})
    }),
    'mux': (intl, state, {common}) => (state.joined ? joined(intl, state.joined, common) :
        intl.formatMessage(messages.noChannel))
};

/** The behaviours that this readout is for. */
const DOING = Object.keys(DOES);

const PartReadout = ({device, state}) => {
    const intl = useIntl();
    return (
        <span className={classNames({[styles.tooMuch]: state.isLow})}>
            {DOES[device.is](intl, state, device.settings)}
            {state.isLow ? <div>{intl.formatMessage(messages.tooLow)}</div> : null}
        </span>
    );
};
PartReadout.propTypes = {
    device: DEVICE.isRequired,
    state: PropTypes.objectOf(PropTypes.any).isRequired
};

export {PartReadout as default, DOING, LevelSlider, QuantitySliders};
