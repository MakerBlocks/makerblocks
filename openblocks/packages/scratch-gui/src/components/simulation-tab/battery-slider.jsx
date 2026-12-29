/**
 * OpenBlock / MakerBlocks: the control of a simulated battery (docs/design-simulation.md): the person says what voltage
 * it has, and whether it charges where the board can tell.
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
    const handleCharging = useCallback(event => {
        onSet(device.id, {isCharging: event.target.checked});
    }, [device.id, onSet]);
    const canTell = device.is === 'power-chip' || Boolean(device.pins && device.pins.STAT);
    return (
        <div className={styles.sensor}>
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
            {canTell ? (
                <label className={styles.fixed}>
                    <input
                        checked={state.isCharging === true}
                        data-testid="simulation-charging"
                        type="checkbox"
                        onChange={handleCharging}
                    />
                    <FormattedMessage
                        defaultMessage="Is charging"
                        description="Box to tick: the simulated battery is being charged"
                        id="gui.simulation.charging"
                    />
                </label>
            ) : null}
        </div>
    );
};
BatterySlider.propTypes = {
    device: PropTypes.shape({
        id: PropTypes.string,
        is: PropTypes.string,
        module: PropTypes.string,
        name: PropTypes.string,
        pins: PropTypes.objectOf(PropTypes.object)
    }).isRequired,
    onSet: PropTypes.func.isRequired,
    state: PropTypes.objectOf(PropTypes.any).isRequired
};

export default BatterySlider;
