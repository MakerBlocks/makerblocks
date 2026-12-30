/**
 * OpenBlock / MakerBlocks: what a simulated camera sees, in its card (docs/design-simulation.md): where its picture
 * comes from, the picture itself, and frames that stand for the faces and hands in it, which the simulator cannot
 * recognise.
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';
import {GESTURES, PICTURE_SOURCES, cameraView} from '@makerblocks/simulator';

import styles from './simulation-tab.css';

const messages = defineMessages({
    source: {
        id: 'gui.simulation.sees.source',
        defaultMessage: 'What {name} sees',
        description: 'Accessibility label of the menu for where a simulated camera gets its picture from, and of the ' +
            'picture'
    },
    world: {
        id: 'gui.simulation.sees.world',
        defaultMessage: 'The 3D world',
        description: 'A choice of what a simulated camera sees'
    },
    picture: {
        id: 'gui.simulation.sees.picture',
        defaultMessage: 'A picture',
        description: 'A choice of what a simulated camera sees: a picture file'
    },
    video: {
        id: 'gui.simulation.sees.video',
        defaultMessage: 'A video',
        description: 'A choice of what a simulated camera sees: a video file'
    },
    live: {
        id: 'gui.simulation.sees.live',
        defaultMessage: 'My camera',
        description: 'A choice of what a simulated camera sees: the camera of the person\'s computer'
    },
    face: {
        id: 'gui.simulation.sees.face',
        defaultMessage: 'Face',
        description: 'A frame in the picture of a simulated camera that says: here is a face'
    },
    hand: {
        id: 'gui.simulation.sees.hand',
        defaultMessage: 'Hand',
        description: 'A frame in the picture of a simulated camera that says: here is a hand'
    },
    gesture: {
        id: 'gui.simulation.sees.gesture',
        defaultMessage: 'What the hand shows',
        description: 'Accessibility label of the menu for the gesture of a hand in the picture of a simulated camera'
    },
    size: {
        id: 'gui.simulation.sees.size',
        defaultMessage: 'Size',
        description: 'Label of the slider for the size of a frame in the picture of a simulated camera'
    }
});

const gestures = defineMessages({
    'thumb up': {
        id: 'gui.simulation.gesture.thumbUp',
        defaultMessage: 'Thumb up',
        description: 'A gesture of a hand'
    },
    'thumb down': {
        id: 'gui.simulation.gesture.thumbDown',
        defaultMessage: 'Thumb down',
        description: 'A gesture of a hand'
    },
    'ok': {
        id: 'gui.simulation.gesture.ok',
        defaultMessage: 'OK',
        description: 'A gesture of a hand: thumb and first finger make a ring'
    },
    'call me': {
        id: 'gui.simulation.gesture.callMe',
        defaultMessage: 'Call me',
        description: 'A gesture of a hand: thumb and little finger stretched out, like a telephone'
    },
    'none': {
        id: 'gui.simulation.gesture.none',
        defaultMessage: 'No gesture',
        description: 'A hand that shows no gesture that is known'
    }
});

const fingers = defineMessages({
    count: {
        id: 'gui.simulation.gesture.fingers',
        defaultMessage: '{count, plural, one {# finger} other {# fingers}}',
        description: 'A gesture of a hand: so many fingers are stretched out'
    }
});

/** Pixels: how wide the picture in the card is. */
const WIDE = 224;
/** Milliseconds between two pictures in the card. */
const EVERY = 120;
/** A new frame: how high it is as a share of the picture, and how wide for its height. */
const FRAME = 0.4;
const FRAME_SHAPE = 0.75;
/** What an arrow key moves a frame by. */
const STEP = 0.02;
const WAYS = {ArrowLeft: [-STEP, 0], ArrowRight: [STEP, 0], ArrowUp: [0, -STEP], ArrowDown: [0, STEP]};

const share = value => Math.min(1, Math.max(0, value));
const sized = (mark, height, {width: wide, height: high}) => Object.assign({}, mark, {
    height, width: Math.min(1, height * FRAME_SHAPE * high / wide)
});

/** The picture, drawn again when something may have changed. */
const Preview = ({device, eyes, isMoving, name, seen, state}) => {
    const canvas = useRef(null);
    const latest = useRef(null);
    latest.current = {isMoving, seen, state};
    const timer = useRef(null);
    const isAgain = useRef(false);
    const draw = useCallback(() => {
        if (timer.current !== null) {
            isAgain.current = true;
            return;
        }
        isAgain.current = false;
        const paint = async () => {
            if (!canvas.current) return;
            const now = latest.current;
            await eyes.paint(canvas.current.getContext('2d'), device, now.state, now.seen()).catch(() => false);
            // left meanwhile
            if (!canvas.current) return;
            timer.current = null;
            if (isAgain.current || latest.current.isMoving) draw();
        };
        timer.current = setTimeout(paint, EVERY);
    }, [device, eyes]);
    useEffect(() => eyes.watch(draw), [draw, eyes]);
    // whatever changed
    useEffect(draw);
    useEffect(() => () => {
        clearTimeout(timer.current);
        timer.current = null;
    }, []);
    const {width, height} = state.view;
    return (
        <canvas
            aria-label={name}
            data-testid="simulation-camera-picture"
            height={Math.round(WIDE * height / width)}
            ref={canvas}
            role="img"
            width={WIDE}
        />
    );
};
Preview.propTypes = {
    device: PropTypes.string.isRequired,
    eyes: PropTypes.shape({paint: PropTypes.func, watch: PropTypes.func}).isRequired,
    /** The picture changes by itself */
    isMoving: PropTypes.bool.isRequired,
    name: PropTypes.string.isRequired,
    /** What the simulator shows now, for `CameraEyes.paint` */
    seen: PropTypes.func.isRequired,
    state: PropTypes.shape({view: PropTypes.objectOf(PropTypes.number)}).isRequired
};

/** A frame that says where a face or a hand is. */
const Frame = ({index, isChosen, mark, onChoose, onMove, onRemove}) => {
    const intl = useIntl();
    const held = useRef(null);
    const handleDown = useCallback(event => {
        event.currentTarget.setPointerCapture(event.pointerId);
        const {width, height} = event.currentTarget.parentElement.getBoundingClientRect();
        held.current = {from: [event.clientX, event.clientY], mark, size: [width, height]};
        onChoose(index);
    }, [index, mark, onChoose]);
    const handleMove = useCallback(event => {
        if (!held.current) return;
        const {from, mark: start, size} = held.current;
        const [x, y] = [event.clientX, event.clientY].map((at, i) => (at - from[i]) / size[i]);
        onMove(index, [start.x + x, start.y + y]);
    }, [index, onMove]);
    const handleUp = useCallback(() => {
        held.current = null;
    }, []);
    const handleKey = useCallback(event => {
        const way = WAYS[event.key];
        if (way) onMove(index, [mark.x + way[0], mark.y + way[1]]);
        else if (event.key === 'Delete' || event.key === 'Backspace') onRemove(index);
        else return;
        event.preventDefault();
    }, [index, mark, onMove, onRemove]);
    const handleFocus = useCallback(() => onChoose(index), [index, onChoose]);
    return (
        <button
            aria-pressed={isChosen}
            className={classNames(styles.seenFrame, {[styles.seenHand]: mark.is === 'hand'})}
            data-testid="simulation-seen-frame"
            style={{
                left: `${(mark.x - (mark.width / 2)) * 100}%`,
                top: `${(mark.y - (mark.height / 2)) * 100}%`,
                width: `${mark.width * 100}%`,
                height: `${mark.height * 100}%`
            }}
            type="button"
            onFocus={handleFocus}
            onKeyDown={handleKey}
            onLostPointerCapture={handleUp}
            onPointerDown={handleDown}
            onPointerMove={handleMove}
        >
            <span>{intl.formatMessage(messages[mark.is])}</span>
        </button>
    );
};
Frame.propTypes = {
    index: PropTypes.number.isRequired,
    isChosen: PropTypes.bool.isRequired,
    mark: PropTypes.shape({
        height: PropTypes.number,
        is: PropTypes.string,
        width: PropTypes.number,
        x: PropTypes.number,
        y: PropTypes.number
    }).isRequired,
    onChoose: PropTypes.func.isRequired,
    onMove: PropTypes.func.isRequired,
    onRemove: PropTypes.func.isRequired
};

const CameraCard = ({device, eyes, isRunning, seen, state: known, onSet}) => {
    const intl = useIntl();
    const input = useRef(null);
    const [isNoFile, setIsNoFile] = useState(false);
    const [chosen, setChosen] = useState(null);
    const state = Object.assign(
        {source: 'world', marks: [], view: cameraView(Number(device.settings.version))}, known);
    const {marks, source, view} = state;
    const mark = marks[chosen] || null;
    const isFile = source === 'picture' || source === 'video';
    const setMarks = useCallback(next => onSet(device.id, {marks: next}), [device.id, onSet]);
    const handleSource = useCallback(event => {
        setIsNoFile(false);
        onSet(device.id, {source: event.target.value});
    }, [device.id, onSet]);
    const handleChoose = useCallback(() => input.current.click(), []);
    const handleFile = useCallback(event => {
        const [file] = event.target.files;
        event.target.value = '';
        if (!file) return;
        // The file tells what it is: a message of the program from before the choice may show the old source once more.
        const [, isVideo] = /^(?:(video)|image)\//.exec(file.type) || [null, source === 'video'];
        const kind = isVideo ? 'video' : 'picture';
        eyes.setFile(device.id, kind, file).then(() => {
            setIsNoFile(false);
            onSet(device.id, {source: kind, file: file.name});
        }, () => setIsNoFile(true));
    }, [device.id, eyes, onSet, source]);
    const add = useCallback(is => {
        const place = {is, x: 0.5, y: 0.5};
        if (is === 'hand') place.gesture = GESTURES[0];
        setChosen(marks.length);
        setMarks(marks.concat(sized(place, FRAME, view)));
    }, [marks, setMarks, view]);
    const handleFace = useCallback(() => add('face'), [add]);
    const handleHand = useCallback(() => add('hand'), [add]);
    const change = useCallback((index, to) => {
        setMarks(marks.map((old, i) => (i === index ? Object.assign({}, old, to) : old)));
    }, [marks, setMarks]);
    const handleMove = useCallback((index, [x, y]) => change(index, {x: share(x), y: share(y)}), [change]);
    const handleRemove = useCallback(index => {
        setChosen(null);
        setMarks(marks.filter((_, i) => i !== index));
    }, [marks, setMarks]);
    const handleRemoveChosen = useCallback(() => handleRemove(chosen), [chosen, handleRemove]);
    const handleGesture = useCallback(event => change(chosen, {gesture: event.target.value}), [change, chosen]);
    const handleSize = useCallback(event => {
        change(chosen, sized(mark, Number(event.target.value) / 100, view));
    }, [change, chosen, mark, view]);
    const label = intl.formatMessage(messages.source, {name: device.name});
    return (
        <div className={styles.cameraCard}>
            <select
                aria-label={label}
                data-testid="simulation-sees"
                value={source}
                onChange={handleSource}
            >
                {PICTURE_SOURCES.map(value => (
                    <option
                        key={value}
                        value={value}
                    >
                        {intl.formatMessage(messages[value])}
                    </option>
                ))}
            </select>
            {isFile ? (
                <>
                    <button
                        className={styles.button}
                        type="button"
                        onClick={handleChoose}
                    >
                        {(eyes.hasFile(device.id, source) && state.file) || (
                            <FormattedMessage
                                defaultMessage="Choose a file…"
                                description="Button that opens a picture or a video for a simulated camera to see"
                                id="gui.simulation.sees.choose"
                            />
                        )}
                    </button>
                    <input
                        accept={source === 'video' ? 'video/*' : 'image/*'}
                        data-testid="simulation-picture-file"
                        hidden
                        ref={input}
                        type="file"
                        onChange={handleFile}
                    />
                </>
            ) : null}
            {isNoFile ? (
                <span role="alert">
                    <FormattedMessage
                        defaultMessage="The browser cannot open this file."
                        description="Shown when a picture or video chosen for a simulated camera cannot be read"
                        id="gui.simulation.sees.noFile"
                    />
                </span>
            ) : null}
            <div className={styles.cameraPicture}>
                <Preview
                    device={device.id}
                    eyes={eyes}
                    isMoving={isRunning && (source === 'video' || source === 'live')}
                    name={label}
                    seen={seen}
                    state={state}
                />
                {marks.map((one, i) => (
                    <Frame
                        index={i}
                        isChosen={i === chosen}
                        key={i}
                        mark={one}
                        onChoose={setChosen}
                        onMove={handleMove}
                        onRemove={handleRemove}
                    />
                ))}
            </div>
            <div className={styles.cameraMarks}>
                <button
                    className={styles.button}
                    data-testid="simulation-add-face"
                    type="button"
                    onClick={handleFace}
                >
                    {`+ ${intl.formatMessage(messages.face)}`}
                </button>
                <button
                    className={styles.button}
                    data-testid="simulation-add-hand"
                    type="button"
                    onClick={handleHand}
                >
                    {`+ ${intl.formatMessage(messages.hand)}`}
                </button>
            </div>
            {mark ? (
                <div className={styles.cameraMarks}>
                    {mark.is === 'hand' ? (
                        <select
                            aria-label={intl.formatMessage(messages.gesture)}
                            data-testid="simulation-gesture"
                            value={mark.gesture}
                            onChange={handleGesture}
                        >
                            {GESTURES.map(gesture => (
                                <option
                                    key={gesture}
                                    value={gesture}
                                >
                                    {gestures[gesture] ? intl.formatMessage(gestures[gesture]) :
                                        intl.formatMessage(fingers.count, {count: Number(gesture)})}
                                </option>
                            ))}
                        </select>
                    ) : null}
                    <label>
                        {intl.formatMessage(messages.size)}
                        <input
                            data-testid="simulation-frame-size"
                            max="100"
                            min="5"
                            type="range"
                            value={Math.round(mark.height * 100)}
                            onChange={handleSize}
                        />
                    </label>
                    <button
                        className={styles.button}
                        type="button"
                        onClick={handleRemoveChosen}
                    >
                        <FormattedMessage
                            defaultMessage="Remove"
                            description="Button that removes a frame from the picture of a simulated camera"
                            id="gui.simulation.sees.remove"
                        />
                    </button>
                </div>
            ) : null}
            <p className={styles.cameraHelp}>
                <FormattedMessage
                    defaultMessage="The simulation cannot recognise faces and hands. Put a frame where one is, and the program finds it there. QR codes it reads itself." // eslint-disable-line @stylistic/max-len
                    description="Under the picture of a simulated camera, beside buttons that add such frames"
                    id="gui.simulation.sees.help"
                />
            </p>
        </div>
    );
};
CameraCard.propTypes = {
    device: PropTypes.shape({
        id: PropTypes.string,
        name: PropTypes.string,
        settings: PropTypes.objectOf(PropTypes.any)
    }).isRequired,
    /** What the cameras see (lib/simulation/camera-eyes.js) */
    eyes: PropTypes.shape({hasFile: PropTypes.func, setFile: PropTypes.func}).isRequired,
    isRunning: PropTypes.bool.isRequired,
    onSet: PropTypes.func.isRequired,
    seen: PropTypes.func.isRequired,
    state: PropTypes.objectOf(PropTypes.any).isRequired
};

export default CameraCard;
