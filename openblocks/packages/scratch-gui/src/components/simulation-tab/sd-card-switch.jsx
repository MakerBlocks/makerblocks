/**
 * OpenBlock / MakerBlocks: takes the memory card out of a simulated slot, and puts it in again.
 */
import PropTypes from 'prop-types';
import React, {useCallback} from 'react';
import {FormattedMessage} from 'react-intl';

import styles from './simulation-tab.css';

const SdCardSwitch = ({device, state, onSet}) => {
    const handleChange = useCallback(event => {
        onSet(device.id, {isIn: event.target.checked});
    }, [device.id, onSet]);
    return (
        <label className={styles.cardSwitch}>
            <input
                checked={state.isIn !== false}
                data-testid="simulation-card-in"
                type="checkbox"
                onChange={handleChange}
            />
            <FormattedMessage
                defaultMessage="A card is in the slot"
                description="Checkbox at the slot for a memory card of a simulated board"
                id="gui.simulation.cardIn"
            />
        </label>
    );
};
SdCardSwitch.propTypes = {
    device: PropTypes.shape({id: PropTypes.string}).isRequired,
    onSet: PropTypes.func.isRequired,
    state: PropTypes.objectOf(PropTypes.any).isRequired
};

export default SdCardSwitch;
