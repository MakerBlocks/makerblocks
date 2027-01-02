/**
 * OpenBlock / MakerBlocks: the control of a simulated sensor (docs/design-simulation.md): what it measures in the 3D
 * world, or what the person sets by hand.
 */
import PropTypes from 'prop-types';
import React, {useCallback} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';
import {SENSOR_SOURCES} from '@makerblocks/simulator';

import styles from './simulation-tab.css';

const messages = defineMessages({
    source: {
        id: 'gui.simulation.sensor.source',
        defaultMessage: 'Measures',
        description: 'Label of the menu: where a simulated sensor gets its reading from'
    },
    world: {
        id: 'gui.simulation.sensor.world',
        defaultMessage: 'The 3D world',
        description: 'A simulated sensor measures what is around it in the 3D view'
    },
    hand: {
        id: 'gui.simulation.sensor.hand',
        defaultMessage: 'What I set here',
        description: 'A simulated sensor measures what the person sets with a slider'
    },
    reading: {
        id: 'gui.simulation.sensor.reading',
        defaultMessage: 'Reading of {name}',
        description: 'Accessibility label of the control that sets what a simulated sensor measures'
    },
    cells: {
        id: 'gui.simulation.sensor.cells',
        defaultMessage: 'Distances as the sensor sees them: the redder, the nearer',
        description: 'What the small picture of a simulated sensor shows that measures distances in 8 x 8 directions'
    },
    nothing: {
        id: 'gui.simulation.sensor.nothing',
        defaultMessage: 'Nothing in range',
        description: 'A simulated distance or color sensor has nothing in front of it'
    },
    reflects: {
        id: 'gui.simulation.sensor.reflects',
        defaultMessage: '{share} of the light comes back',
        description: 'What a simulated line sensor sees of the floor; {share} is a percentage: little over a black line'
    },
    lux: {
        id: 'gui.simulation.sensor.lux',
        defaultMessage: '{lux} lx',
        description: 'The brightness at a simulated light sensor, in lux'
    },
    moves: {
        id: 'gui.simulation.sensor.moves',
        defaultMessage: 'Something moves',
        description: 'What a simulated motion sensor sees'
    },
    still: {
        id: 'gui.simulation.sensor.still',
        defaultMessage: 'Nothing moves',
        description: 'What a simulated motion sensor sees'
    },
    magnet: {
        id: 'gui.simulation.sensor.magnet',
        defaultMessage: 'A magnet is near',
        description: 'What a simulated reed switch or Hall sensor feels'
    },
    noMagnet: {
        id: 'gui.simulation.sensor.noMagnet',
        defaultMessage: 'No magnet near',
        description: 'What a simulated reed switch or Hall sensor feels'
    },
    heading: {
        id: 'gui.simulation.sensor.heading',
        defaultMessage: '{angle}°, 0° is north',
        description: 'Where the top edge of a simulated board points; north is the back of the 3D world'
    },
    tipped: {
        id: 'gui.simulation.sensor.tipped',
        defaultMessage: 'Tipped over',
        description: 'A simulated tilt switch lies on its side'
    },
    upright: {
        id: 'gui.simulation.sensor.upright',
        defaultMessage: 'Upright',
        description: 'A simulated tilt switch stands'
    }
});

const distance = most => ({
    first: 200,
    most,
    text: (intl, reading) => intl.formatNumber(reading / 10,
        {maximumFractionDigits: 1, style: 'unit', unit: 'centimeter'})
});

/**
 * For each kind of sensor what it reads before the first look, and how a reading is said. `most` is the end of a
 * slider; `toSlider` and `fromSlider` are for one whose steps grow.
 */
const KINDS = {
    'sonar': distance(4000),
    'laser': distance(2000),
    'distance-grid': distance(4000),
    'line-sensor': {
        first: 0.8,
        most: 1,
        text: (intl, reading) => intl.formatMessage(messages.reflects,
            {share: intl.formatNumber(reading, {style: 'percent'})})
    },
    'light-sensor': {
        first: 300,
        most: 4,
        toSlider: lux => Math.log10(Math.max(1, lux)),
        fromSlider: value => (value === 0 ? 0 : Math.round(10 ** value)),
        text: (intl, reading) => intl.formatMessage(messages.lux, {lux: intl.formatNumber(reading)})
    },
    'compass': {
        first: 0,
        most: 359,
        step: 1,
        text: (intl, reading) => intl.formatMessage(messages.heading, {angle: intl.formatNumber(reading)})
    },
    'colour-sensor': {first: '#e0443a'},
    'motion-sensor': {
        first: false,
        text: (intl, reading) => intl.formatMessage(reading ? messages.moves : messages.still)
    },
    'magnet-switch': {
        first: false,
        text: (intl, reading) => intl.formatMessage(reading ? messages.magnet : messages.noMagnet)
    },
    'tilt-switch': {
        first: false,
        text: (intl, reading) => intl.formatMessage(reading ? messages.tipped : messages.upright)
    }
};

/** The behaviours that this card is for. */
const SENSING = Object.keys(KINDS);

/** Sets a reading: a slider, a colour, or a box to tick. */
const HandControl = ({device, reading, onReading}) => {
    const intl = useIntl();
    const {most, fromSlider, step = most / 200, toSlider, text} = KINDS[device.is];
    const handleNumber = useCallback(event => {
        const value = Number(event.target.value);
        onReading(fromSlider ? fromSlider(value) : value);
    }, [fromSlider, onReading]);
    const handleColor = useCallback(event => onReading(event.target.value), [onReading]);
    const handleTick = useCallback(event => onReading(event.target.checked), [onReading]);
    const label = intl.formatMessage(messages.reading, {name: device.name});
    if (most) {
        return (
            <input
                aria-label={label}
                className={styles.slider}
                max={most}
                min="0"
                step={step}
                type="range"
                value={toSlider ? toSlider(reading) : reading}
                onChange={handleNumber}
            />
        );
    }
    if (device.is === 'colour-sensor') {
        return (
            <input
                aria-label={label}
                type="color"
                value={reading}
                onChange={handleColor}
            />
        );
    }
    return (
        <label className={styles.fixed}>
            <input
                checked={reading}
                type="checkbox"
                onChange={handleTick}
            />
            {text(intl, true)}
        </label>
    );
};
const READING = PropTypes.oneOfType([PropTypes.bool, PropTypes.number, PropTypes.string]);
const DEVICE = PropTypes.shape({id: PropTypes.string, is: PropTypes.string, name: PropTypes.string});
HandControl.propTypes = {
    device: DEVICE.isRequired,
    onReading: PropTypes.func.isRequired,
    reading: READING
};

/** Where a sensor gets its reading from. */
const SourceMenu = ({source, onChange}) => {
    const intl = useIntl();
    const handleChange = useCallback(event => onChange(event.target.value), [onChange]);
    return (
        <label className={styles.selected}>
            {intl.formatMessage(messages.source)}
            <select
                data-testid="simulation-sensor-source"
                value={source}
                onChange={handleChange}
            >
                {SENSOR_SOURCES.map(name => (
                    <option
                        key={name}
                        value={name}
                    >
                        {intl.formatMessage(messages[name])}
                    </option>
                ))}
            </select>
        </label>
    );
};
SourceMenu.propTypes = {
    /** Gets 'world' or 'hand' */
    onChange: PropTypes.func.isRequired,
    source: PropTypes.string.isRequired
};

/** Red for near, blue for far, dark for nothing; near things differ more than far ones. */
const colorOfDistance = mm => (mm === null ? '#20242e' :
    `hsl(${Math.round(230 * Math.sqrt(Math.min(1, mm / 4000)))}, 80%, 55%)`);

/** The distances in every direction of a distance grid, from the top left as the sensor sees them. */
const DistanceCells = ({cells}) => {
    const title = useIntl().formatMessage(messages.cells);
    const side = Math.sqrt(cells.length);
    return (
        <svg
            aria-label={title}
            className={styles.distanceCells}
            data-testid="simulation-distance-cells"
            role="img"
            viewBox={`0 0 ${side} ${side}`}
        >
            <title>{title}</title>
            {cells.map((mm, i) => (
                <rect
                    fill={colorOfDistance(mm)}
                    height="0.94"
                    key={i}
                    width="0.94"
                    x={i % side}
                    y={Math.floor(i / side)}
                />
            ))}
        </svg>
    );
};
DistanceCells.propTypes = {
    /** Millimetres, null for nothing in reach */
    cells: PropTypes.arrayOf(PropTypes.number).isRequired
};

const SensorCard = ({device, state, onSet}) => {
    const intl = useIntl();
    const {source = 'world', reading, cells} = state;
    const {first, most, text} = KINDS[device.is];
    const isByHand = source === 'hand';
    const known = reading === null || typeof reading === 'undefined' ? first : reading;
    const handleSource = useCallback(next => {
        onSet(device.id, next === 'hand' ? {source: 'hand', reading: known} : {source: 'world'});
    }, [device.id, known, onSet]);
    const handleReading = useCallback(next => onSet(device.id, {source: 'hand', reading: next}), [device.id, onSet]);
    // a box to tick says itself what it means
    const isSaid = typeof reading !== 'undefined' && (!isByHand || most || device.is === 'colour-sensor');
    return (
        <div className={styles.sensor}>
            <SourceMenu
                source={source}
                onChange={handleSource}
            />
            {isByHand ? (
                <HandControl
                    device={device}
                    reading={known}
                    onReading={handleReading}
                />
            ) : null}
            {cells ? <DistanceCells cells={cells} /> : null}
            {isSaid && reading === null ? <span>{intl.formatMessage(messages.nothing)}</span> : null}
            {isSaid && reading !== null && text ? <span>{text(intl, reading)}</span> : null}
            {isSaid && reading !== null && !text ? (
                <span
                    className={styles.seenColor}
                    style={{background: reading}}
                    title={reading}
                />
            ) : null}
        </div>
    );
};
SensorCard.propTypes = {
    device: DEVICE.isRequired,
    onSet: PropTypes.func.isRequired,
    state: PropTypes.objectOf(PropTypes.any).isRequired
};

/** What a simulated motor does. */
const MotorReadout = ({state, turning}) => {
    const intl = useIntl();
    const isBlocked = Boolean(turning && turning.isBlocked);
    return (
        <span className={isBlocked ? styles.tooMuch : null}>
            {typeof state.volts === 'number' ? (
                <FormattedMessage
                    defaultMessage="{volts} V, up to {speed} turns a minute"
                    description="What a simulated motor gets, and how fast it turns when nothing holds it back"
                    id="gui.simulation.motor"
                    values={{
                        volts: intl.formatNumber(state.volts, {maximumFractionDigits: 1}),
                        speed: Math.abs(state.rpm)
                    }}
                />
            ) : (
                <FormattedMessage
                    defaultMessage="No voltage"
                    description="A simulated motor whose driver lets go of it, or that is not connected"
                    id="gui.simulation.motorOff"
                />
            )}
            {isBlocked ? (
                <div>
                    <FormattedMessage
                        defaultMessage="Blocked: it is not strong enough to turn on. A real motor gets hot."
                        description="Warning at a simulated motor that pushes against something and stands still"
                        id="gui.simulation.motorBlocked"
                    />
                </div>
            ) : null}
        </span>
    );
};
MotorReadout.propTypes = {
    state: PropTypes.objectOf(PropTypes.any).isRequired,
    turning: PropTypes.shape({isBlocked: PropTypes.bool})
};

export {SensorCard as default, MotorReadout, SENSING, SourceMenu};
