/**
 * OpenBlock / MakerBlocks: what a simulated microphone hears, in its card (docs/design-simulation.md): where the sound
 * comes from, how loud it is, and a button that claps.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useRef, useState} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';
import {SOUND_SOURCES} from '@makerblocks/simulator';

import readSoundFile from '../../lib/simulation/sound-file';
import styles from './simulation-tab.css';

const messages = defineMessages({
    source: {
        id: 'gui.simulation.hears.source',
        defaultMessage: 'What {name} hears',
        description: 'Accessibility label of the menu for where a simulated microphone gets its sound from'
    },
    tone: {
        id: 'gui.simulation.hears.tone',
        defaultMessage: 'Test tone',
        description: 'A sound a simulated microphone can hear: a tone that swells and fades'
    },
    quiet: {
        id: 'gui.simulation.hears.quiet',
        defaultMessage: 'Quiet',
        description: 'A choice of what a simulated microphone hears: nothing'
    },
    file: {
        id: 'gui.simulation.hears.file',
        defaultMessage: 'A sound file',
        description: 'A choice of what a simulated microphone hears'
    },
    live: {
        id: 'gui.simulation.hears.live',
        defaultMessage: 'My microphone',
        description: 'A choice of what a simulated microphone hears: the microphone of the person\'s computer'
    },
    level: {
        id: 'gui.simulation.hears.level',
        defaultMessage: 'Loudness at {name}',
        description: 'Accessibility label of the bar that shows how loud it is at a simulated microphone'
    }
});

const MicrophoneCard = ({device, state, onFeed, onSet}) => {
    const intl = useIntl();
    const input = useRef(null);
    const [isNoSound, setIsNoSound] = useState(false);
    const source = state.source || 'tone';
    const handleSource = useCallback(event => {
        setIsNoSound(false);
        onSet(device.id, {source: event.target.value});
    }, [device.id, onSet]);
    const handleClap = useCallback(() => onFeed(device.id, {clap: true}), [device.id, onFeed]);
    const handleChoose = useCallback(() => input.current.click(), []);
    const handleFile = useCallback(event => {
        const [file] = event.target.files;
        event.target.value = '';
        if (!file) return;
        readSoundFile(file).then(({samples, rate}) => {
            setIsNoSound(false);
            onSet(device.id, {source: 'file', file: file.name, samples, rate});
        }, () => setIsNoSound(true));
    }, [device.id, onSet]);
    return (
        <div className={styles.soundReadout}>
            <select
                aria-label={intl.formatMessage(messages.source, {name: device.name})}
                data-testid="simulation-hears"
                value={source}
                onChange={handleSource}
            >
                {SOUND_SOURCES.map(value => (
                    <option
                        key={value}
                        value={value}
                    >
                        {intl.formatMessage(messages[value])}
                    </option>
                ))}
            </select>
            {source === 'file' ? (
                <>
                    <button
                        className={styles.button}
                        type="button"
                        onClick={handleChoose}
                    >
                        {state.file || (
                            <FormattedMessage
                                defaultMessage="Choose a file…"
                                description="Button that opens a sound file for a simulated microphone to hear"
                                id="gui.simulation.hears.choose"
                            />
                        )}
                    </button>
                    <input
                        accept="audio/*"
                        data-testid="simulation-sound-file"
                        hidden
                        ref={input}
                        type="file"
                        onChange={handleFile}
                    />
                </>
            ) : null}
            {isNoSound ? (
                <span role="alert">
                    <FormattedMessage
                        defaultMessage="This file is not a sound the browser can play."
                        description="Shown when a file chosen for a simulated microphone cannot be read"
                        id="gui.simulation.hears.noSound"
                    />
                </span>
            ) : null}
            <meter
                aria-label={intl.formatMessage(messages.level, {name: device.name})}
                className={styles.level}
                data-testid="simulation-level"
                max="100"
                min="0"
                value={state.level || 0}
            />
            <button
                className={styles.button}
                data-testid="simulation-clap"
                type="button"
                onClick={handleClap}
            >
                <FormattedMessage
                    defaultMessage="Clap"
                    description="Button that makes the sound of clapping hands at a simulated microphone"
                    id="gui.simulation.hears.clap"
                />
            </button>
        </div>
    );
};
MicrophoneCard.propTypes = {
    device: PropTypes.shape({id: PropTypes.string, name: PropTypes.string}).isRequired,
    /** Gives the device something to hear once */
    onFeed: PropTypes.func.isRequired,
    onSet: PropTypes.func.isRequired,
    state: PropTypes.objectOf(PropTypes.any).isRequired
};

export default MicrophoneCard;
