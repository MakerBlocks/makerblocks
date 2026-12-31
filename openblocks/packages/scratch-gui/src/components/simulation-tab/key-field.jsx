/**
 * OpenBlock / MakerBlocks: the key of the computer's keyboard that presses a simulated button
 * (docs/design-simulation.md): what it is, and how it gets another one. A key that has something else to press is
 * moved or shared only when the person says so.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';

import {translateText} from '../../lib/makerblocks-l10n';
import {keyName, usableKey} from '../../lib/simulation/keys';
import styles from './simulation-tab.css';

const messages = defineMessages({
    change: {
        id: 'gui.simulation.keys.change',
        defaultMessage: 'Key for {name}: {key}. Click to change it. It works while the program runs.',
        description: 'Tooltip and screen reader text of the button that shows which computer key presses a part'
    },
    choose: {
        id: 'gui.simulation.keys.choose',
        defaultMessage: 'Choose a key for {name}. It works while the program runs.',
        description: 'Tooltip and screen reader text of the button for a part that no computer key presses yet'
    },
    part: {
        id: 'gui.simulation.keys.part',
        defaultMessage: '{part}: {what}',
        description: 'One button, direction or gesture of a part that has several, such as "Keypad: 5"'
    },
    left: {
        id: 'gui.simulation.keys.left',
        defaultMessage: 'left',
        description: 'A joystick is pushed to the left by a key'
    },
    right: {
        id: 'gui.simulation.keys.right',
        defaultMessage: 'right',
        description: 'A joystick is pushed to the right by a key'
    },
    up: {
        id: 'gui.simulation.keys.up',
        defaultMessage: 'up',
        description: 'A joystick is pushed up, away from the person, by a key'
    },
    down: {
        id: 'gui.simulation.keys.down',
        defaultMessage: 'down',
        description: 'A joystick is pushed down, to the person, by a key'
    },
    press: {
        id: 'gui.simulation.keys.press',
        defaultMessage: 'press',
        description: 'The button of a joystick is pressed by a key'
    }
});

/**
 * @param {object} intl - react-intl's
 * @param {object} target - of `targetsOf`
 * @returns {string} which button, way or gesture of its part it is; '' for the only one
 */
const whatName = (intl, {does, what}) => {
    if (what === null) return '';
    if (does === 'gesture') return translateText(what.replace('-', ' '), intl.locale);
    return messages[what] ? intl.formatMessage(messages[what]) : what;
};

const fullName = (intl, names, target) => {
    const what = whatName(intl, target);
    const part = names[target.device];
    return what ? intl.formatMessage(messages.part, {part, what}) : part;
};

/** What the fields of all parts share. */
const KEYS = PropTypes.shape({
    /** Gets a target id, the place of its key or null, and whether others keep that key */
    give: PropTypes.func,
    /** Target id -> the place of its key, or null */
    keys: PropTypes.objectOf(PropTypes.string),
    /** The names of the parts: device id -> name */
    names: PropTypes.objectOf(PropTypes.string),
    targets: PropTypes.arrayOf(PropTypes.object)
});

/** A click on what stands beside the field does not take the keyboard from it. */
const stay = event => event.preventDefault();

const KeyField = ({board, target}) => {
    const {give, keys, names, targets} = board;
    const intl = useIntl();
    const nameOf = useCallback(other => fullName(intl, names, other), [intl, names]);
    const field = useRef(null);
    /** null, or what the person is being asked: `{}` for a key, `{refused}`, or `{code}` that others have. */
    const [asked, setAsked] = useState(null);
    const code = keys[target.id];
    const isAsking = asked !== null;
    useEffect(() => {
        // Safari gives a button the keyboard only when it is told to
        if (isAsking) field.current.focus();
    }, [isAsking]);
    const handleClick = useCallback(() => setAsked(before => (before ? null : {})), []);
    const handleBlur = useCallback(event => {
        if (!event.currentTarget.contains(event.relatedTarget)) setAsked(null);
    }, []);
    const handleKeyDown = useCallback(event => {
        if (!isAsking || event.key === 'Tab') return;
        // neither the page nor the running program gets it
        event.stopPropagation();
        if (event.target !== field.current && event.key !== 'Escape') return;
        event.preventDefault();
        if (event.key === 'Escape') {
            setAsked(null);
            field.current.focus();
            return;
        }
        if (event.repeat || ['Shift', 'Control', 'Alt', 'AltGraph', 'Meta'].includes(event.key)) return;
        const next = usableKey(event.nativeEvent);
        if (!next) {
            setAsked({refused: true});
        } else if (targets.some(({id}) => id !== target.id && keys[id] === next)) {
            setAsked({code: next});
        } else {
            give(target.id, next);
            setAsked(null);
        }
    }, [give, isAsking, keys, target.id, targets]);
    const handleKeyUp = useCallback(event => {
        // the space bar would click the button
        if (isAsking && event.target === field.current) event.preventDefault();
    }, [isAsking]);
    const finish = useCallback((next, isShared) => {
        give(target.id, next, isShared);
        setAsked(null);
        field.current.focus();
    }, [give, target.id]);
    const handleMove = useCallback(() => finish(asked.code, false), [asked, finish]);
    const handleShare = useCallback(() => finish(asked.code, true), [asked, finish]);
    const handleNone = useCallback(() => finish(null), [finish]);
    const handleCancel = useCallback(() => {
        setAsked(null);
        field.current.focus();
    }, []);
    const name = nameOf(target);
    const label = code ? intl.formatMessage(messages.change, {name, key: keyName(code)}) :
        intl.formatMessage(messages.choose, {name});
    return (
        <span
            className={styles.keyField}
            onBlur={handleBlur}
            onKeyDown={handleKeyDown}
            onKeyUp={handleKeyUp}
        >
            <button
                aria-label={isAsking ? null : label}
                className={styles.keyButton}
                data-asking={isAsking}
                data-testid={`simulation-key-${target.id}`}
                ref={field}
                title={isAsking ? null : label}
                type="button"
                onClick={handleClick}
            >
                {isAsking ? (
                    <FormattedMessage
                        defaultMessage="Press a key…"
                        description="On a button that waits for the computer key that shall press a simulated part"
                        id="gui.simulation.keys.ask"
                    />
                ) : (
                    <>
                        <FormattedMessage
                            defaultMessage="Key"
                            description="Before the computer key that presses a simulated part, such as 'Key 1'"
                            id="gui.simulation.keys.key"
                        />
                        <kbd>{code ? keyName(code) : '–'}</kbd>
                    </>
                )}
            </button>
            {isAsking && !asked.code && code ? (
                <button
                    className={styles.keyChoice}
                    type="button"
                    onClick={handleNone}
                    onMouseDown={stay}
                >
                    <FormattedMessage
                        defaultMessage="No key"
                        description="Button: no computer key shall press this simulated part"
                        id="gui.simulation.keys.none"
                    />
                </button>
            ) : null}
            {asked && asked.refused ? (
                <span
                    className={styles.keyNote}
                    role="alert"
                >
                    <FormattedMessage
                        defaultMessage="The page or the 3D view needs that key. Take a letter, a digit or a punctuation mark." // eslint-disable-line @stylistic/max-len
                        description="Shown when a person chose a computer key, such as an arrow or Enter, that cannot press a simulated part" // eslint-disable-line @stylistic/max-len
                        id="gui.simulation.keys.refused"
                    />
                </span>
            ) : null}
            {asked && asked.code ? (
                <span
                    className={styles.keyNote}
                    role="alert"
                >
                    <FormattedMessage
                        defaultMessage="{key} already presses {names}."
                        description="Shown when a person chose a computer key that presses another part already"
                        id="gui.simulation.keys.taken"
                        values={{
                            key: keyName(asked.code),
                            names: intl.formatList(targets
                                .filter(({id}) => id !== target.id && keys[id] === asked.code).map(nameOf))
                        }}
                    />
                    <span className={styles.keyChoices}>
                        <button
                            className={styles.keyChoice}
                            type="button"
                            onClick={handleMove}
                            onMouseDown={stay}
                        >
                            <FormattedMessage
                                defaultMessage="Move it here"
                                description="Button: the computer key presses this part instead of the other one"
                                id="gui.simulation.keys.move"
                            />
                        </button>
                        <button
                            className={styles.keyChoice}
                            type="button"
                            onClick={handleShare}
                            onMouseDown={stay}
                        >
                            <FormattedMessage
                                defaultMessage="Use it for both"
                                description="Button: the computer key presses this part and the other one at once"
                                id="gui.simulation.keys.share"
                            />
                        </button>
                        <button
                            className={styles.keyChoice}
                            type="button"
                            onClick={handleCancel}
                            onMouseDown={stay}
                        >
                            <FormattedMessage
                                defaultMessage="Cancel"
                                description="Button: the simulated part keeps the computer key it had"
                                id="gui.simulation.keys.cancel"
                            />
                        </button>
                    </span>
                </span>
            ) : null}
        </span>
    );
};
KeyField.propTypes = {
    board: KEYS.isRequired,
    target: PropTypes.shape({
        device: PropTypes.string,
        does: PropTypes.string,
        id: PropTypes.string,
        what: PropTypes.string
    }).isRequired
};

/** So many keys are seen without unfolding them. */
const FEW = 3;

/** The keys of a card: its one, or a list. */
const KeyFields = ({board, device}) => {
    const intl = useIntl();
    const own = board.targets.filter(target => target.card === device && target.does !== 'gesture');
    if (!own.length) return null;
    if (own.length === 1) {
        return (<KeyField
            board={board}
            target={own[0]}
        />);
    }
    return (
        <details
            className={styles.keyList}
            open={own.length <= FEW}
        >
            <summary>
                <FormattedMessage
                    defaultMessage="Keys"
                    description="Heading that unfolds the computer keys for the buttons of a simulated keypad or joystick" // eslint-disable-line @stylistic/max-len
                    id="gui.simulation.keys.title"
                />
            </summary>
            <ul>
                {own.map(target => (
                    <li key={target.id}>
                        <span>
                            {target.device === device ? whatName(intl, target) : fullName(intl, board.names, target)}
                        </span>
                        <KeyField
                            board={board}
                            target={target}
                        />
                    </li>
                ))}
            </ul>
        </details>
    );
};
KeyFields.propTypes = {board: KEYS.isRequired, device: PropTypes.string.isRequired};

export {KEYS, KeyField, KeyFields as default, whatName};
