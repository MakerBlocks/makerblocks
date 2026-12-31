/**
 * OpenBlock / MakerBlocks: the connection panel (docs/design-connect-flow.md decisions 40-46): one card to choose a
 * board without connecting, and one for each way to reach a board. A click on a card connects; Wi-Fi first asks which
 * board. A card that cannot be used says why, and one that failed says that, with what to do under the cards.
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useState} from 'react';
import {FormattedMessage, useIntl} from 'react-intl';

import {HOTSPOT_ADDRESS} from '../../lib/board-link';
import {copyEditorAddress, needsSecurePage} from '../../lib/makerblocks-browser';
import {translateText} from '../../lib/makerblocks-l10n';
import {ActionButton, BoardStep, CancelButton, FoldOut} from './board-steps.jsx';
import UpdateButton from '../board-link/update-button.jsx';
import BoardCode from './board-code.jsx';
import WifiBoards from './wifi-boards.jsx';
import styles from './connection-modal.css';

/** What the cards show: a board without a connection, and the ways to reach one (lib/connect-transport.js). */
const GLYPHS = {
    offline: 'M8 6h8a2 2 0 0 1 2 2v8a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2z' +
        'M9.5 6V2.5M14.5 6V2.5M9.5 21.5V18M14.5 21.5V18M6 9.5H2.5M6 14.5H2.5M21.5 9.5H18M21.5 14.5H18',
    cable: 'M9 2v4M15 2v4M7 6h10v5a5 5 0 0 1-10 0zM12 16v6',
    bluetooth: 'M7 7l10 10-5 5V2l5 5L7 17',
    wifi: 'M2 8.5a15 15 0 0 1 20 0M5.5 12.5a10 10 0 0 1 13 0M9 16.2a5 5 0 0 1 6 0M12 20h.01'
};

const CardGlyph = ({kind}) => (
    <svg
        aria-hidden="true"
        fill="none"
        height="28"
        stroke="#6B45BF"
        strokeLinecap="round"
        strokeLinejoin="round"
        strokeWidth="2.2"
        viewBox="0 0 24 24"
        width="28"
    >
        <path d={GLYPHS[kind]} />
    </svg>
);
CardGlyph.propTypes = {kind: PropTypes.oneOf(Object.keys(GLYPHS)).isRequired};

/** Each card's name and what to expect of it; `connect`: the button under the panel, where a card needs more first. */
const WORDS = {
    cable: {
        name: (
            <FormattedMessage
                defaultMessage="USB cable"
                description="Tile of the connection dialog: the board is connected with a USB cable"
                id="gui.connection.transport.cable"
            />
        ),
        text: (
            <FormattedMessage
                defaultMessage="Fastest. Also installs and updates the board software."
                description="Text of the USB cable tile of the connection dialog"
                id="gui.connection.transport.cableText"
            />
        )
    },
    bluetooth: {
        name: (
            <FormattedMessage
                defaultMessage="Bluetooth"
                description="Tile of the connection dialog: the board is reached over Bluetooth"
                id="gui.connection.transport.bluetooth"
            />
        ),
        text: (
            <FormattedMessage
                defaultMessage="No cable. Sending a program takes a few seconds."
                description="Text of the Bluetooth tile of the connection dialog"
                id="gui.connection.transport.bluetoothText"
            />
        ),
        connect: (
            <FormattedMessage
                defaultMessage="Connect with Bluetooth"
                description="Button of the connection dialog that connects to the board over Bluetooth"
                id="gui.connection.transport.connectBluetooth"
            />
        )
    },
    wifi: {
        name: (
            <FormattedMessage
                defaultMessage="Wi-Fi"
                description="Tile of the connection dialog: the board is reached over the Wi-Fi network"
                id="gui.connection.transport.wifi"
            />
        ),
        text: (
            <FormattedMessage
                defaultMessage="No cable, anywhere on your network."
                description="Text of the Wi-Fi tile of the connection dialog"
                id="gui.connection.transport.wifiText"
            />
        ),
        connect: (
            <FormattedMessage
                defaultMessage="Connect with Wi-Fi"
                description="Button of the connection dialog that connects to the board over the network"
                id="gui.connection.transport.connectWifi"
            />
        )
    }
};

/** What the Bluetooth card reaches, for a person with a Bluetooth bridge; without one it is the board itself. */
const BLUETOOTH_REACH = {
    bridge: (
        <FormattedMessage
            defaultMessage="Through a bridge"
            description="Chip of the Bluetooth tile: the board is reached through a Bluetooth bridge"
            id="gui.connection.transport.reachBridge"
        />
    ),
    both: (
        <FormattedMessage
            defaultMessage="The board or a bridge"
            description="Chip of the Bluetooth tile: the board has Bluetooth itself, or a bridge is used"
            id="gui.connection.transport.reachBoth"
        />
    )
};

/** Why a card cannot be used (`waysToConnect`). */
const MISSING = {
    cable: {
        browser: (
            <FormattedMessage
                defaultMessage="This browser cannot use USB."
                description="Card of the connection panel that cannot be used: USB cable, in this browser"
                id="gui.connection.panel.noUsb"
            />
        )
    },
    bluetooth: {
        browser: (
            <FormattedMessage
                defaultMessage="This browser cannot use Bluetooth."
                description="Card of the connection panel that cannot be used: Bluetooth, in this browser"
                id="gui.connection.panel.noBluetooth"
            />
        ),
        board: (
            <FormattedMessage
                defaultMessage="This board takes no programs over Bluetooth."
                description="Card of the connection panel that cannot be used: Bluetooth, with this board"
                id="gui.connection.panel.boardNoBluetooth"
            />
        ),
        bridge: (
            <FormattedMessage
                defaultMessage="This board needs a Bluetooth bridge. Turn it on under Settings > Board settings."
                description="Card of the connection panel that cannot be used: the board has no programming over its own Bluetooth" // eslint-disable-line @stylistic/max-len
                id="gui.connection.panel.needsBridge"
            />
        )
    },
    wifi: {
        browser: (
            <FormattedMessage
                defaultMessage="This browser cannot reach boards on Wi-Fi."
                description="Card of the connection panel that cannot be used: Wi-Fi, in this browser"
                id="gui.connection.panel.noWifi"
            />
        ),
        board: (
            <FormattedMessage
                defaultMessage="This board takes no programs over Wi-Fi."
                description="Card of the connection panel that cannot be used: Wi-Fi, with this board"
                id="gui.connection.panel.boardNoWifi"
            />
        )
    }
};

/** What to say about a failed attempt (lib/connect-flow.js CAUSES). */
const FAILED = {
    brokeOff: () => (
        <FormattedMessage
            defaultMessage="The Bluetooth connection broke off. The board is probably too far away: bring it into the same room, close to the computer, and try again." // eslint-disable-line @stylistic/max-len
            description="Connection dialog: a board was chosen, but its Bluetooth link did not stay up"
            id="gui.connection.bluetooth.brokeOff"
        />
    ),
    busy: () => (
        <FormattedMessage
            defaultMessage="Another program or browser tab is using the board. Close that one and try again."
            description="Connection panel: the serial port could not be opened, as something else has it"
            id="gui.connection.panel.busy"
        />
    ),
    silent: () => (
        <FormattedMessage
            defaultMessage="The board did not answer. Unplug it, plug it back in and try again. If that does not help, it may be a new board without the MakerBlocks firmware: install it." // eslint-disable-line @stylistic/max-len
            description="Connection panel: nothing on the USB port answered; the button beside it is Reflash board"
            id="gui.connection.panel.silent"
        />
    ),
    silentWireless: () => (
        <FormattedMessage
            defaultMessage="The board did not answer. Restart it and try again, or connect it with the USB cable."
            description="Connection panel: the board on Bluetooth or Wi-Fi did not answer"
            id="gui.connection.panel.silentWireless"
        />
    ),
    noFirmware: () => (
        <FormattedMessage
            defaultMessage="This board has no MakerBlocks firmware, so it cannot say which board it is. Install the firmware to use it here." // eslint-disable-line @stylistic/max-len
            description="Connection panel: another software answered; the button beside it is Reflash board"
            id="gui.connection.panel.noFirmware"
        />
    ),
    adapter: () => (
        <FormattedMessage
            defaultMessage="This is a Bluetooth adapter for another board, so it runs no programs. To program it again, install the MakerBlocks firmware." // eslint-disable-line @stylistic/max-len
            description="Connection panel: the board on USB is a Bluetooth adapter; the button beside it is Reflash board" // eslint-disable-line @stylistic/max-len
            id="gui.connection.panel.adapter"
        />
    ),
    bootloader: () => (
        <FormattedMessage
            defaultMessage="The board waits in its start-up (BOOT) mode. Unplug it, plug it back in without holding BOOT and try again. If that does not help, install the firmware." // eslint-disable-line @stylistic/max-len
            description="Connection panel: the chip is in its ROM's download mode; beside it is Reflash board"
            id="gui.connection.panel.bootloader"
        />
    ),
    other: message => (message ? (
        <FormattedMessage
            defaultMessage="Oops, the connection failed: {message}"
            description="The device serial port connection failed with a message from the browser"
            id="gui.connection.serialError.errorMessage"
            values={{message}}
        />
    ) : (
        <FormattedMessage
            defaultMessage="Oops, looks like something went wrong."
            description="The device connection process has encountered an error."
            id="gui.connection.error.errorMessage"
        />
    ))
};

/**
 * What went wrong, under the cards, and *Reflash board* where that may help.
 * @param {object} props - `failure` (`{kind, cause, message, canReflash}`), `onReflash`
 * @returns {React.ReactElement} the note
 */
const FailureNote = ({failure, onReflash}) => {
    const intl = useIntl();
    const wireless = failure.cause === 'silent' && failure.kind !== 'cable';
    const say = FAILED[wireless ? 'silentWireless' : failure.cause] || FAILED.other;
    return (
        <div
            className={styles.panelFailure}
            data-cause={failure.cause}
            data-testid="connect-failure"
            role="alert"
        >
            <span>{say(translateText(failure.message, intl.locale))}</span>
            {failure.canReflash ? (
                <ActionButton
                    testId="connect-reflash"
                    variant={failure.cause === 'noFirmware' ? 'primary' : 'secondary'}
                    onClick={onReflash}
                >
                    <FormattedMessage
                        defaultMessage="Reflash board"
                        description="Button of the connection panel that installs the MakerBlocks firmware on a board that could not be told" // eslint-disable-line @stylistic/max-len
                        id="gui.connection.panel.reflash"
                    />
                </ActionButton>
            ) : null}
        </div>
    );
};
FailureNote.propTypes = {
    failure: PropTypes.shape({
        canReflash: PropTypes.bool,
        cause: PropTypes.string,
        kind: PropTypes.string,
        message: PropTypes.string
    }).isRequired,
    onReflash: PropTypes.func.isRequired
};

/** What to do when a board is reached in no other way: it makes its own Wi-Fi network (its update mode). */
const RecoveryMode = ({button}) => (
    <FoldOut
        label={(
            <FormattedMessage
                defaultMessage="Emergency recovery mode"
                description="Fold-out of the connection dialog: reaching a board through its own Wi-Fi network"
                id="gui.connection.recovery.title"
            />
        )}
        testId="recovery-mode"
    >
        <div
            className={styles.boardStepDetail}
            data-testid="recovery-mode-text"
        >
            <FormattedMessage
                defaultMessage="If all else fails, the board can make its own Wi-Fi network (its update mode), and you connect straight to it. Your program does not run meanwhile." // eslint-disable-line @stylistic/max-len
                description="Emergency recovery mode: what it is"
                id="gui.connection.recovery.intro"
            />
            <ol className={styles.transportTips}>
                <li>
                    <FormattedMessage
                        defaultMessage="Let the board start, then hold {button} for 3 seconds, within the first 6 seconds. Or switch the board off and on three times quickly." // eslint-disable-line @stylistic/max-len
                        description="Emergency recovery mode, step 1"
                        id="gui.connection.recovery.start"
                        values={{button: <UpdateButton name={button} />}}
                    />
                </li>
                <li>
                    <FormattedMessage
                        defaultMessage="Wait about 20 seconds: the board first looks for the Wi-Fi network it knows. If it finds none, it makes its own, {network}." // eslint-disable-line @stylistic/max-len
                        description="Emergency recovery mode, step 2"
                        id="gui.connection.recovery.wait"
                        values={{network: <strong>{'MakerBlocks-XXXX'}</strong>}}
                    />
                </li>
                <li>
                    <FormattedMessage
                        defaultMessage="Join that network with this computer. Its password is {word} followed by the board's access code. The board's screen shows it and, while the board is connected by USB, the Board settings do too." // eslint-disable-line @stylistic/max-len
                        description="Emergency recovery mode, step 3; {word} is MAKE"
                        id="gui.connection.recovery.join"
                        values={{word: <strong>{'MAKE'}</strong>}}
                    />
                </li>
                <li>
                    <FormattedMessage
                        defaultMessage="Choose “Provide my own name…” in the list above, type {address} and connect."
                        description="Emergency recovery mode, step 4: the last entry of the list of boards, gui.connection.wifi.ownName" // eslint-disable-line @stylistic/max-len
                        id="gui.connection.recovery.connect"
                        values={{address: <strong>{HOTSPOT_ADDRESS}</strong>}}
                    />
                </li>
            </ol>
            <FormattedMessage
                defaultMessage="The mode ends when the board restarts, or after 5 minutes without an editor."
                description="Emergency recovery mode: how it ends"
                id="gui.connection.recovery.end"
            />
        </div>
    </FoldOut>
);
RecoveryMode.propTypes = {button: PropTypes.string};

/**
 * This browser reaches no board: it has none of Web Serial, WebUSB or Web Bluetooth (TODO 24), or it would, but not
 * from this address (lib/makerblocks-browser.js `needsSecurePage`). Projects can still be built and saved.
 * @param {object} props - `insecure`
 * @returns {React.ReactElement} the note
 */
const NoBrowserNote = ({insecure = needsSecurePage()}) => {
    const [copied, setCopied] = useState(false);
    const handleCopy = useCallback(() => {
        copyEditorAddress().then(setCopied);
    }, []);
    return (
        <div
            className={styles.panelNote}
            data-outcome={insecure ? 'insecurePage' : 'noBrowser'}
            data-testid="connect-no-browser"
        >
            <strong>
                {insecure ? (
                    <FormattedMessage
                        defaultMessage="Boards need a secure address"
                        description="Title of the connection dialog when the editor was opened from a page without https" // eslint-disable-line @stylistic/max-len
                        id="gui.connection.insecurePage.title"
                    />
                ) : (
                    <FormattedMessage
                        defaultMessage="This browser cannot reach boards"
                        description="Title of the connection dialog in a browser without Web Serial, WebUSB or Web Bluetooth" // eslint-disable-line @stylistic/max-len
                        id="gui.connection.noBrowser.title"
                    />
                )}
            </strong>
            {insecure ? (
                <FormattedMessage
                    defaultMessage="Your browser is fine. It lets a page use USB, Bluetooth and boards on Wi-Fi only when the page's address starts with https, or is localhost on the same computer. This page is at {address}." // eslint-disable-line @stylistic/max-len
                    description="Connection dialog: why boards cannot be reached from a page without https"
                    id="gui.connection.insecurePage.text"
                    values={{address: <strong>{window.location.origin}</strong>}}
                />
            ) : (
                <FormattedMessage
                    defaultMessage="MakerBlocks talks to boards over USB with Web Serial, which Firefox and Safari do not have." // eslint-disable-line @stylistic/max-len
                    description="Why a browser without Web Serial cannot reach a board"
                    id="gui.connection.noBrowser.text"
                />
            )}
            {insecure ? (
                <FormattedMessage
                    defaultMessage="Open the editor at {site}, or ask whoever runs this page for an https address."
                    description="Connection dialog: what to do when the editor was opened from a page without https"
                    id="gui.connection.insecurePage.what"
                    values={{site: <a href="https://makerblocks.github.io/">{'https://makerblocks.github.io/'}</a>}}
                />
            ) : (
                <React.Fragment>
                    <FormattedMessage
                        defaultMessage="Open this page in {desktop} on a computer, or in {android}."
                        description="Which browsers can reach a board"
                        id="gui.connection.noBrowser.which"
                        values={{
                            desktop: <strong>{'Chrome, Edge or Opera'}</strong>,
                            android: <strong>{'Chrome on Android'}</strong>
                        }}
                    />
                    <FormattedMessage
                        defaultMessage="You can still build, save and open projects here; connecting, uploading and flashing need one of those browsers." // eslint-disable-line @stylistic/max-len
                        description="What still works in a browser without Web Serial"
                        id="gui.connection.noBrowser.detail"
                    />
                    <button
                        className={styles.linkButton}
                        data-testid="copy-editor-address"
                        onClick={handleCopy}
                    >
                        {copied ? (
                            <FormattedMessage
                                defaultMessage="Address copied"
                                description="The copy-address button after the editor's address was copied"
                                id="gui.connection.noBrowser.copied"
                            />
                        ) : (
                            <FormattedMessage
                                defaultMessage="Copy the editor's address"
                                description="Button that copies the editor's address to open it in another browser"
                                id="gui.connection.noBrowser.copy"
                            />
                        )}
                    </button>
                </React.Fragment>
            )}
        </div>
    );
};
NoBrowserNote.propTypes = {insecure: PropTypes.bool};

/** The mark on a card: in use, failed just now, or used last. */
const CHIPS = {
    connected: (
        <FormattedMessage
            defaultMessage="Connected"
            description="Mark on the card of the connection panel that the board is connected by"
            id="gui.connection.panel.connected"
        />
    ),
    failed: (
        <FormattedMessage
            defaultMessage="Failed"
            description="Mark on the card of the connection panel that was tried and failed"
            id="gui.connection.panel.failed"
        />
    ),
    last: (
        <FormattedMessage
            defaultMessage="Last used"
            description="Chip of the connection dialog's transport tile used last time"
            id="gui.connection.transport.lastUsed"
        />
    )
};
const CHIP_CLASS = {connected: styles.transportChipLast, failed: styles.transportChipFailed, last: null};

/**
 * One way to a board.
 * @param {object} props - `kind`, `missing` (`waysToConnect`), `chip` (a key of CHIPS), `open` (its details show under
 * the cards), `reach` (Bluetooth: direct | bridge | both), `onClick(kind)`
 * @returns {React.ReactElement} the card
 */
const WayCard = ({chip, kind, missing, onClick, open, reach}) => {
    const handleClick = useCallback(() => onClick(kind), [kind, onClick]);
    return (
        <button
            className={classNames(styles.transportTile, {
                [styles.transportTileSelected]: open || chip === 'connected',
                [styles.transportTileFailed]: chip === 'failed'
            })}
            data-chip={chip}
            data-testid={`connect-transport-${kind}`}
            disabled={Boolean(missing)}
            onClick={handleClick}
        >
            <CardGlyph kind={kind} />
            <span className={styles.transportTileName}>{WORDS[kind].name}</span>
            <span className={styles.transportTileText}>{missing ? MISSING[kind][missing] : WORDS[kind].text}</span>
            <span className={styles.transportTileChips}>
                {chip ? (
                    <span className={classNames(styles.transportChip, CHIP_CLASS[chip])}>{CHIPS[chip]}</span>
                ) : null}
                {BLUETOOTH_REACH[reach] && !missing ? (
                    <span className={styles.transportChip}>{BLUETOOTH_REACH[reach]}</span>
                ) : null}
            </span>
        </button>
    );
};
WayCard.propTypes = {
    chip: PropTypes.oneOf(Object.keys(CHIPS)),
    kind: PropTypes.oneOf(['cable', 'bluetooth', 'wifi']).isRequired,
    missing: PropTypes.string,
    onClick: PropTypes.func.isRequired,
    open: PropTypes.bool,
    reach: PropTypes.oneOf(['direct', 'bridge', 'both'])
};

/**
 * The panel.
 * @param {object} props - `ways` (`waysToConnect`), `connectedBy` (CONNECT_BY, null while offline), `last` (the way
 * used last), `failure` (FailureNote's), `reach` (`bluetoothReach`), `boardId`, `wifiLast` and `wifiProblem` (the last
 * try by Wi-Fi), `bluetoothProblem` (the Bluetooth board asks for its code: `{reason, name}`), `noBrowser`,
 * `onConnect(kind, wifi, code)`, `onChooseOffline`, `onReflash`, `onDisconnect`, `onCancel`
 * @returns {React.ReactElement} the step
 */
const ConnectPanel = props => {
    const {bluetoothProblem, connectedBy, failure, onConnect, wifiProblem} = props;
    // a board that asks for its code has not failed
    const failed = wifiProblem && wifiProblem !== 'code' ? 'wifi' : failure && failure.kind;
    const [open, setOpen] = useState((wifiProblem || failed === 'wifi') ? 'wifi' :
        (bluetoothProblem && 'bluetooth') || null);
    const [wifi, setWifi] = useState(null);
    const [code, setCode] = useState('');
    const handleCard = useCallback(kind => {
        if (kind === connectedBy) return;
        if (kind === 'wifi') {
            setOpen('wifi');
            return;
        }
        onConnect(kind);
    }, [connectedBy, onConnect]);
    const typed = code.trim();
    const ready = open === 'wifi' ? Boolean(wifi) : Boolean(typed);
    const handleConnect = useCallback(() => {
        if (ready) onConnect(open, open === 'wifi' ? wifi : null, open === 'bluetooth' ? typed : null);
    }, [onConnect, open, ready, typed, wifi]);
    const handleCode = useCallback(event => setCode(event.target.value), []);
    const chipOf = kind => {
        if (kind === connectedBy) return 'connected';
        if (kind === failed) return 'failed';
        return kind === props.last && !connectedBy ? 'last' : null;
    };
    return (
        <BoardStep
            footer={(
                <React.Fragment>
                    <ActionButton
                        left
                        disabled={!connectedBy}
                        testId="connect-disconnect"
                        variant="secondary"
                        onClick={props.onDisconnect}
                    >
                        <FormattedMessage
                            defaultMessage="Disconnect"
                            description="Button to disconnect the device"
                            id="gui.connection.disconnect"
                        />
                    </ActionButton>
                    <CancelButton onClick={props.onCancel} />
                    {open ? (
                        <ActionButton
                            disabled={!ready}
                            testId="connect-transport-go"
                            variant="primary"
                            onClick={handleConnect}
                        >
                            {WORDS[open].connect}
                        </ActionButton>
                    ) : null}
                </React.Fragment>
            )}
        >
            <div
                className={styles.panelCards}
                data-testid="connect-panel"
            >
                <button
                    className={styles.transportTile}
                    data-testid="choose-offline-board"
                    onClick={props.onChooseOffline}
                >
                    <CardGlyph kind="offline" />
                    <span className={styles.transportTileName}>
                        <FormattedMessage
                            defaultMessage="Select offline board"
                            description="Card of the connection panel that opens the list of boards"
                            id="gui.connection.panel.offline"
                        />
                    </span>
                    <span className={styles.transportTileText}>
                        <FormattedMessage
                            defaultMessage="Pick from the list, no connection."
                            description="Text of the card of the connection panel that opens the list of boards"
                            id="gui.connection.panel.offlineText"
                        />
                    </span>
                </button>
                {props.ways.map(({kind, missing}) => (
                    <WayCard
                        chip={chipOf(kind)}
                        key={kind}
                        kind={kind}
                        missing={missing}
                        open={open === kind}
                        reach={kind === 'bluetooth' ? props.reach : null}
                        onClick={handleCard}
                    />
                ))}
            </div>
            {failure ? (
                <FailureNote
                    failure={failure}
                    onReflash={props.onReflash}
                />
            ) : null}
            {open === 'bluetooth' && bluetoothProblem ? (
                <BoardCode
                    kind="bluetooth"
                    problem={bluetoothProblem}
                    value={code}
                    onChange={handleCode}
                    onSubmit={handleConnect}
                />
            ) : null}
            {open === 'wifi' ? (
                <React.Fragment>
                    <WifiBoards
                        boardId={props.boardId}
                        last={props.wifiLast}
                        problem={wifiProblem}
                        onSelect={setWifi}
                        onSubmit={handleConnect}
                    />
                    <RecoveryMode button={props.updateButton} />
                </React.Fragment>
            ) : null}
            {props.noBrowser ? <NoBrowserNote /> : null}
        </BoardStep>
    );
};
ConnectPanel.propTypes = {
    bluetoothProblem: PropTypes.shape({name: PropTypes.string, reason: PropTypes.string}),
    boardId: PropTypes.string,
    connectedBy: PropTypes.oneOf(['cable', 'bluetooth', 'wifi']),
    failure: PropTypes.object,
    last: PropTypes.oneOf(['cable', 'bluetooth', 'wifi']),
    noBrowser: PropTypes.bool,
    onCancel: PropTypes.func.isRequired,
    onChooseOffline: PropTypes.func.isRequired,
    onConnect: PropTypes.func.isRequired,
    onDisconnect: PropTypes.func.isRequired,
    onReflash: PropTypes.func.isRequired,
    reach: PropTypes.oneOf(['direct', 'bridge', 'both']),
    updateButton: PropTypes.string,
    ways: PropTypes.arrayOf(PropTypes.shape({kind: PropTypes.string, missing: PropTypes.string})).isRequired,
    wifiLast: PropTypes.object,
    wifiProblem: PropTypes.string
};

export {ConnectPanel as default, NoBrowserNote};
