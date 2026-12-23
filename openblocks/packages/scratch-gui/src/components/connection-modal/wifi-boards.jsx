/**
 * OpenBlock / MakerBlocks: which board on the network, in the connect dialog's transport step: the boards this browser
 * knows (lib/wifi-boards.js) with whether they answer now, or one typed in. A page cannot look for boards itself.
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useState} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';

import {useWifiBoards} from '../../lib/wifi-boards';
import styles from './connection-modal.css';

const messages = defineMessages({
    address: {
        id: 'gui.connection.wifi.address',
        defaultMessage: 'Name or address',
        description: 'Field of the connection dialog for a board on the network that is not in the list'
    },
    code: {
        id: 'gui.connection.wifi.code',
        defaultMessage: 'Code (if the board has one)',
        description: 'Field of the connection dialog for the code that lets the editor program a board over Wi-Fi'
    },
    forget: {
        id: 'gui.connection.wifi.forget',
        defaultMessage: 'Forget {board}',
        description: 'Button that removes a board from the list of boards on the network'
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
    code: (
        <FormattedMessage
            defaultMessage="The board asks for its code, or refused this one. Connect it once with the USB cable: the editor then learns the code, and the board information (i) shows it. In update mode it is also on the board's screen." // eslint-disable-line @stylistic/max-len
            description="Connection dialog: the board on the network did not accept the code"
            id="gui.connection.wifi.wrongCode"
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

const WifiBoards = ({boardId, last, look, problem, onSelect}) => {
    const intl = useIntl();
    const {boards, forget} = useWifiBoards(boardId, look);
    // An entry's name or address; null: the typed one. After a failure the dialog comes back with what was tried
    const [chosen, setChosen] = useState(last && !last.typed ? last.name || last.address : null);
    const [place, setPlace] = useState(last && last.typed ? last.name || last.address : '');
    const [code, setCode] = useState('');
    const keyOf = entry => entry.name || entry.address;
    const current = boards.find(entry => keyOf(entry) === chosen);
    useEffect(() => {
        if (chosen || place) return;
        const likely = boards.find(entry => entry.online) || boards.find(entry => entry.wifi !== false);
        if (likely) setChosen(keyOf(likely));
    }, [boards, chosen, place]);
    useEffect(() => {
        if (current) {
            onSelect({name: current.name || null, address: current.address || null, code: code || current.code || ''});
        } else if (place.trim()) {
            onSelect(Object.assign(whereIs(place), {code: code.trim(), typed: true}));
        } else onSelect(null);
        // `current` is a new object whenever a board answers: what counts of it is named
    }, [current && keyOf(current), current && current.address, place, code, onSelect]);
    const handlePlace = useCallback(event => {
        setChosen(null);
        setPlace(event.target.value);
    }, []);
    const handleCode = useCallback(event => setCode(event.target.value.replace(/\s/g, '')), []);
    return (
        <div
            className={styles.wifiBoards}
            data-testid="wifi-boards"
        >
            {problem && PROBLEMS[problem] ? (
                <div
                    className={styles.wifiProblem}
                    data-testid="wifi-problem"
                    role="alert"
                >
                    {PROBLEMS[problem]}
                </div>
            ) : null}
            {boards.map(entry => (
                <div
                    className={styles.wifiBoard}
                    key={keyOf(entry)}
                >
                    <label className={styles.wifiBoardName}>
                        <input
                            checked={chosen === keyOf(entry)}
                            data-testid={`wifi-board-${keyOf(entry)}`}
                            name="wifi-board"
                            type="radio"
                            // eslint-disable-next-line react/jsx-no-bind
                            onChange={() => {
                                setChosen(keyOf(entry));
                                setPlace('');
                                setCode('');
                            }}
                        />
                        {keyOf(entry)}
                    </label>
                    <span className={classNames(styles.transportChip, {[styles.wifiOnline]: entry.online})}>
                        {entry.online === null ? '…' : entry.online ? (
                            <FormattedMessage
                                defaultMessage="Online"
                                description="Chip of a board on the network that answers now"
                                id="gui.connection.wifi.online"
                            />
                        ) : entry.wifi === false ? (
                            <FormattedMessage
                                defaultMessage="Wi-Fi off"
                                description="Chip of a board that did not take programs over Wi-Fi when last connected"
                                id="gui.connection.wifi.off"
                            />
                        ) : (
                            <FormattedMessage
                                defaultMessage="No answer"
                                description="Chip of a board on the network that does not answer now"
                                id="gui.connection.wifi.offline"
                            />
                        )}
                    </span>
                    <button
                        aria-label={intl.formatMessage(messages.forget, {board: keyOf(entry)})}
                        className={styles.wifiForget}
                        title={intl.formatMessage(messages.forget, {board: keyOf(entry)})}
                        // eslint-disable-next-line react/jsx-no-bind
                        onClick={() => forget(entry)}
                    >
                        {'×'}
                    </button>
                </div>
            ))}
            {current && current.wifi === false && !current.online ? (
                <div
                    className={styles.wifiProblem}
                    data-testid="wifi-off"
                >
                    <FormattedMessage
                        defaultMessage="Programming over Wi-Fi was off when {board} was last connected. Connect it by USB, turn that on in the Board settings and upload once." // eslint-disable-line @stylistic/max-len
                        description="Connection dialog: the chosen board does not take programs over Wi-Fi yet"
                        id="gui.connection.wifi.offHint"
                        values={{board: keyOf(current)}}
                    />
                </div>
            ) : null}
            <div className={styles.wifiTyped}>
                <label>
                    <span>{intl.formatMessage(messages.address)}</span>
                    <input
                        data-testid="wifi-address"
                        placeholder="makerblocks-1a2b"
                        spellCheck="false"
                        value={place}
                        onChange={handlePlace}
                    />
                </label>
                <label>
                    <span>{intl.formatMessage(messages.code)}</span>
                    <input
                        data-testid="wifi-code"
                        autoCapitalize="characters"
                        autoComplete="off"
                        placeholder="K7MR4X"
                        spellCheck="false"
                        value={code}
                        onChange={handleCode}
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
            <div className={styles.wifiHint}>
                <FormattedMessage
                    defaultMessage="No Wi-Fi set up on the board yet? Let it start, then hold BOOT for 3 seconds: it makes its own Wi-Fi, MakerBlocks-XXXX. Its password and the code are on the board's screen and, for a board without one, in the Board settings while it is connected by USB. Join that Wi-Fi with this computer, then type the address 192.168.4.1 and the code." // eslint-disable-line @stylistic/max-len
                    description="Connection dialog: reaching a board that knows no network, in its update mode"
                    id="gui.connection.wifi.hintOwnNetwork"
                />
            </div>
        </div>
    );
};

WifiBoards.propTypes = {
    boardId: PropTypes.string,
    last: PropTypes.shape({address: PropTypes.string, name: PropTypes.string, typed: PropTypes.bool}),
    look: PropTypes.func,
    onSelect: PropTypes.func.isRequired,
    problem: PropTypes.string
};

export {WifiBoards as default, whereIs};
