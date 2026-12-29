/**
 * OpenBlock / MakerBlocks: the hands and devices around simulated input parts (docs/design-simulation.md): what turns
 * a rotary encoder click by click, the remote control of an infrared receiver, and the phone at a Bluetooth serial
 * module.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useState} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';

import styles from './simulation-tab.css';

const messages = defineMessages({
    left: {
        id: 'gui.simulation.encoder.left',
        defaultMessage: 'Turn {name} one click to the left',
        description: 'Accessibility label of the button that turns a simulated rotary encoder'
    },
    right: {
        id: 'gui.simulation.encoder.right',
        defaultMessage: 'Turn {name} one click to the right',
        description: 'Accessibility label of the button that turns a simulated rotary encoder'
    },
    remote: {
        id: 'gui.simulation.remote',
        defaultMessage: 'Remote control',
        description: 'Name of the infrared remote control that a simulated receiver hears'
    },
    remoteCode: {
        id: 'gui.simulation.remote.code',
        defaultMessage: 'Code {code}',
        description: 'The number that a button of the simulated infrared remote control sends'
    },
    heard: {
        id: 'gui.simulation.serial.heard',
        defaultMessage: 'The phone shows',
        description: 'What a program sent over a simulated Bluetooth serial module, as a phone shows it'
    },
    say: {
        id: 'gui.simulation.serial.say',
        defaultMessage: 'Text from the phone',
        description: 'Input for a text that a phone sends to a simulated Bluetooth serial module'
    }
});

const DEVICE = PropTypes.shape({id: PropTypes.string, name: PropTypes.string});

const EncoderCard = ({device, state, onSet}) => {
    const intl = useIntl();
    const {steps = 0} = state;
    const handleLeft = useCallback(() => onSet(device.id, {steps: steps - 1}), [device.id, onSet, steps]);
    const handleRight = useCallback(() => onSet(device.id, {steps: steps + 1}), [device.id, onSet, steps]);
    return (
        <div className={styles.turnButtons}>
            <button
                aria-label={intl.formatMessage(messages.left, {name: device.name})}
                className={styles.key}
                type="button"
                onClick={handleLeft}
            >
                {'↺'}
            </button>
            <span data-testid="simulation-clicks">{intl.formatNumber(steps)}</span>
            <button
                aria-label={intl.formatMessage(messages.right, {name: device.name})}
                className={styles.key}
                type="button"
                onClick={handleRight}
            >
                {'↻'}
            </button>
        </div>
    );
};
EncoderCard.propTypes = {
    device: DEVICE.isRequired,
    onSet: PropTypes.func.isRequired,
    state: PropTypes.objectOf(PropTypes.any).isRequired
};

/** The usual small remote control with 21 buttons: what is on each, and its code. */
const REMOTE = [
    ['CH−', 0x45], ['CH', 0x46], ['CH+', 0x47],
    ['⏮', 0x44], ['⏭', 0x40], ['⏯', 0x43],
    ['−', 0x07], ['+', 0x15], ['EQ', 0x09],
    ['0', 0x16], ['100+', 0x19], ['200+', 0x0d],
    ['1', 0x0c], ['2', 0x18], ['3', 0x5e],
    ['4', 0x08], ['5', 0x1c], ['6', 0x5a],
    ['7', 0x42], ['8', 0x52], ['9', 0x4a]
];

/** A button of the remote control: it sends while it is held. */
const RemoteKey = ({code, isHeld, label, onHold}) => {
    const intl = useIntl();
    const handleHold = useCallback(event => {
        if (event.type === 'keydown') {
            if (event.key !== ' ' && event.key !== 'Enter') return;
            event.preventDefault();
            if (event.repeat) return;
        } else if (event.currentTarget.setPointerCapture) {
            event.currentTarget.setPointerCapture(event.pointerId);
        }
        onHold(code);
    }, [code, onHold]);
    const release = useCallback(() => {
        if (isHeld) onHold(null);
    }, [isHeld, onHold]);
    return (
        <button
            aria-pressed={isHeld}
            className={styles.key}
            title={intl.formatMessage(messages.remoteCode, {code: `0x${code.toString(16).toUpperCase()
                .padStart(2, '0')}`})}
            type="button"
            onBlur={release}
            onKeyDown={handleHold}
            onKeyUp={release}
            onLostPointerCapture={release}
            onPointerDown={handleHold}
            onPointerUp={release}
        >
            {label}
        </button>
    );
};
RemoteKey.propTypes = {
    code: PropTypes.number.isRequired,
    isHeld: PropTypes.bool.isRequired,
    label: PropTypes.string.isRequired,
    /** Gets the code of the button that is held from now on, or null */
    onHold: PropTypes.func.isRequired
};

const RemoteCard = ({device, state, onSet}) => {
    const intl = useIntl();
    const handleHold = useCallback(button => onSet(device.id, {button}), [device.id, onSet]);
    return (
        <div
            aria-label={intl.formatMessage(messages.remote)}
            className={styles.remote}
            role="group"
        >
            {REMOTE.map(([label, code]) => (
                <RemoteKey
                    code={code}
                    isHeld={state.button === code}
                    key={code}
                    label={label}
                    onHold={handleHold}
                />
            ))}
        </div>
    );
};
RemoteCard.propTypes = {
    device: DEVICE.isRequired,
    onSet: PropTypes.func.isRequired,
    state: PropTypes.objectOf(PropTypes.any).isRequired
};

const SerialCard = ({device, state, onFeed}) => {
    const intl = useIntl();
    const [text, setText] = useState('');
    const handleChange = useCallback(event => setText(event.target.value), []);
    const handleSend = useCallback(event => {
        event.preventDefault();
        onFeed(device.id, {say: `${text}\n`});
        setText('');
    }, [device.id, onFeed, text]);
    return (
        <form
            className={styles.serial}
            onSubmit={handleSend}
        >
            <span>{intl.formatMessage(messages.heard)}</span>
            <output
                aria-label={intl.formatMessage(messages.heard)}
                className={styles.heard}
            >
                {state.heard || ''}
            </output>
            <input
                aria-label={intl.formatMessage(messages.say)}
                placeholder={intl.formatMessage(messages.say)}
                type="text"
                value={text}
                onChange={handleChange}
            />
            <button
                className={styles.button}
                type="submit"
            >
                <FormattedMessage
                    defaultMessage="Send"
                    description="Button that sends a text from the phone to a simulated Bluetooth serial module"
                    id="gui.simulation.serial.send"
                />
            </button>
        </form>
    );
};
SerialCard.propTypes = {
    device: DEVICE.isRequired,
    /** Gives the device something that lasts a moment */
    onFeed: PropTypes.func.isRequired,
    state: PropTypes.objectOf(PropTypes.any).isRequired
};

export {EncoderCard, RemoteCard, SerialCard};
