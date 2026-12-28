/**
 * OpenBlock / MakerBlocks: the control of a simulated battery (docs/design-simulation.md): the person says what voltage
 * it has.
 */
import PropTypes from 'prop-types';
import React, {useCallback} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';
import {MODULES} from '@makerblocks/simulator';

import styles from './simulation-tab.css';

const messages = defineMessages({
    voltage: {
        id: 'gui.simulation.voltage',
        defaultMessage: 'Voltage of {name}',
        description: 'Accessibility label of the slider that sets the voltage of a simulated battery'
    }
});

const BatterySlider = ({device, onSet, state}) => {
    const intl = useIntl();
    const {between: [least, most], volts: usual} = MODULES[device.module].behaviour.settings;
    const volts = typeof state.volts === 'number' ? state.volts : usual;
    const handleChange = useCallback(event => {
        onSet(device.id, {volts: Number(event.target.value)});
    }, [device.id, onSet]);
    return (
        <>
            <input
                aria-label={intl.formatMessage(messages.voltage, {name: device.name})}
                className={styles.slider}
                max={most}
                min={least}
                step="0.05"
                type="range"
                value={volts}
                onChange={handleChange}
            />
            <FormattedMessage
                defaultMessage="{volts} V"
                description="The voltage of a simulated battery"
                id="gui.simulation.volts"
                values={{volts: intl.formatNumber(volts, {minimumFractionDigits: 2, maximumFractionDigits: 2})}}
            />
        </>
    );
};
BatterySlider.propTypes = {
    device: PropTypes.shape({id: PropTypes.string, module: PropTypes.string, name: PropTypes.string}).isRequired,
    onSet: PropTypes.func.isRequired,
    state: PropTypes.objectOf(PropTypes.any).isRequired
};

export default BatterySlider;
