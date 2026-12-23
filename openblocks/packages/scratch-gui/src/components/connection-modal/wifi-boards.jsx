/**
 * OpenBlock / MakerBlocks: which board on the network, in the connect dialog's transport step: a list of the boards
 * this browser knows (lib/wifi-boards.js) with whether they answer now, and as its last entry one whose name the person
 * gives. A page cannot look for boards itself. The access code is asked for once the board wanted it.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useState} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';

import {useWifiBoards} from '../../lib/wifi-boards';
import BoardCode from './board-code.jsx';
import styles from './connection-modal.css';

const messages = defineMessages({
    board: {
        id: 'gui.connection.wifi.board',
        defaultMessage: 'Board',
        description: 'Label of the list of boards on the network in the connection dialog'
    },
    own: {
        id: 'gui.connection.wifi.ownName',
        defaultMessage: 'Provide my own name…',
        description: 'Last entry of the list of boards on the network: the person types the name of the board'
    },
    address: {
        id: 'gui.connection.wifi.address',
        defaultMessage: 'Name or address',
        description: 'Field of the connection dialog for a board on the network that is not in the list'
    },
    forget: {
        id: 'gui.connection.wifi.forget',
        defaultMessage: 'Forget {board}',
        description: 'Button that removes a board from the list of boards on the network'
    },
    online: {
        id: 'gui.connection.wifi.online',
        defaultMessage: 'Online',
        description: 'Behind the name of a board on the network that answers now'
    },
    off: {
        id: 'gui.connection.wifi.off',
        defaultMessage: 'Wi-Fi off',
        description: 'Behind the name of a board that did not take programs over Wi-Fi when last connected'
    },
    offline: {
        id: 'gui.connection.wifi.offline',
        defaultMessage: 'No answer',
        description: 'Behind the name of a board on the network that does not answer now'
    }
});

const PROBLEMS = {
    unreachable: (
        <FormattedMessage
            defaultMessage="The board did not answer. Is it on, and is this computer on the same Wi-Fi network? The browser may also ask for permission to reach devices on your network: allow it." // eslint-disable-line @stylistic/max-len
            description="Connection dialog: no board answered at the address on the network"
            id="gui.connection.wifi.unreachable"
        />
    ),
    insecure: (
        <FormattedMessage
            defaultMessage="Connecting over Wi-Fi works only when the editor's address starts with https."
            description="Connection dialog: the editor was opened from a page without https"
            id="gui.connection.wifi.insecure"
        />
    )
};

const IP_ADDRESS = /^[\d.]+$|:/;

/** The list's entry for a board whose name is typed in; no board has this name. */
const OWN = '';

/**
 * @param {string} text - a name, `name.local` or an address
 * @returns {{name: ?string, address: ?string}} where the board is
 */
const whereIs = text => {
    const place = text.trim().replace(/^https?:\/\//, '')
        .replace(/[/].*$/, '');
    return IP_ADDRESS.test(place) ? {name: null, address: place} :
        {name: place.replace(/\.local$/i, '') || null, address: null};
};

const keyOf = entry => entry.name || entry.address;

/**
 * @param {object} entry - a known board
 * @returns {?string} which of the messages says how it is; null while it is asked
 */
const stateOf = entry => {
    if (entry.online) return 'online';
    if (entry.wifi === false) return 'off';
    return entry.online === null ? null : 'offline';
};

const WifiBoards = ({boardId, last, look, problem, onSelect, onSubmit}) => {
    const intl = useIntl();
    const {boards, forget} = useWifiBoards(boardId, look);
    // An entry's key, OWN, or null while the person chose none. After a failure the dialog comes back with what was
    // tried
    const [picked, setPicked] = useState(last ? (last.typed ? OWN : keyOf(last)) : null);
    const [place, setPlace] = useState(last && last.typed ? keyOf(last) : '');
    const [code, setCode] = useState('');
    const likely = boards.find(entry => entry.online) || boards.find(entry => entry.wifi !== false) || boards[0];
    const current = picked === OWN ? null : (boards.find(entry => keyOf(entry) === picked) || likely || null);
    const chosen = current ? keyOf(current) : OWN;
    const typed = whereIs(place);
    // the board that asked for its code is still the one chosen
    const asked = problem === 'code' && last && (current ? !last.typed && chosen === keyOf(last) :
        Boolean(last.typed) && keyOf(typed) === keyOf(last));
    const typedCode = asked ? code.trim() : '';
    useEffect(() => {
        if (asked && !typedCode) {
            onSelect(null);
        } else if (current) {
            onSelect({
                name: current.name || null,
                address: current.address || null,
                code: typedCode || current.code || ''
            });
        } else if (keyOf(typed)) {
            onSelect(Object.assign(typed, {code: typedCode, typed: true}));
        } else onSelect(null);
        // `current` is a new object whenever a board answers: what counts of it is named
    }, [chosen, current && current.address, current && current.code, place, asked, typedCode, onSelect]);
    const handlePick = useCallback(event => {
        setPicked(event.target.value);
        setCode('');
    }, []);
    const handlePlace = useCallback(event => {
        setPicked(OWN);
        setPlace(event.target.value);
        setCode('');
    }, []);
    const handlePlaceKey = useCallback(event => {
        if (event.key === 'Enter' && keyOf(typed) && !asked) onSubmit();
    }, [place, asked, onSubmit]);
    const handleCode = useCallback(event => setCode(event.target.value), []);
    const handleForget = useCallback(() => {
        setPicked(null);
        forget(current);
    }, [current]);
    return (
        <div
            className={styles.wifiBoards}
            data-testid="wifi-boards"
        >
            {PROBLEMS[problem] ? (
                <div
                    className={styles.wifiProblem}
                    data-testid="wifi-problem"
                    role="alert"
                >
                    {PROBLEMS[problem]}
                </div>
            ) : null}
            <div className={styles.wifiTyped}>
                <label>
                    <span>{intl.formatMessage(messages.board)}</span>
                    <select
                        data-testid="wifi-board"
                        value={chosen}
                        onChange={handlePick}
                    >
                        {boards.map(entry => (
                            <option
                                key={keyOf(entry)}
                                value={keyOf(entry)}
                            >
                                {[keyOf(entry), stateOf(entry) && intl.formatMessage(messages[stateOf(entry)])]
                                    .filter(Boolean).join(' · ')}
                            </option>
                        ))}
                        <option value={OWN}>{intl.formatMessage(messages.own)}</option>
                    </select>
                </label>
                {current ? (
                    <button
                        aria-label={intl.formatMessage(messages.forget, {board: chosen})}
                        className={styles.wifiForget}
                        data-testid="wifi-forget"
                        title={intl.formatMessage(messages.forget, {board: chosen})}
                        onClick={handleForget}
                    >
                        {'×'}
                    </button>
                ) : null}
            </div>
            {current && stateOf(current) === 'off' ? (
                <div
                    className={styles.wifiProblem}
                    data-testid="wifi-off"
                >
                    <FormattedMessage
                        defaultMessage="Programming over Wi-Fi was off when {board} was last connected. Connect it by USB, turn that on in the Board settings and test it there." // eslint-disable-line @stylistic/max-len
                        description="Connection dialog: the chosen board does not take programs over Wi-Fi yet"
                        id="gui.connection.wifi.offHint"
                        values={{board: chosen}}
                    />
                </div>
            ) : null}
            {current ? null : (
                <React.Fragment>
                    <div className={styles.wifiTyped}>
                        <label>
                            <span>{intl.formatMessage(messages.address)}</span>
                            <input
                                data-testid="wifi-address"
                                placeholder="makerblocks-1a2b"
                                spellCheck="false"
                                value={place}
                                onChange={handlePlace}
                                onKeyDown={handlePlaceKey}
                            />
                        </label>
                    </div>
                    <div className={styles.wifiHint}>
                        <FormattedMessage
                            defaultMessage="A browser cannot search the network. Boards appear here once this browser installed their firmware or connected them by USB." // eslint-disable-line @stylistic/max-len
                            description="Connection dialog: where the list of boards on the network comes from"
                            id="gui.connection.wifi.hint"
                        />
                    </div>
                </React.Fragment>
            )}
            {asked ? (
                <BoardCode
                    kind="wifi"
                    problem={{name: keyOf(last), reason: last.code ? 'wrong' : 'missing'}}
                    value={code}
                    onChange={handleCode}
                    onSubmit={onSubmit}
                />
            ) : null}
        </div>
    );
};

WifiBoards.propTypes = {
    boardId: PropTypes.string,
    /** What was tried last. */
    last: PropTypes.shape({
        address: PropTypes.string,
        code: PropTypes.string,
        name: PropTypes.string,
        typed: PropTypes.bool
    }),
    look: PropTypes.func,
    /** The board to connect, or null while there is none. */
    onSelect: PropTypes.func.isRequired,
    /** Enter in a field. */
    onSubmit: PropTypes.func.isRequired,
    problem: PropTypes.string
};

export {WifiBoards as default, whereIs};
