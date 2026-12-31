/**
 * OpenBlock / MakerBlocks: the Simulation tab (docs/design-simulation.md): the program on a simulated board, the board
 * and the wired parts in 3D or each as a 2D control, and a console. The container holds the run; this is what it looks
 * like.
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';
import {MODULES} from '@makerblocks/simulator';

import BatterySlider from './battery-slider.jsx';
import CameraCard from './camera-card.jsx';
import CircuitNotes from './circuit-notes.jsx';
import WebNotes from './web-notes.jsx';
import ownDevices, {devicesInside, pinName} from './device-names';
import GestureCard from './gesture-card.jsx';
import {BluetoothCard, EncoderCard, RemoteCard, SerialCard} from './input-card.jsx';
import KeyFields, {KEYS} from './key-field.jsx';
import MicrophoneCard from './microphone-card.jsx';
import ModuleView, {extentOf, useServoAngle} from './module-view.jsx';
import PartReadout, {DOING, LevelSlider, QuantitySliders} from './part-card.jsx';
import SdCardSwitch from './sd-card-switch.jsx';
import SensorCard, {MotorReadout, SENSING} from './sensor-card.jsx';
import TiltCard from './tilt-card.jsx';
import SoundReadout, {MuteButton, SOUND} from './sound-card.jsx';
import {giveKey, keyName, keysOf, targetsOf} from '../../lib/simulation/keys';
import useKeys from '../../lib/simulation/use-keys';
import {HEARING} from '../../lib/simulation/use-microphone';
import {SOUNDING} from '../../lib/simulation/use-sound';
import WorldView from './world-view.jsx';
import styles from './simulation-tab.css';

const messages = defineMessages({
    speed: {
        id: 'gui.simulation.speed',
        defaultMessage: 'Speed',
        description: 'Label of the menu for how fast the simulated time runs'
    },
    fullSpeed: {
        id: 'gui.simulation.fullSpeed',
        defaultMessage: 'Skip waiting',
        description: 'Speed of the simulation at which waits in the program take no time'
    },
    time: {
        id: 'gui.simulation.time',
        defaultMessage: 'Simulated time',
        description: 'Tooltip of the time a simulated program has been running'
    },
    console: {
        id: 'gui.simulation.console',
        defaultMessage: 'What the program prints',
        description: 'Label of the text a simulated program printed'
    },
    limits: {
        id: 'gui.simulation.limits',
        defaultMessage: 'The board\'s own Bluetooth does nothing here, there are no other boards, ' +
            'and only websites that allow it can be read. A real board is slower and has less memory.',
        description: 'Under the console of the Simulation tab: how the simulation differs from a board'
    },
    close: {
        id: 'gui.simulation.closeCard',
        defaultMessage: 'Close {name}',
        description: 'Accessibility label of the button that closes the control of a simulated part'
    },
    open: {
        id: 'gui.simulation.openCards',
        defaultMessage: 'Controls of the parts',
        description: 'Label of the buttons under the 3D view that open the control of a simulated part'
    },
    reached: {
        id: 'gui.simulation.reached',
        defaultMessage: '{thing} after {time}',
        description: 'Over the 3D view: a thing in a goal, and when it got there, such as "Ball (1) after 3.2 sec"'
    },
    position: {
        id: 'gui.simulation.position',
        defaultMessage: 'Position of {name}',
        description: 'Accessibility label of the slider that turns a simulated knob'
    }
});

const SPEEDS = [0.1, 0.5, 1, 2, 10, Infinity];

const formatSeconds = (intl, time) => intl.formatNumber(time / 1000, {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
    style: 'unit',
    unit: 'second'
});

const RunTime = ({now, isRunning}) => {
    const intl = useIntl();
    const [, setTick] = useState(0);
    useEffect(() => {
        if (!isRunning) return;
        const timer = setInterval(() => setTick(tick => tick + 1), 100);
        return () => clearInterval(timer);
    }, [isRunning]);
    return (
        <span
            className={styles.time}
            data-testid="simulation-time"
            title={intl.formatMessage(messages.time)}
        >
            {formatSeconds(intl, now())}
        </span>
    );
};
RunTime.propTypes = {isRunning: PropTypes.bool.isRequired, now: PropTypes.func.isRequired};

const ServoReadout = ({now, state, turning}) => (
    <span className={classNames({[styles.tooMuch]: turning && turning.isBlocked})}>
        <FormattedMessage
            defaultMessage="{angle}°"
            description="The angle a simulated servo is at"
            id="gui.simulation.angle"
            values={{angle: Math.round(useServoAngle(state, now, turning))}}
        />
        {turning && turning.isBlocked ? (
            <div>
                <FormattedMessage
                    defaultMessage="Blocked: it is not strong enough to turn on. A real servo gets hot."
                    description="Warning at a simulated servo that pushes against something and does not get further"
                    id="gui.simulation.blocked"
                />
            </div>
        ) : null}
    </span>
);
ServoReadout.propTypes = {
    now: PropTypes.func.isRequired,
    state: PropTypes.objectOf(PropTypes.any).isRequired,
    turning: PropTypes.shape({angle: PropTypes.number, isBlocked: PropTypes.bool})
};

const KnobSlider = ({device, state, onSet}) => {
    const intl = useIntl();
    const position = typeof state.position === 'number' ? state.position : 0.5;
    const handleChange = useCallback(event => {
        onSet(device.id, {position: Number(event.target.value) / 100});
    }, [device.id, onSet]);
    return (
        <>
            <input
                aria-label={intl.formatMessage(messages.position, {name: device.name})}
                className={styles.slider}
                max="100"
                min="0"
                type="range"
                value={Math.round(position * 100)}
                onChange={handleChange}
            />
            <span>{intl.formatNumber(position, {style: 'percent'})}</span>
        </>
    );
};
KnobSlider.propTypes = {
    device: PropTypes.shape({id: PropTypes.string, name: PropTypes.string}).isRequired,
    onSet: PropTypes.func.isRequired,
    state: PropTypes.objectOf(PropTypes.any).isRequired
};

const LedReadout = ({state}) => {
    const intl = useIntl();
    return (
        <span className={classNames({[styles.tooMuch]: state.tooMuch})}>
            <FormattedMessage
                defaultMessage="{current} mA"
                description="The current through a simulated LED"
                id="gui.simulation.current"
                values={{current: intl.formatNumber(state.milliamps || 0, {maximumFractionDigits: 1})}}
            />
            {state.tooMuch ? (
                <div>
                    <FormattedMessage
                        defaultMessage="Too much: a real LED or pin would be damaged. Put a resistor in its line."
                        description="Warning at a simulated LED without a resistor"
                        id="gui.simulation.tooMuchCurrent"
                    />
                </div>
            ) : null}
        </span>
    );
};
LedReadout.propTypes = {state: PropTypes.objectOf(PropTypes.any).isRequired};

const VibrationReadout = ({state}) => {
    const intl = useIntl();
    return state.strength > 0 ? (
        <FormattedMessage
            defaultMessage="Vibrates at {share}"
            description="What a simulated vibration motor does; {share} is a percentage of its full strength"
            id="gui.simulation.vibrates"
            values={{share: intl.formatNumber(state.strength, {style: 'percent'})}}
        />
    ) : (
        <FormattedMessage
            defaultMessage="Does not vibrate"
            description="What the simulated vibration motor of a watch does"
            id="gui.simulation.vibratesNot"
        />
    );
};
VibrationReadout.propTypes = {state: PropTypes.objectOf(PropTypes.any).isRequired};

/** What a clock chip says; nothing before the first run. */
const ClockReadout = ({state}) => {
    const intl = useIntl();
    if (!state.time) return null;
    return (<time dateTime={state.time}>
        {intl.formatDate(new Date(state.time.replace(' ', 'T')), {dateStyle: 'medium', timeStyle: 'medium'})}
    </time>);
};
ClockReadout.propTypes = {state: PropTypes.objectOf(PropTypes.any).isRequired};

const nothing = {};

/** The pixels a millimetre takes: a small part is drawn larger than the board it belongs to. */
const scaleOf = extent => Math.min(9, 210 / extent.width, 300 / extent.height);

const DeviceCard = props => {
    const {board, camera, device, module, now, sound, states, turnings = nothing, onClose, onFeed, onSet} = props;
    const intl = useIntl();
    const handleClose = useCallback(() => onClose(device.id), [device.id, onClose]);
    const state = states[device.id] || nothing;
    const extent = extentOf(MODULES[module], state);
    const scale = scaleOf(extent);
    const isShaking = device.is === 'load' && device.settings.isShaking;
    return (
        <section
            aria-label={device.name}
            className={styles.card}
            data-device={device.id}
        >
            <h3 className={styles.cardTitle}>{device.name}</h3>
            {onClose ? (
                <button
                    aria-label={intl.formatMessage(messages.close, {name: device.name})}
                    className={styles.closeCard}
                    type="button"
                    onClick={handleClose}
                >
                    {'×'}
                </button>
            ) : null}
            <svg
                className={styles.drawing}
                height={extent.height * scale}
                viewBox={`${extent.x} ${extent.y} ${extent.width} ${extent.height}`}
                width={extent.width * scale}
            >
                <ModuleView
                    device={device.id}
                    module={module}
                    name={device.name}
                    now={now}
                    states={states}
                    turnings={turnings}
                    onSet={onSet}
                />
            </svg>
            <div
                className={styles.readout}
                data-testid="simulation-readout"
            >
                {device.is === 'divider' ? <KnobSlider
                    device={device}
                    state={state}
                    onSet={onSet}
                /> : null}
                {['battery', 'power-chip', 'pybit-chip'].includes(device.is) ? <BatterySlider
                    device={device}
                    state={state}
                    onSet={onSet}
                /> : null}
                {device.is === 'servo' ? <ServoReadout
                    now={now}
                    state={state}
                    turning={turnings[device.id]}
                /> : null}
                {['led', 'rgb-led'].includes(device.is) ? <LedReadout state={state} /> : null}
                {device.is === 'vibration' || isShaking ? <VibrationReadout state={state} /> : null}
                {DOING.includes(device.is) && !isShaking ? <PartReadout
                    device={device}
                    state={state}
                /> : null}
                {device.settings && device.settings.measures ? <QuantitySliders
                    device={device}
                    state={state}
                    onSet={onSet}
                /> : null}
                {device.is === 'gauge' && device.settings.acts ? <LevelSlider
                    device={device}
                    state={state}
                    onSet={onSet}
                /> : null}
                {device.is === 'clock-chip' ? <ClockReadout state={state} /> : null}
                {['accelerometer', 'microbit-motion'].includes(device.is) ? <TiltCard
                    device={device}
                    state={state}
                    onFeed={onFeed}
                    onSet={onSet}
                /> : null}
                {device.is === 'motor' ? <MotorReadout
                    state={state}
                    turning={turnings[device.id]}
                /> : null}
                {device.is === 'encoder' ? <EncoderCard
                    device={device}
                    state={state}
                    onSet={onSet}
                /> : null}
                {device.is === 'infrared-receiver' ? <RemoteCard
                    device={device}
                    state={state}
                    onSet={onSet}
                /> : null}
                {['radio', 'serial-radio'].includes(device.is) ? <SerialCard
                    device={device}
                    state={state}
                    onFeed={onFeed}
                /> : null}
                {device.is === 'bluetooth-adapter' ? <BluetoothCard
                    device={device}
                    state={state}
                    onFeed={onFeed}
                /> : null}
                {SENSING.includes(device.is) ? <SensorCard
                    device={device}
                    state={state}
                    onSet={onSet}
                /> : null}
                {SOUNDING.includes(device.is) ? <SoundReadout
                    device={device}
                    sound={sound}
                    state={state}
                /> : null}
                {device.is === 'card-slot' ? <SdCardSwitch
                    device={device}
                    state={state}
                    onSet={onSet}
                /> : null}
                {device.is === 'camera' ? <CameraCard
                    device={device}
                    eyes={camera.eyes}
                    isRunning={camera.isRunning}
                    seen={camera.seen}
                    state={state}
                    onSet={onSet}
                /> : null}
                {HEARING.includes(device.is) ? <MicrophoneCard
                    device={device}
                    state={state}
                    onFeed={onFeed}
                    onSet={onSet}
                /> : null}
            </div>
            <GestureCard
                board={board}
                device={device.id}
                isRunning={camera.isRunning}
                onFeed={onFeed}
            />
            <KeyFields
                board={board}
                device={device.id}
            />
        </section>
    );
};
DeviceCard.propTypes = {
    /** The keys of the computer that press the parts */
    board: KEYS.isRequired,
    /** For the card of a camera: the CameraEyes, whether the program goes on, and what the simulator shows now */
    camera: PropTypes.shape({eyes: PropTypes.object, isRunning: PropTypes.bool, seen: PropTypes.func}).isRequired,
    device: PropTypes.shape({
        id: PropTypes.string,
        is: PropTypes.string,
        name: PropTypes.string,
        settings: PropTypes.objectOf(PropTypes.any)
    }).isRequired,
    module: PropTypes.string.isRequired,
    now: PropTypes.func.isRequired,
    /** Closes the card, where it can be closed */
    onClose: PropTypes.func,
    onFeed: PropTypes.func.isRequired,
    onSet: PropTypes.func.isRequired,
    sound: SOUND.isRequired,
    states: PropTypes.objectOf(PropTypes.object).isRequired,
    turnings: PropTypes.objectOf(PropTypes.object)
};

/** What is in each goal of the world. */
const Goals = ({goals, nameOf}) => (
    <ul
        className={styles.goals}
        data-testid="simulation-goals"
    >
        {goals.map(({id, use, inside}) => (
            <li key={id}>
                {inside.length ? (
                    <FormattedMessage
                        defaultMessage="In {goal}: {things}"
                        description="Over the 3D view: which things are in a goal, such as 'In Goal (1): Ball (1)'"
                        id="gui.simulation.inGoal"
                        values={{goal: nameOf(id, use), things: inside.join(', ')}}
                    />
                ) : (
                    <FormattedMessage
                        defaultMessage="Nothing in {goal}"
                        description="Over the 3D view: a goal is still empty"
                        id="gui.simulation.emptyGoal"
                        values={{goal: nameOf(id, use)}}
                    />
                )}
            </li>
        ))}
    </ul>
);
Goals.propTypes = {
    goals: PropTypes.arrayOf(PropTypes.shape({
        id: PropTypes.string,
        inside: PropTypes.arrayOf(PropTypes.string),
        use: PropTypes.string
    })).isRequired,
    nameOf: PropTypes.func.isRequired
};

/** How the robot does on a course of tiles: its time, its laps, and whether it left the line. */
const Race = ({race: {isFinished, laps, left, time}}) => {
    const intl = useIntl();
    const best = laps.length ? Math.min(...laps) : 0;
    return (
        <ul
            className={styles.goals}
            data-finished={isFinished}
            data-testid="simulation-race"
        >
            <li>
                {isFinished ? (
                    <FormattedMessage
                        defaultMessage="Finished in {time}"
                        description="Over the 3D view: the robot came to the finish of its course of tiles"
                        id="gui.simulation.race.finished"
                        values={{time: formatSeconds(intl, time)}}
                    />
                ) : (
                    <FormattedMessage
                        defaultMessage="On the way for {time}"
                        description="Over the 3D view: how long the robot has been driving on its course of tiles"
                        id="gui.simulation.race.running"
                        values={{time: formatSeconds(intl, time)}}
                    />
                )}
                {left === null ? null : (
                    <>
                        {' · '}
                        <FormattedMessage
                            defaultMessage={'{count, plural, =0 {never left the line} one {left the line once} ' +
                                'other {left the line # times}}'}
                            description="After the robot's time on its course of tiles: how often it left the line"
                            id="gui.simulation.race.left"
                            values={{count: left}}
                        />
                    </>
                )}
            </li>
            {laps.length ? (
                <li>
                    <FormattedMessage
                        defaultMessage="Laps: {count} · last {last} · best {best}"
                        description="Over the 3D view: how often the robot went round, the last time and the fastest"
                        id="gui.simulation.race.laps"
                        values={{
                            count: laps.length,
                            last: formatSeconds(intl, laps[laps.length - 1]),
                            best: formatSeconds(intl, best)
                        }}
                    />
                </li>
            ) : null}
        </ul>
    );
};
Race.propTypes = {
    race: PropTypes.shape({
        isFinished: PropTypes.bool,
        laps: PropTypes.arrayOf(PropTypes.number),
        left: PropTypes.number,
        time: PropTypes.number
    }).isRequired
};

/** What blocks of the program may not do in the simulator. */
const DOUBTS = PropTypes.arrayOf(PropTypes.shape({
    names: PropTypes.arrayOf(PropTypes.string),
    sentence: PropTypes.string
}));

/** What the simulation leaves out, and what is wrong with the circuit. */
const Notes = ({
    board, doubts, floating, isOlderVersion, isRealtimeMode, missing, notSimulated, outdated, problems
}) => (
    <>
        {problems.length ? (
            <div
                className={styles.problems}
                data-testid="simulation-problems"
                role="alert"
            >
                <FormattedMessage
                    defaultMessage="The program cannot run yet:"
                    description="Heading on the Simulation tab above the reasons why Run did not start the program"
                    id="gui.simulation.cannotRun"
                />
                <ul>
                    {problems.map(text => <li key={text}>{text}</li>)}
                </ul>
            </div>
        ) : null}
        {isOlderVersion ? (
            <p className={styles.note}>
                <FormattedMessage
                    defaultMessage="The simulated micro:bit is a V2. Your V1 has no speaker, microphone or logo to touch." // eslint-disable-line @stylistic/max-len
                    description="Note on the Simulation tab when the chosen board is a micro:bit V1"
                    id="gui.simulation.microbitV1"
                />
            </p>
        ) : null}
        {isRealtimeMode ? (
            <p className={styles.note}>
                <FormattedMessage
                    defaultMessage="To run your blocks here, set the program mode to Upload."
                    description="Note on the Simulation tab while the editor is in live mode"
                    id="gui.simulation.liveMode"
                />
            </p>
        ) : null}
        {notSimulated.length ? (
            <p className={styles.note}>
                <FormattedMessage
                    defaultMessage="Not simulated yet: {names}. The program runs as if they were not there."
                    description="Note on the Simulation tab naming wired parts that do nothing in the simulation"
                    id="gui.simulation.notSimulated"
                    values={{names: notSimulated.join(', ')}}
                />
            </p>
        ) : null}
        {missing.length ? (
            <p className={styles.note}>
                <FormattedMessage
                    defaultMessage="These extensions cannot run in the simulation: {names}"
                    description="Note on the Simulation tab naming extensions made for the board's processor only"
                    id="gui.simulation.missingModules"
                    values={{names: missing.join(', ')}}
                />
            </p>
        ) : null}
        {doubts.length ? (
            <div
                className={styles.note}
                data-testid="simulation-doubts"
            >
                <FormattedMessage
                    defaultMessage="Blocks of this program that run C++ of an extension:"
                    description="Heading on the Simulation tab above blocks and what they may not do in the simulator"
                    id="gui.simulation.doubts"
                />
                <ul>
                    {doubts.map(({sentence, names}) => (
                        <li key={sentence}><b>{names.join(', ')}</b>{` – ${sentence}`}</li>
                    ))}
                </ul>
            </div>
        ) : null}
        {outdated.length ? (
            <p className={styles.note}>
                <FormattedMessage
                    defaultMessage="These extensions have C++ that was not built for this simulation: {names}. Import them again to run it." // eslint-disable-line @stylistic/max-len
                    description="Note on the Simulation tab naming MakeCode extensions imported before their C++ could run there" // eslint-disable-line @stylistic/max-len
                    id="gui.simulation.outdatedNatives"
                    values={{names: outdated.join(', ')}}
                />
            </p>
        ) : null}
        {floating.length ? (
            <p className={styles.note}>
                <FormattedMessage
                    defaultMessage="Nothing gives these pins a level, so the program reads chance values: {pins}"
                    description="Note on the Simulation tab about input pins that are not connected"
                    id="gui.simulation.floatingPins"
                    values={{pins: floating.map(gpio => pinName(board, gpio)).join(', ')}}
                />
            </p>
        ) : null}
    </>
);
Notes.propTypes = {
    board: PropTypes.string.isRequired,
    doubts: DOUBTS.isRequired,
    floating: PropTypes.arrayOf(PropTypes.number).isRequired,
    isOlderVersion: PropTypes.bool,
    isRealtimeMode: PropTypes.bool,
    missing: PropTypes.arrayOf(PropTypes.string).isRequired,
    outdated: PropTypes.arrayOf(PropTypes.string).isRequired,
    notSimulated: PropTypes.arrayOf(PropTypes.string).isRequired,
    problems: PropTypes.arrayOf(PropTypes.string).isRequired
};

const Status = ({view}) => {
    if (view.error !== null) {
        return (<FormattedMessage
            defaultMessage="The program stopped with an error"
            description="State of a simulated program"
            id="gui.simulation.failed"
        />);
    }
    if (view.status === 'starting') {
        return (<FormattedMessage
            defaultMessage="Starting…"
            description="State of a simulated program"
            id="gui.simulation.starting"
        />);
    }
    if (view.status === 'ended') {
        return (<FormattedMessage
            defaultMessage="The program is at its end"
            description="State of a simulated program"
            id="gui.simulation.ended"
        />);
    }
    if (view.status === 'reset') {
        return (<FormattedMessage
            defaultMessage="The program restarted the board"
            description="State of a simulated program that ended by a restart of its board"
            id="gui.simulation.reset"
        />);
    }
    return null;
};
Status.propTypes = {view: PropTypes.shape({error: PropTypes.string, status: PropTypes.string}).isRequired};

const Console = ({text, error}) => {
    const intl = useIntl();
    const box = useRef(null);
    const atEnd = useRef(true);
    const handleScroll = useCallback(() => {
        const {scrollHeight, scrollTop, clientHeight} = box.current;
        atEnd.current = scrollHeight - scrollTop - clientHeight < 8;
    }, []);
    useEffect(() => {
        if (atEnd.current) box.current.scrollTop = box.current.scrollHeight;
    }, [text, error]);
    return (
        <pre
            aria-label={intl.formatMessage(messages.console)}
            className={styles.console}
            data-testid="simulation-console"
            ref={box}
            tabIndex="0"
            onScroll={handleScroll}
        >
            {text}
            {error === null ? null : <span className={styles.error}>{error}</span>}
        </pre>
    );
};
Console.propTypes = {error: PropTypes.string, text: PropTypes.string.isRequired};

const NoSimulation = ({boardName, supported, onChooseBoard}) => (
    <div className={classNames(styles.simulationTab, styles.emptyState)}>
        <h2 className={styles.emptyTitle}>
            {boardName === null ? (
                <FormattedMessage
                    defaultMessage="Choose a board first"
                    description="Shown on the Simulation tab while the project has no board"
                    id="gui.simulation.noBoardTitle"
                />
            ) : (
                <FormattedMessage
                    defaultMessage="{board} cannot be simulated yet"
                    description="Shown on the Simulation tab for a board the simulator does not know"
                    id="gui.simulation.unsupportedTitle"
                    values={{board: boardName}}
                />
            )}
        </h2>
        <p className={styles.emptyText}>
            <FormattedMessage
                defaultMessage="The simulation knows these boards: {boards}"
                description="Shown on the Simulation tab for a board the simulator does not know"
                id="gui.simulation.supportedBoards"
                values={{boards: supported.join(', ')}}
            />
        </p>
        <button
            className={styles.runButton}
            type="button"
            onClick={onChooseBoard}
        >
            <FormattedMessage
                defaultMessage="Choose a board"
                description="Button on the Simulation tab that opens the board library"
                id="gui.simulation.chooseBoard"
            />
        </button>
    </div>
);
NoSimulation.propTypes = {
    boardName: PropTypes.string,
    onChooseBoard: PropTypes.func.isRequired,
    supported: PropTypes.arrayOf(PropTypes.string).isRequired
};

const OpenCard = ({board, device, isOpen, onToggle}) => {
    const handleClick = useCallback(() => onToggle(device.id), [device.id, onToggle]);
    // the key of its only button
    const [only, ...others] = board.targets.filter(({card}) => card === device.id);
    const code = only && !others.length ? board.keys[only.id] : null;
    return (
        <button
            aria-pressed={isOpen}
            className={styles.openCard}
            type="button"
            onClick={handleClick}
        >
            {device.name}
            {code ? <kbd aria-hidden="true">{keyName(code)}</kbd> : null}
        </button>
    );
};
OpenCard.propTypes = {
    board: KEYS.isRequired,
    device: PropTypes.shape({id: PropTypes.string, name: PropTypes.string}).isRequired,
    isOpen: PropTypes.bool.isRequired,
    onToggle: PropTypes.func.isRequired
};

const SimulationTab = props => {
    const {boardName, camera, circuit, doubts, eyes, isIn3d, isOlderVersion, isRealtimeMode, keys: chosenKeys,
        microphone, missing, now, outdated, onAssembly, onBack, onChooseBoard, onFeed, onIn3d, onKeys, onPause,
        onRedo, onRun, onSet, onSpeed, onStop, onUndo, problems, sound, speed, supported, view, world} = props;
    const intl = useIntl();
    const [isBuilding, setIsBuilding] = useState(false);
    const [has3d, setHas3d] = useState(true);
    const [open, setOpen] = useState([]);
    const [facing, setFacing] = useState(null);
    const handleIn3d = useCallback(() => onIn3d(!isIn3d), [isIn3d, onIn3d]);
    // what is built is the world at the start
    const handleBuild = useCallback(() => {
        if (!isBuilding) onBack();
        setIsBuilding(!isBuilding);
    }, [isBuilding, onBack]);
    const handleRun = useCallback(() => {
        // the panel shows the start: what moves is seen without it
        setIsBuilding(false);
        onRun();
    }, [onRun]);
    const handleUnavailable = useCallback(() => setHas3d(false), []);
    const handleToggleCard = useCallback(id => {
        setOpen(before => (before.includes(id) ? before.filter(other => other !== id) : before.concat(id)));
    }, []);
    const handleName = useCallback(id => {
        handleToggleCard(id);
        if (!open.includes(id)) setFacing({device: id});
    }, [handleToggleCard, open]);
    const handleOpenCard = useCallback(id => {
        setOpen(before => (before.includes(id) ? before : before.concat(id)));
    }, []);
    const handlePause = useCallback(() => onPause(!view.paused), [onPause, view.paused]);
    const handleSpeed = useCallback(event => onSpeed(Number(event.target.value)), [onSpeed]);
    const latest = useRef(view);
    latest.current = view;
    const seen = useCallback(() => {
        const {drawn, states, world: moved} = latest.current;
        return {drawn, states, world: moved, now: now()};
    }, [now]);
    const things = useMemo(() => {
        if (!circuit) return [];
        const host = {id: 'board', is: 'board', module: circuit.board, name: boardName};
        const others = (circuit.hosts || []).map(other => Object.assign({is: 'host'}, other));
        return [host, ...others].flatMap(one => [one, ...ownDevices(intl, circuit, one)])
            .concat(circuit.devices.filter(({id}) => !id.includes('/')));
    }, [boardName, circuit, intl]);
    const devices = useMemo(() => devicesInside(intl, things), [intl, things]);
    const targets = useMemo(() => targetsOf(devices), [devices]);
    const keyboard = useMemo(() => {
        const keys = keysOf(targets, chosenKeys);
        return {
            give: (id, code, isShared) => onKeys(giveKey(chosenKeys, keys, id, code, isShared)),
            keys,
            names: Object.fromEntries(devices.map(({id, name}) => [id, name])),
            targets
        };
    }, [chosenKeys, devices, onKeys, targets]);
    const isRunning = view.status === 'running' || view.status === 'starting';
    useKeys({
        isActive: isRunning && !isBuilding, keys: keyboard.keys, targets, states: view.states, onSet, onFeed
    });
    if (!circuit) {
        return (<NoSimulation
            boardName={boardName}
            supported={supported}
            onChooseBoard={onChooseBoard}
        />);
    }
    const cameras = {eyes, isRunning: isRunning && !view.paused, seen};
    const parts = circuit.devices.filter(({id}) => !id.includes('/'));
    const isShownIn3d = isIn3d && has3d;
    const moved = view.world;
    const goals = moved ? world.assembly.items.filter(({id}) => moved.goals[id]).map(({id, use}) => ({
        id,
        use,
        inside: world.assembly.items.filter(item => item.id in moved.goals[id]).map(item => intl.formatMessage(
            messages.reached,
            {thing: world.nameOf(item.id, item.use), time: formatSeconds(intl, moved.goals[id][item.id])}
        ))
    })) : [];
    return (
        <div className={styles.simulationTab}>
            <div className={styles.toolbar}>
                {isRunning ? (
                    <button
                        className={styles.stopButton}
                        data-testid="simulation-stop"
                        type="button"
                        onClick={onStop}
                    >
                        <FormattedMessage
                            defaultMessage="Stop"
                            description="Button that ends a simulated program"
                            id="gui.simulation.stop"
                        />
                    </button>
                ) : (
                    <button
                        className={styles.runButton}
                        data-testid="simulation-run"
                        type="button"
                        onClick={handleRun}
                    >
                        <FormattedMessage
                            defaultMessage="Run"
                            description="Button that runs the program on the simulated board"
                            id="gui.simulation.run"
                        />
                    </button>
                )}
                <button
                    className={styles.button}
                    data-testid="simulation-pause"
                    disabled={!isRunning}
                    type="button"
                    onClick={handlePause}
                >
                    {view.paused ? (
                        <FormattedMessage
                            defaultMessage="Go on"
                            description="Button that lets a paused simulated program go on"
                            id="gui.simulation.resume"
                        />
                    ) : (
                        <FormattedMessage
                            defaultMessage="Pause"
                            description="Button that pauses a simulated program"
                            id="gui.simulation.pause"
                        />
                    )}
                </button>
                <label className={styles.speed}>
                    {intl.formatMessage(messages.speed)}
                    <select
                        data-testid="simulation-speed"
                        value={String(speed)}
                        onChange={handleSpeed}
                    >
                        {SPEEDS.map(value => (
                            <option
                                key={value}
                                value={String(value)}
                            >
                                {Number.isFinite(value) ?
                                    `${intl.formatNumber(value)}×` : intl.formatMessage(messages.fullSpeed)}
                            </option>
                        ))}
                    </select>
                </label>
                {parts.some(({is}) => SOUNDING.includes(is)) ? <MuteButton sound={sound} /> : null}
                <RunTime
                    isRunning={isRunning && !view.paused}
                    now={now}
                />
                <span
                    className={classNames(styles.status, {[styles.error]: view.error !== null})}
                    data-testid="simulation-status"
                    role="status"
                >
                    <Status view={view} />
                </span>
                {isRunning && moved && moved.rate < 1 ? (
                    <span data-testid="simulation-rate">
                        <FormattedMessage
                            defaultMessage="This computer is too slow for all that moves: {rate} of the speed"
                            description="Beside the simulated time; {rate} is a percentage"
                            id="gui.simulation.slow"
                            values={{rate: intl.formatNumber(moved.rate, {style: 'percent'})}}
                        />
                    </span>
                ) : null}
                <span className={styles.views}>
                    {moved && !isRunning ? (
                        <button
                            className={styles.button}
                            data-testid="simulation-back"
                            type="button"
                            onClick={onBack}
                        >
                            <FormattedMessage
                                defaultMessage="Back to the start"
                                description="Button that puts everything a program moved in 3D back where it was built"
                                id="gui.simulation.back"
                            />
                        </button>
                    ) : null}
                    {isShownIn3d ? (
                        <button
                            aria-pressed={isBuilding}
                            className={styles.button}
                            data-testid="simulation-build-button"
                            type="button"
                            onClick={handleBuild}
                        >
                            <FormattedMessage
                                defaultMessage="Build"
                                description="Button that switches the 3D view between using the parts and building"
                                id="gui.simulation.build"
                            />
                        </button>
                    ) : null}
                    {has3d ? (
                        <button
                            aria-pressed={isIn3d}
                            className={styles.button}
                            data-testid="simulation-3d"
                            type="button"
                            onClick={handleIn3d}
                        >
                            <FormattedMessage
                                defaultMessage="3D"
                                description="Button that switches the Simulation tab between 3D and flat controls"
                                id="gui.simulation.in3d"
                            />
                        </button>
                    ) : null}
                </span>
            </div>
            {isShownIn3d ? (
                <div className={styles.stage}>
                    <WorldView
                        assembly={world.assembly}
                        canRedo={world.canRedo}
                        canUndo={world.canUndo}
                        drawn={view.drawn}
                        facing={facing}
                        isBuilding={isBuilding}
                        moduleOf={world.moduleOf}
                        nameOf={world.nameOf}
                        now={now}
                        rate={isRunning && !view.paused ? speed : 0}
                        states={view.states}
                        world={moved}
                        onChange={onAssembly}
                        onOpen={handleOpenCard}
                        onRedo={onRedo}
                        onSet={onSet}
                        onUnavailable={handleUnavailable}
                        onUndo={onUndo}
                    />
                    <div className={styles.results}>
                        {moved && moved.race ? <Race race={moved.race} /> : null}
                        {goals.length ? <Goals
                            goals={goals}
                            nameOf={world.nameOf}
                        /> : null}
                    </div>
                    <div className={styles.cards}>
                        {things.filter(({id}) => open.includes(id)).map(device => (
                            <DeviceCard
                                board={keyboard}
                                camera={cameras}
                                device={device}
                                key={device.id}
                                module={device.module}
                                now={now}
                                sound={sound}
                                states={view.states}
                                turnings={moved ? moved.turnings : nothing}
                                onClose={handleToggleCard}
                                onFeed={onFeed}
                                onSet={onSet}
                            />
                        ))}
                    </div>
                    <div
                        aria-label={intl.formatMessage(messages.open)}
                        className={styles.openCards}
                        role="group"
                    >
                        {things.map(device => (
                            <OpenCard
                                board={keyboard}
                                device={device}
                                isOpen={open.includes(device.id)}
                                key={device.id}
                                onToggle={handleName}
                            />
                        ))}
                    </div>
                </div>
            ) : (
                <div className={styles.devices}>
                    {things.map(device => (
                        <DeviceCard
                            board={keyboard}
                            camera={cameras}
                            device={device}
                            key={device.id}
                            module={device.module}
                            now={now}
                            sound={sound}
                            states={view.states}
                            turnings={moved ? moved.turnings : nothing}
                            onFeed={onFeed}
                            onSet={onSet}
                        />
                    ))}
                </div>
            )}
            <div className={styles.output}>
                {isIn3d && !has3d ? (
                    <p className={styles.note}>
                        <FormattedMessage
                            defaultMessage="This browser cannot draw in 3D, so each part is shown flat."
                            description="Note on the Simulation tab in a browser without WebGL"
                            id="gui.simulation.no3d"
                        />
                    </p>
                ) : null}
                <Notes
                    board={circuit.board}
                    doubts={doubts}
                    floating={view.floating}
                    isOlderVersion={isOlderVersion}
                    isRealtimeMode={isRealtimeMode}
                    missing={missing}
                    outdated={outdated}
                    notSimulated={circuit.notSimulated}
                    problems={problems}
                />
                <CircuitNotes
                    camera={camera}
                    circuit={circuit}
                    microphone={microphone}
                    speed={speed}
                    view={view}
                />
                <WebNotes blocked={view.blocked} />
                <Console
                    error={view.error}
                    text={view.text}
                />
                <p className={styles.limits}>{intl.formatMessage(messages.limits)}</p>
            </div>
        </div>
    );
};

SimulationTab.propTypes = {
    /** null while no board is chosen */
    boardName: PropTypes.string,
    /** The computer's own camera (`useCamera`) */
    camera: PropTypes.string.isRequired,
    doubts: DOUBTS.isRequired,
    /** The simulated hardware (`buildCircuit`), or null for a board the simulator does not know */
    circuit: PropTypes.shape({
        board: PropTypes.string,
        devices: PropTypes.arrayOf(PropTypes.object),
        hosts: PropTypes.arrayOf(PropTypes.object),
        notSimulated: PropTypes.arrayOf(PropTypes.string)
    }),
    /** What the simulated cameras see (lib/simulation/camera-eyes.js) */
    eyes: PropTypes.shape({paint: PropTypes.func, watch: PropTypes.func}).isRequired,
    isIn3d: PropTypes.bool.isRequired,
    isOlderVersion: PropTypes.bool,
    isRealtimeMode: PropTypes.bool,
    /** The keys a person chose for parts: `chosen` in lib/simulation/keys.js */
    keys: PropTypes.objectOf(PropTypes.string).isRequired,
    /** The computer's own microphone (`useMicrophone`) */
    microphone: PropTypes.string.isRequired,
    missing: PropTypes.arrayOf(PropTypes.string).isRequired,
    outdated: PropTypes.arrayOf(PropTypes.string).isRequired,
    now: PropTypes.func.isRequired,
    /** Something was moved or built: the new assembly */
    onAssembly: PropTypes.func.isRequired,
    /** Everything goes back where it was built */
    onBack: PropTypes.func.isRequired,
    onChooseBoard: PropTypes.func.isRequired,
    /** Gives a device something for a moment */
    onFeed: PropTypes.func.isRequired,
    onIn3d: PropTypes.func.isRequired,
    onKeys: PropTypes.func.isRequired,
    onPause: PropTypes.func.isRequired,
    onRedo: PropTypes.func.isRequired,
    onRun: PropTypes.func.isRequired,
    onSet: PropTypes.func.isRequired,
    onSpeed: PropTypes.func.isRequired,
    onStop: PropTypes.func.isRequired,
    onUndo: PropTypes.func.isRequired,
    /** Why Run did not start the program */
    problems: PropTypes.arrayOf(PropTypes.string).isRequired,
    /** What is heard, and whether anything is (`useSound`) */
    sound: SOUND.isRequired,
    speed: PropTypes.number.isRequired,
    /** The names of the boards that can be simulated */
    supported: PropTypes.arrayOf(PropTypes.string).isRequired,
    view: PropTypes.shape({
        /** Web servers the program got nothing from */
        blocked: WebNotes.propTypes.blocked,
        drawn: PropTypes.objectOf(PropTypes.array),
        error: PropTypes.string,
        floating: PropTypes.arrayOf(PropTypes.number),
        paused: PropTypes.bool,
        states: PropTypes.objectOf(PropTypes.object),
        status: PropTypes.string,
        text: PropTypes.string,
        /** Where everything got to, when something can move */
        world: PropTypes.shape({
            goals: PropTypes.objectOf(PropTypes.objectOf(PropTypes.number)),
            race: Race.propTypes.race,
            rate: PropTypes.number,
            turnings: PropTypes.objectOf(PropTypes.object)
        })
    }).isRequired,
    /** Where everything sits, for the 3D view; not looked at without a circuit */
    world: PropTypes.shape({
        assembly: PropTypes.objectOf(PropTypes.any),
        canRedo: PropTypes.bool,
        canUndo: PropTypes.bool,
        moduleOf: PropTypes.func,
        nameOf: PropTypes.func
    }).isRequired
};

export default SimulationTab;
