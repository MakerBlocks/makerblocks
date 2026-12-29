/**
 * OpenBlock / MakerBlocks: the control of a simulated motion sensor (docs/design-simulation.md): how its board lies in
 * the 3D world, or how the person tilts it here, and a button that shakes it.
 */
import PropTypes from 'prop-types';
import React, {useCallback} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';

import {SourceMenu} from './sensor-card.jsx';
import styles from './simulation-tab.css';

const messages = defineMessages({
    right: {
        id: 'gui.simulation.tilt.right',
        defaultMessage: 'Tilt to the right',
        description: 'Label of the slider that tilts a simulated board to its right side, or to its left below zero'
    },
    front: {
        id: 'gui.simulation.tilt.front',
        defaultMessage: 'Tilt forward',
        description: 'Label of the slider that tilts a simulated board to its top edge, or backward below zero'
    }
});

/** The two tilts of a reading, and how far each goes in degrees. */
const TILTS = [{key: 'right', most: 90}, {key: 'front', most: 180}];
const LYING = [0, 0];

const Tilt = ({degrees, index, isByHand, onTilt}) => {
    const intl = useIntl();
    const {key, most} = TILTS[index];
    const handleChange = useCallback(event => onTilt(index, Number(event.target.value)), [index, onTilt]);
    return (
        <label className={styles.tilt}>
            {intl.formatMessage(messages[key])}
            {isByHand ? (
                <input
                    className={styles.slider}
                    data-testid={`simulation-tilt-${key}`}
                    max={most}
                    min={-most}
                    step="5"
                    type="range"
                    value={degrees}
                    onChange={handleChange}
                />
            ) : null}
            <span>
                <FormattedMessage
                    defaultMessage="{angle}°"
                    description="The angle a simulated servo is at"
                    id="gui.simulation.angle"
                    values={{angle: intl.formatNumber(degrees, {maximumFractionDigits: 0})}}
                />
            </span>
        </label>
    );
};
Tilt.propTypes = {
    degrees: PropTypes.number.isRequired,
    index: PropTypes.number.isRequired,
    isByHand: PropTypes.bool.isRequired,
    /** Gets which tilt it is and its new angle */
    onTilt: PropTypes.func.isRequired
};

const TiltCard = ({device, state, onFeed, onSet}) => {
    const {source = 'world', reading = LYING} = state;
    const handleSource = useCallback(next => {
        onSet(device.id, next === 'hand' ? {source: next, reading} : {source: next});
    }, [device.id, onSet, reading]);
    const handleTilt = useCallback((index, degrees) => {
        onSet(device.id, {source: 'hand', reading: reading.map((n, i) => (i === index ? degrees : n))});
    }, [device.id, onSet, reading]);
    const handleShake = useCallback(() => onFeed(device.id, {shake: true}), [device.id, onFeed]);
    return (
        <div className={styles.sensor}>
            <SourceMenu
                source={source}
                onChange={handleSource}
            />
            {TILTS.map(({key}, index) => (
                <Tilt
                    degrees={reading[index]}
                    index={index}
                    isByHand={source === 'hand'}
                    key={key}
                    onTilt={handleTilt}
                />
            ))}
            <button
                aria-pressed={state.isShaking === true}
                className={styles.button}
                data-testid="simulation-shake"
                type="button"
                onClick={handleShake}
            >
                <FormattedMessage
                    defaultMessage="Shake"
                    description="Button that shakes a simulated board, for its motion sensor"
                    id="gui.simulation.tilt.shake"
                />
            </button>
        </div>
    );
};
TiltCard.propTypes = {
    device: PropTypes.shape({id: PropTypes.string}).isRequired,
    /** Gives the device something that lasts a moment */
    onFeed: PropTypes.func.isRequired,
    onSet: PropTypes.func.isRequired,
    state: PropTypes.objectOf(PropTypes.any).isRequired
};

export default TiltCard;
