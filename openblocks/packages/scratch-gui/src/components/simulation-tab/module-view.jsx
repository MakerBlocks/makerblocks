/**
 * OpenBlock / MakerBlocks: a module of the simulator seen from above, or from the side its file names
 * (docs/design-simulation.md): its bodies, the modules on it, and at its spots what its device does. One SVG unit is a
 * millimetre.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {defineMessages, useIntl} from 'react-intl';
import {LIT, MODULES, innerDevice} from '@makerblocks/simulator';

import {UPRIGHT, flip, isOn, isPressed, lean, press} from '../../lib/simulation/controls';
import {angleOf, driveOf, ratioOf} from '../../lib/simulation/drives';
import {frameOf, paintColours} from '../../lib/simulation/colour-screen';
import {drawingOf, faceOf, nearest, roomOf, seenFrom, sideOf, turnedModule} from '../../lib/simulation/sides';
import ArmView from './arm-view.jsx';
import {nameOf} from './device-names';
import styles from './simulation-tab.css';

const messages = defineMessages({
    touch: {
        id: 'gui.simulation.touchScreen',
        defaultMessage: 'Touch screen',
        description: 'Accessibility label of a simulated touch screen: a click or the Enter key touches it'
    }
});

/** How far a servo's arm reaches from its spindle, in millimetres. */
const ARM = 14;

/** A spot of a module, the side it is seen from, and the state of the device at it. */
const SPOT = {
    side: PropTypes.string.isRequired,
    spot: PropTypes.objectOf(PropTypes.any).isRequired,
    state: PropTypes.objectOf(PropTypes.any).isRequired
};

/**
 * The colour a light of 0 to 255 per colour has to the eye: a WS2812 at 20 is well visible.
 * @param {Array<number>} rgb - red, green, blue
 * @returns {string} a CSS colour
 */
const seenColour = rgb => `rgb(${rgb.map(c => Math.round(255 * Math.pow(c / 255, 1 / 2.2))).join(',')})`;

/**
 * The lit pixels of a screen as an SVG path, one stroke per run.
 * @param {Uint8Array} pixels - a byte for eight pixels one above the other
 * @param {number} width - pixels per row
 * @param {boolean} inverted - the dark ones are lit
 * @returns {string} the path, in pixels
 */
const litPath = (pixels, width, inverted) => {
    const rows = (pixels.length / width) * 8;
    let path = '';
    for (let y = 0; y < rows; y++) {
        const [start, bit] = [(y >> 3) * width, 1 << (y & 7)];
        for (let x = 0, from = -1; x <= width; x++) {
            const lit = x < width && Boolean(pixels[start + x] & bit) !== inverted;
            if (lit && from < 0) from = x;
            if (!lit && from >= 0) {
                path += `M${from} ${y + 0.5}h${x - from}`;
                from = -1;
            }
        }
    }
    return path;
};

const Glow = ({colour, x, y, r, strength}) => (strength > 0 ? (
    <g opacity={strength}>
        <circle
            className={styles.glow}
            cx={x}
            cy={y}
            fill={colour}
            r={r * 2.2}
        />
        <circle
            cx={x}
            cy={y}
            fill={colour}
            r={r}
        />
    </g>
) : null);
Glow.propTypes = {
    colour: PropTypes.string.isRequired,
    r: PropTypes.number.isRequired,
    strength: PropTypes.number.isRequired,
    x: PropTypes.number.isRequired,
    y: PropTypes.number.isRequired
};

const Lights = ({side, spot, state}) => {
    const [x, y] = seenFrom(side, spot.at);
    // the usual one is 3.4 mm wide
    const share = spot.size ? spot.size[0] / 3.4 : 1;
    if (!state.colours) {
        return (
            <Glow
                colour={spot.color || LIT}
                r={2 * share}
                strength={Math.pow(state.brightness || 0, 1 / 2.2)}
                x={x}
                y={y}
            />
        );
    }
    const step = seenFrom(side, spot.step || [0, 0, 0]);
    return state.colours.map((rgb, i) => (
        <Glow
            colour={seenColour(rgb)}
            key={i}
            r={1.7 * share}
            strength={rgb.some(c => c > 0) ? 1 : 0}
            x={x + (step[0] * i)}
            y={y + (step[1] * i)}
        />
    ));
};
Lights.propTypes = SPOT;

const PushButton = ({name, onChange, side, spot, state}) => {
    const [width, height] = spot.size;
    const pressed = isPressed(state, spot);
    const handlePress = useCallback(event => {
        if (event.type === 'keydown') {
            if (event.key !== ' ' && event.key !== 'Enter') return;
            event.preventDefault();
            if (event.repeat) return;
        } else if (event.currentTarget.setPointerCapture) {
            event.currentTarget.setPointerCapture(event.pointerId);
        }
        onChange(press(state, spot, true));
    }, [onChange, spot, state]);
    const release = useCallback(() => {
        if (pressed) onChange(press(state, spot, false));
    }, [onChange, pressed, spot, state]);
    return (
        <g
            aria-label={spot.of ? `${name} ${spot.of}` : name}
            aria-pressed={pressed}
            className={styles.pushButton}
            role="button"
            tabIndex="0"
            transform={faceOf(side, spot).transform}
            onBlur={release}
            onKeyDown={handlePress}
            onKeyUp={release}
            onLostPointerCapture={release}
            onPointerDown={handlePress}
            onPointerUp={release}
        >
            {/* larger than the cap: a finger's target */}
            <rect
                fill="transparent"
                height={height + 4}
                width={width + 4}
                x={(-width / 2) - 2}
                y={(-height / 2) - 2}
            />
            <rect
                className={styles.cap}
                fill={pressed ? '#855CD6' : '#2b2f3a'}
                height={height}
                rx={height / 2}
                width={width}
                x={-width / 2}
                y={-height / 2}
            />
        </g>
    );
};
PushButton.propTypes = {
    name: PropTypes.string.isRequired,
    onChange: PropTypes.func.isRequired,
    ...SPOT
};

/** A touch panel: the pointer is a finger on it, and Enter or the space bar touches its middle. */
const TouchPanel = ({onChange, side, spot, state}) => {
    const intl = useIntl();
    const panel = useRef(null);
    const [wide, high] = spot.size;
    const isTouched = Array.isArray(state.touch);
    const touchAt = useCallback(event => {
        const {x, y} = new DOMPoint(event.clientX, event.clientY)
            .matrixTransform(panel.current.getScreenCTM().inverse());
        onChange({touch: [(x / wide) + 0.5, (y / high) + 0.5].map(n => Math.min(1, Math.max(0, n)))});
    }, [high, onChange, wide]);
    const handleDown = useCallback(event => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        touchAt(event);
    }, [touchAt]);
    const handleMove = useCallback(event => {
        if (isTouched && event.currentTarget.hasPointerCapture(event.pointerId)) touchAt(event);
    }, [isTouched, touchAt]);
    const handleKey = useCallback(event => {
        if (event.key !== ' ' && event.key !== 'Enter') return;
        event.preventDefault();
        if (!event.repeat) onChange({touch: [0.5, 0.5]});
    }, [onChange]);
    const release = useCallback(() => {
        if (isTouched) onChange({touch: null});
    }, [isTouched, onChange]);
    return (
        <g
            aria-label={intl.formatMessage(messages.touch)}
            aria-pressed={isTouched}
            className={styles.touch}
            data-testid="simulated-touch"
            ref={panel}
            role="button"
            tabIndex="0"
            transform={faceOf(side, spot).transform}
            onBlur={release}
            onKeyDown={handleKey}
            onKeyUp={release}
            onLostPointerCapture={release}
            onPointerDown={handleDown}
            onPointerMove={handleMove}
        >
            <rect
                fill="transparent"
                height={high}
                rx={spot.corner || 0}
                width={wide}
                x={-wide / 2}
                y={-high / 2}
            />
            {isTouched ? (
                <circle
                    cx={(state.touch[0] - 0.5) * wide}
                    cy={(state.touch[1] - 0.5) * high}
                    fill="#ffffff"
                    opacity="0.5"
                    r="2"
                />
            ) : null}
        </g>
    );
};
TouchPanel.propTypes = {
    onChange: PropTypes.func.isRequired,
    ...SPOT
};

/** How far a hand moves a stick from the middle to its end, in millimetres. */
const REACH = 12;
/** The arrow keys: right and front. */
const WAYS = {ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1]};
/** How long a click presses, in milliseconds. */
const CLICK = 150;

/** A stick that leans to where it is dragged, and springs back. A click or the space bar presses it. */
const Stick = ({name, onChange, side, spot, state}) => {
    const stick = useRef(null);
    const start = useRef(null);
    const timer = useRef(null);
    const {x = 0.5, y = 0.5, pressed = false} = state;
    const face = useMemo(() => faceOf(side, spot), [side, spot]);
    const placeOf = useCallback(({clientX, clientY}) => new DOMPoint(clientX, clientY)
        .matrixTransform(stick.current.getScreenCTM().inverse()), []);
    const handleDown = useCallback(event => {
        if (event.button !== 0) return;
        event.currentTarget.setPointerCapture(event.pointerId);
        start.current = {at: placeOf(event), isMoved: false};
    }, [placeOf]);
    const handleMove = useCallback(event => {
        if (!start.current) return;
        const at = placeOf(event);
        const [right, front] = [at.x - start.current.at.x, at.y - start.current.at.y];
        if (!start.current.isMoved && Math.hypot(right, front) < 1) return;
        start.current.isMoved = true;
        onChange(lean(right / REACH, front / REACH));
    }, [onChange, placeOf]);
    const release = useCallback(() => {
        if (!start.current) return;
        const {isMoved} = start.current;
        start.current = null;
        if (isMoved) {
            onChange(UPRIGHT);
            return;
        }
        onChange({pressed: true});
        timer.current = setTimeout(() => onChange({pressed: false}), CLICK);
    }, [onChange]);
    useEffect(() => () => clearTimeout(timer.current), []);
    const handleKey = useCallback(event => {
        const way = WAYS[event.key];
        if (!way && event.key !== ' ' && event.key !== 'Enter') return;
        event.preventDefault();
        if (event.repeat) return;
        // the stick may sit turned round
        const ways = way && face.ways.map(([right, down]) => (right * way[0]) + (down * way[1]));
        onChange(ways ? lean(...ways) : {pressed: true});
    }, [face, onChange]);
    const handleKeyUp = useCallback(event => {
        if (WAYS[event.key]) onChange(UPRIGHT);
        else if (event.key === ' ' || event.key === 'Enter') onChange({pressed: false});
    }, [onChange]);
    const handleBlur = useCallback(() => {
        if (pressed || x !== 0.5 || y !== 0.5) onChange(Object.assign({pressed: false}, UPRIGHT));
    }, [onChange, pressed, x, y]);
    const [wide] = spot.size;
    return (
        <g
            aria-label={name}
            aria-pressed={pressed}
            className={styles.pushButton}
            data-testid="simulated-stick"
            role="button"
            tabIndex="0"
            transform={face.transform}
            onBlur={handleBlur}
            onKeyDown={handleKey}
            onKeyUp={handleKeyUp}
            onLostPointerCapture={release}
            onPointerDown={handleDown}
            onPointerMove={handleMove}
            onPointerUp={release}
        >
            {/* does not move: the places are measured on it */}
            <circle
                fill="#0b0c0e"
                r={wide / 2}
                ref={stick}
            />
            <circle
                className={styles.cap}
                cx={(x - 0.5) * wide * 0.6}
                cy={(y - 0.5) * wide * 0.6}
                fill={pressed ? '#855CD6' : '#3a3f4b'}
                r={wide * 0.38}
            />
        </g>
    );
};
Stick.propTypes = {
    name: PropTypes.string.isRequired,
    onChange: PropTypes.func.isRequired,
    ...SPOT
};

/** A switch that stays where it is put: a click or a key flips it. */
const Lever = ({name, onChange, side, spot, state}) => {
    const on = isOn(state, spot);
    const [width, height] = spot.size;
    // one that leans has no way of its own to be seen: a few millimetres stand for it
    const way = spot.slide || [Math.sin(spot.tilt * Math.PI / 180) * 12, 0, 0];
    const [right, down] = seenFrom(side, way);
    const [x, y] = seenFrom(side, spot.at);
    const share = on ? 1 : 0;
    const handleFlip = useCallback(event => {
        if (event.type === 'keydown') {
            if (event.key !== ' ' && event.key !== 'Enter') return;
            event.preventDefault();
            if (event.repeat) return;
        }
        onChange(flip(state, spot));
    }, [onChange, spot, state]);
    const middle = spot.slide ? [right / 2, down / 2] : [0, 0];
    const from = spot.slide ? 0 : -0.5;
    return (
        <g
            aria-checked={on}
            aria-label={spot.of ? `${name} ${spot.of}` : name}
            className={styles.pushButton}
            role="switch"
            tabIndex="0"
            transform={`translate(${x} ${y})`}
            onClick={handleFlip}
            onKeyDown={handleFlip}
        >
            <rect
                fill="transparent"
                height={height + Math.abs(down) + 1.4}
                width={width + Math.abs(right) + (spot.slide ? 0.6 : 2)}
                x={middle[0] - ((width + Math.abs(right) + (spot.slide ? 0.6 : 2)) / 2)}
                y={middle[1] - ((height + Math.abs(down) + 1.4) / 2)}
            />
            <rect
                className={styles.cap}
                fill={on ? '#855CD6' : '#f4f6f9'}
                height={height}
                rx="0.4"
                width={width}
                x={(right * (from + share)) - (width / 2)}
                y={(down * (from + share)) - (height / 2)}
            />
        </g>
    );
};
Lever.propTypes = {
    name: PropTypes.string.isRequired,
    onChange: PropTypes.func.isRequired,
    ...SPOT
};

const Knob = ({side, spot, state}) => {
    const [x, y] = seenFrom(side, spot.at);
    if (spot.slide) {
        const position = typeof state.position === 'number' ? state.position : 0.5;
        const [right, down] = seenFrom(side, spot.slide);
        const [width, height] = spot.size;
        return (
            <rect
                className={styles.outline}
                fill="#575E75"
                height={height}
                rx="1"
                width={width}
                x={x + (right * position) - (width / 2)}
                y={y + (down * position) - (height / 2)}
            />
        );
    }
    const share = spot.size ? spot.size[0] / 12 : 1;
    return (
        <g transform={`translate(${x} ${y}) rotate(${-driveOf(state, spot, 0)}) scale(${share})`}>
            <circle
                className={styles.outline}
                fill="#575E75"
                r="6"
            />
            <path
                d="M0 -1.5V-5"
                stroke="#ffffff"
                strokeLinecap="round"
                strokeWidth="1.2"
            />
        </g>
    );
};
Knob.propTypes = SPOT;

/**
 * The angle of a servo's spindle, frame by frame while it turns.
 * @param {object} state - the servo's state
 * @param {function(): number} now - the simulated time
 * @param {?object} [turning] - how far it got, where the world moves by weight and force
 * @returns {number} degrees
 */
const useServoAngle = (state, now, turning = null) => {
    const [, setFrame] = useState(0);
    const angle = angleOf(state, turning, now());
    const to = typeof state.to === 'number' ? state.to : 90;
    useEffect(() => {
        if (turning || angle === to) return;
        const frame = requestAnimationFrame(() => setFrame(n => n + 1));
        return () => cancelAnimationFrame(frame);
    });
    return angle;
};

const Spindle = ({now, side, spot, state, turning}) => {
    const [x, y] = seenFrom(side, spot.at);
    const angle = useServoAngle(state, now, turning);
    if (spot.arm) {
        return (<ArmView
            angle={((angle - 90) * ratioOf(spot)) + 90}
            side={side}
            spot={spot}
        />);
    }
    // counter-clockwise with a longer pulse, straight up at 90 degrees
    return (
        <g
            data-angle={Math.round(angle)}
            transform={`translate(${x} ${y}) rotate(${90 - angle})`}
        >
            <path
                className={styles.outline}
                d={`M-2.6 0L-1.6 ${-ARM}a1.6 1.6 0 0 1 3.2 0L2.6 0a2.6 2.6 0 0 1 -5.2 0z`}
                fill="#f4f6f9"
            />
            <circle
                fill="#575E75"
                r="1"
            />
        </g>
    );
};
Spindle.propTypes = {
    now: PropTypes.func.isRequired,
    turning: PropTypes.shape({angle: PropTypes.number}),
    ...SPOT
};

/** The picture of a colour screen. */
const ColourScreen = ({corner = 0, size: [wide, high], state, transform}) => {
    const canvas = useRef(null);
    const {height, light, picture, width} = state;
    useEffect(() => {
        const context = canvas.current.getContext('2d');
        const image = context.createImageData(width, height);
        paintColours(image.data, state);
        context.putImageData(image, 0, 0);
    }, [height, light, picture, width]);
    return (
        <foreignObject
            height={height}
            transform={`${transform} translate(${-wide / 2} ${-high / 2}) scale(${wide / width} ${high / height})`}
            width={width}
        >
            <canvas
                className={styles.colourScreen}
                data-testid="simulated-screen"
                height={height}
                ref={canvas}
                style={corner ? {borderRadius: `${100 * corner / wide}% / ${100 * corner / high}%`} : null}
                width={width}
            />
        </foreignObject>
    );
};
ColourScreen.propTypes = {
    /** How round its corners are, in millimetres */
    corner: PropTypes.number,
    size: PropTypes.arrayOf(PropTypes.number).isRequired,
    state: PropTypes.shape({
        height: PropTypes.number.isRequired,
        light: PropTypes.number.isRequired,
        /** RGB565, from the top left, row by row */
        picture: PropTypes.instanceOf(Uint16Array).isRequired,
        width: PropTypes.number.isRequired
    }).isRequired,
    transform: PropTypes.string.isRequired
};

/** How large a sheet is drawn: its true size, or as large as there is room for one. */
const sheetSize = (spot, [width, height]) => {
    const scale = Math.min(1, spot.size[0] / width, spot.size[1] / height);
    return [width * scale, height * scale];
};

const Screen = ({side, spot, state, width}) => {
    const [wide, high] = spot.size;
    const sheet = frameOf(spot);
    if (!state.on && !(sheet && state.millimetres)) return null;
    const {transform} = faceOf(side, spot);
    if (sheet) {
        const size = sheetSize(spot, state.millimetres);
        const middle = sheet.isBeside ? [size[0] / 2, 0] : [0, -size[1] / 2];
        return (
            <g transform={`${transform} translate(${middle.join(' ')})`}>
                <rect
                    fill={sheet.color}
                    height={size[1] + (2 * sheet.edge)}
                    width={size[0] + (2 * sheet.edge)}
                    x={(-size[0] / 2) - sheet.edge}
                    y={(-size[1] / 2) - sheet.edge}
                />
                {state.picture ? <ColourScreen
                    size={size}
                    state={state}
                    transform=""
                /> : null}
            </g>
        );
    }
    if (state.picture) {
        return (<ColourScreen
            corner={spot.corner}
            size={spot.size}
            state={state}
            transform={transform}
        />);
    }
    if (!state.pixels) return null;
    const rows = (state.pixels.length / width) * 8;
    return (
        <g transform={`${transform} translate(${-wide / 2} ${-high / 2}) scale(${wide / width} ${high / rows})`}>
            <path
                d={litPath(state.pixels, width, state.inverted === true)}
                data-testid="simulated-screen"
                shapeRendering="crispEdges"
                stroke="#bfe9ff"
                strokeOpacity={0.45 + (0.55 * ((state.contrast || 0) / 255))}
                strokeWidth="1"
            />
        </g>
    );
};
Screen.propTypes = {
    ...SPOT,
    width: PropTypes.number.isRequired
};

const nothing = {};

/** What is only to be seen where it faces the person. */
const FACES = ['button', 'knob', 'lever', 'stick', 'surface', 'touch'];

/**
 * A module's drawing. `device` is the id of its device; the modules on a board are the devices `board/<name>`, and are
 * seen from the same side as the board.
 */
const ModuleView = ({device, module: id, name, now, side: outerSide, states, turn, turnings = nothing, onSet}) => {
    const intl = useIntl();
    const module = useMemo(() => turnedModule(MODULES[id], turn), [id, turn]);
    const side = outerSide || sideOf(module);
    const state = states[device] || nothing;
    const handleChange = useCallback(change => onSet(device, change), [device, onSet]);
    // jaws are drawn half open
    const jaws = (module.jaws || []).flatMap(({axis, shape, travel}) => shape.map(body => (
        Object.assign({}, body, {at: body.at.map((n, i) => n + (axis[i] * travel / 2))}))));
    const bodies = module.shape.concat(jaws).map((body, i) => {
        const {x, y, width, height, isRound, near} = drawingOf(body, side);
        return {
            near,
            drawing: isRound ? (
                <circle
                    className={styles.outline}
                    cx={x}
                    cy={y}
                    fill={body.color}
                    key={i}
                    r={width / 2}
                />
            ) : (
                <rect
                    className={styles.outline}
                    fill={body.color}
                    height={height}
                    key={i}
                    rx="0.6"
                    width={width}
                    x={x - (width / 2)}
                    y={y - (height / 2)}
                />
            )
        };
    });
    const inside = Object.entries(module.modules).filter(([, {on}]) => !on)
        .map(([key, inner]) => {
            const [x, y, near] = seenFrom(side, inner.at);
            return {
                near: near + nearest(turnedModule(MODULES[inner.use], inner.turn), side),
                drawing: (
                    <g
                        key={key}
                        transform={`translate(${x} ${y})`}
                    >
                        <ModuleView
                            device={innerDevice(device, key)}
                            module={inner.use}
                            name={nameOf(intl, innerDevice(device, key), inner.name)}
                            now={now}
                            side={side}
                            states={states}
                            turn={inner.turn}
                            turnings={turnings}
                            onSet={onSet}
                        />
                    </g>
                )
            };
        });
    return (
        <g data-module={id}>
            {bodies.concat(inside).sort((a, b) => a.near - b.near)
                .map(({drawing}) => drawing)}
            {Object.entries(module.spots).map(([key, spot]) => {
                if (FACES.includes(spot.kind) && !faceOf(side, spot).isSeen) return null;
                if (spot.kind === 'light') {
                    return (<Lights
                        key={key}
                        side={side}
                        spot={spot}
                        state={state}
                    />);
                }
                if (spot.kind === 'button') {
                    return (<PushButton
                        key={key}
                        name={name}
                        side={side}
                        spot={spot}
                        state={state}
                        onChange={handleChange}
                    />);
                }
                if (spot.kind === 'lever') {
                    return (<Lever
                        key={key}
                        name={name}
                        side={side}
                        spot={spot}
                        state={state}
                        onChange={handleChange}
                    />);
                }
                if (spot.kind === 'stick') {
                    return (<Stick
                        key={key}
                        name={name}
                        side={side}
                        spot={spot}
                        state={state}
                        onChange={handleChange}
                    />);
                }
                if (spot.kind === 'touch') {
                    return (<TouchPanel
                        key={key}
                        side={side}
                        spot={spot}
                        state={state}
                        onChange={handleChange}
                    />);
                }
                if (spot.kind === 'knob') {
                    return (<Knob
                        key={key}
                        side={side}
                        spot={spot}
                        state={state}
                    />);
                }
                if (spot.kind === 'spindle') {
                    return (<Spindle
                        key={key}
                        now={now}
                        side={side}
                        spot={spot}
                        state={state}
                        turning={turnings[device]}
                    />);
                }
                if (spot.kind === 'surface') {
                    return (<Screen
                        key={key}
                        side={side}
                        spot={spot}
                        state={state}
                        width={module.behaviour.settings.width}
                    />);
                }
                return null;
            })}
        </g>
    );
};
ModuleView.propTypes = {
    device: PropTypes.string.isRequired,
    module: PropTypes.string.isRequired,
    name: PropTypes.string.isRequired,
    now: PropTypes.func.isRequired,
    onSet: PropTypes.func.isRequired,
    /** The side to look at; the module's own without it */
    side: PropTypes.string,
    states: PropTypes.objectOf(PropTypes.object).isRequired,
    /** How it sits in the module around it, a quaternion */
    turn: PropTypes.arrayOf(PropTypes.number),
    /** How far each servo got, where the world moves by weight and force */
    turnings: PropTypes.objectOf(PropTypes.object)
};

/** Whether something with a shape of its own turns with a spindle of a module, or of one in it. */
const hasArm = ({modules, spots}) => Object.values(spots).some(({arm}) => arm) ||
    Object.values(modules).some(({use}) => hasArm(MODULES[use]));

/**
 * What of the plane a module's drawing takes: its size, and the way a servo's arm sweeps.
 * @param {object} module - a module of @makerblocks/simulator
 * @param {object} [state] - the state of its device: a sheet of e-paper and a glass have their size there
 * @returns {{x: number, y: number, width: number, height: number}} in millimetres
 */
const extentOf = (module, {millimetres} = nothing) => {
    const side = sideOf(module);
    const [width, , depth] = module.size;
    const isPlain = side === 'above' && !hasArm(module);
    const box = isPlain ? {left: -width / 2, right: width / 2, top: -depth / 2, bottom: depth / 2} :
        roomOf(module, side);
    Object.values(module.spots).filter(spot => spot.kind === 'spindle' && !spot.arm)
        .forEach(({at: [x, , y]}) => {
            box.left = Math.min(box.left, x - ARM - 2);
            box.right = Math.max(box.right, x + ARM + 2);
            box.top = Math.min(box.top, y - ARM - 2);
        });
    Object.values(module.spots).filter(spot => frameOf(spot) && millimetres)
        .forEach(spot => {
            const {edge, isBeside} = frameOf(spot);
            const [wide, high] = sheetSize(spot, millimetres);
            const [x, y] = isBeside ? [spot.at[0] + (wide / 2), spot.at[2]] : [spot.at[0], spot.at[2] - (high / 2)];
            box.left = Math.min(box.left, x - (wide / 2) - edge);
            box.right = Math.max(box.right, x + (wide / 2) + edge);
            box.top = Math.min(box.top, y - (high / 2) - edge);
            box.bottom = Math.max(box.bottom, isBeside ? y + (high / 2) + edge : box.bottom);
        });
    const edge = 1.5;
    return {
        x: box.left - edge,
        y: box.top - edge,
        width: box.right - box.left + (2 * edge),
        height: box.bottom - box.top + (2 * edge)
    };
};

export {ModuleView as default, extentOf, litPath, useServoAngle};
