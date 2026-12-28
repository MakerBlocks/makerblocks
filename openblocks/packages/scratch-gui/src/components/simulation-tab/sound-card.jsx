/**
 * OpenBlock / MakerBlocks: the sound in the Simulation tab (docs/design-simulation.md): the picture of what a buzzer or
 * loudspeaker plays, and the button that mutes them all.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useRef} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';

import styles from './simulation-tab.css';

const messages = defineMessages({
    mute: {
        id: 'gui.simulation.mute',
        defaultMessage: 'Mute',
        description: 'Button that switches the sound of the simulated buzzers and loudspeakers off'
    },
    wave: {
        id: 'gui.simulation.soundWave',
        defaultMessage: 'The sound {name} makes',
        description: 'Accessibility label of the moving picture of a simulated sound'
    }
});

const WIDTH = 200;
const HEIGHT = 44;
/** Samples across the picture: about 10 ms. */
const ACROSS = 512;
/** A buzzer's wave goes to about a third; the picture shows it larger. */
const LARGER = 3;

const SOUND = PropTypes.shape({
    isMuted: PropTypes.bool.isRequired,
    onMute: PropTypes.func.isRequired,
    samplesOf: PropTypes.func.isRequired
});

const MuteButton = ({sound: {isMuted, onMute}}) => {
    const handleClick = useCallback(() => onMute(!isMuted), [isMuted, onMute]);
    return (
        <button
            aria-pressed={isMuted}
            className={styles.button}
            data-testid="simulation-mute"
            type="button"
            onClick={handleClick}
        >
            <FormattedMessage {...messages.mute} />
        </button>
    );
};
MuteButton.propTypes = {sound: SOUND.isRequired};

/**
 * Where to begin the picture: at a sample that goes up through zero, so that a steady tone stands still.
 * @param {Float32Array} samples - a sound
 * @param {number} most - the last place to look at
 * @returns {number} an index
 */
const risingFrom = (samples, most) => {
    for (let i = 1; i < most; i++) if (samples[i - 1] < 0 && samples[i] >= 0) return i;
    return 0;
};

/**
 * @param {CanvasRenderingContext2D} context - where to draw
 * @param {?Float32Array} samples - the sound, or null for a flat line
 */
const drawWave = (context, samples) => {
    context.clearRect(0, 0, WIDTH, HEIGHT);
    context.beginPath();
    const from = samples ? risingFrom(samples, samples.length - ACROSS) : 0;
    for (let x = 0; x <= WIDTH; x++) {
        const value = samples ? samples[from + Math.min(ACROSS - 1, Math.round((x / WIDTH) * ACROSS))] : 0;
        const y = (HEIGHT / 2) - (Math.max(-1, Math.min(1, value * LARGER)) * ((HEIGHT / 2) - 2));
        if (x === 0) context.moveTo(x, y);
        else context.lineTo(x, y);
    }
    context.strokeStyle = '#4C97FF';
    context.lineWidth = 1.5;
    context.stroke();
};

/** The picture of a sound, drawn anew each frame. `samplesOf` gives the last samples of a device. */
const Wave = ({device, samplesOf}) => {
    const intl = useIntl();
    const canvas = useRef(null);
    useEffect(() => {
        const context = canvas.current.getContext('2d');
        if (!context) return;
        let frame = null;
        let isFlat = false;
        const draw = () => {
            const samples = samplesOf(device.id);
            if (samples || !isFlat) drawWave(context, samples);
            isFlat = !samples;
            frame = requestAnimationFrame(draw);
        };
        draw();
        return () => cancelAnimationFrame(frame);
    }, [device.id, samplesOf]);
    return (
        <canvas
            aria-label={intl.formatMessage(messages.wave, {name: device.name})}
            className={styles.wave}
            height={HEIGHT}
            ref={canvas}
            role="img"
            width={WIDTH}
        />
    );
};
Wave.propTypes = {
    device: PropTypes.shape({id: PropTypes.string, name: PropTypes.string}).isRequired,
    samplesOf: PropTypes.func.isRequired
};

/** What a buzzer or loudspeaker plays, in its card. */
const SoundReadout = ({device, sound, state}) => (
    <div className={styles.soundReadout}>
        <Wave
            device={device}
            samplesOf={sound.samplesOf}
        />
        <span data-testid="simulation-sound">
            {state.isSounding && state.frequency ? (
                <FormattedMessage
                    defaultMessage="{frequency} Hz"
                    description="The pitch a simulated buzzer sounds at"
                    id="gui.simulation.frequency"
                    values={{frequency: Math.round(state.frequency)}}
                />
            ) : null}
            {state.isSounding && !state.frequency ? (
                <FormattedMessage
                    defaultMessage="Plays a sound"
                    description="What a simulated loudspeaker does while it plays a recorded sound"
                    id="gui.simulation.playsSound"
                />
            ) : null}
            {state.isSounding ? null : (
                <FormattedMessage
                    defaultMessage="Silent"
                    description="What a simulated buzzer or loudspeaker does while it plays nothing"
                    id="gui.simulation.silent"
                />
            )}
        </span>
        <MuteButton sound={sound} />
    </div>
);
SoundReadout.propTypes = {
    device: PropTypes.shape({id: PropTypes.string, name: PropTypes.string}).isRequired,
    sound: SOUND.isRequired,
    state: PropTypes.objectOf(PropTypes.any).isRequired
};

export {MuteButton, SOUND, SoundReadout as default, risingFrom};
