/**
 * OpenBlock / MakerBlocks: the control of a simulated touch screen (docs/design-simulation.md): a gesture from a menu,
 * made by a finger of its own. The program sees what it would see of a real one.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useState} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';

import {KEYS, KeyField, whatName} from './key-field.jsx';
import styles from './simulation-tab.css';

const messages = defineMessages({
    gesture: {
        id: 'gui.simulation.gesture.menu',
        defaultMessage: 'Gesture',
        description: 'Label of the menu with what a finger can do on a simulated touch screen, such as swipe up'
    }
});

const GestureCard = ({board, device, isRunning, onFeed}) => {
    const intl = useIntl();
    const gestures = board.targets.filter(target => target.card === device && target.does === 'gesture');
    const [chosen, setChosen] = useState('swipe-up');
    const panel = gestures.length ? gestures[0].device : null;
    const handleChange = useCallback(event => setChosen(event.target.value), []);
    const handleDo = useCallback(() => onFeed(panel, {gesture: chosen}), [chosen, onFeed, panel]);
    if (!gestures.length) return null;
    return (
        <div className={styles.gesture}>
            <select
                aria-label={intl.formatMessage(messages.gesture)}
                data-testid="simulation-gesture"
                value={chosen}
                onChange={handleChange}
            >
                {gestures.map(target => (
                    <option
                        key={target.what}
                        value={target.what}
                    >
                        {whatName(intl, target)}
                    </option>
                ))}
            </select>
            <button
                className={styles.button}
                data-testid="simulation-do-gesture"
                disabled={!isRunning}
                type="button"
                onClick={handleDo}
            >
                <FormattedMessage
                    defaultMessage="Do it"
                    description="Button that makes the chosen gesture on a simulated touch screen"
                    id="gui.simulation.gesture.do"
                />
            </button>
            <KeyField
                board={board}
                key={chosen}
                target={gestures.find(({what}) => what === chosen)}
            />
        </div>
    );
};
GestureCard.propTypes = {
    board: KEYS.isRequired,
    /** The device on whose card it is */
    device: PropTypes.string.isRequired,
    isRunning: PropTypes.bool.isRequired,
    onFeed: PropTypes.func.isRequired
};

export default GestureCard;
