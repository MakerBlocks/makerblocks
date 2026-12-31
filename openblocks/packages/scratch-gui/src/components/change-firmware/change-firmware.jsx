/**
 * OpenBlock / MakerBlocks: the Firmware window, opened from Settings > Board settings: the versions of the connected
 * board and of the editor, and the install that updates the board or writes the same firmware again. For a board with
 * more than one firmware type (lib/boards/firmware-types.js) it says what each can do and installs another one; for a
 * micro:bit V2 it offers the MakerBlocks firmware next to the official one, and a board with an ESP32 can become a
 * Bluetooth adapter for another board.
 * Another type needs the USB cable: it divides the board's memory differently and may not fit over Wi-Fi or Bluetooth.
 * The same type goes over them too where the board can take it (`needsCable`). Without a board the type chosen is what
 * the editor checks the blocks against.
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useState} from 'react';
import {connect} from 'react-redux';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';

import Modal from '../../containers/modal.jsx';
import {
    bluetoothAdapterOf, makerblocksFirmwareOf, makerblocksFirmwareState
} from '../../lib/boards/alternative-firmware';
import {firmwareInstallOf, startFirmwareInstall} from '../../lib/boards/firmware-install';
import {
    firmwareTypeInstall, firmwareTypesView, onOpenChangeFirmware, openChangeFirmware
} from '../../lib/boards/firmware-types';
import {chooseVariant, useBoardVariant} from '../../lib/boards/variants';
import {versionColumns, versionVerdict} from '../../lib/connect-flow';
import {needsCable} from '../../lib/connect-transport';
import {useCapabilities} from '../../lib/makerblocks-capabilities';
import {translateText} from '../../lib/makerblocks-l10n';
import {openUploadProgress} from '../../reducers/modals';
import {setRealtimeConnection} from '../../reducers/connection-modal';
import {CableNote, VERSION_TITLES, VersionTable} from '../connection-modal/board-steps.jsx';

import styles from './change-firmware.css';

const messages = defineMessages({
    title: {
        id: 'gui.changeFirmware.title',
        defaultMessage: 'Change firmware version',
        description: 'Button that opens the window in which a board gets another type of firmware'
    },
    window: {
        id: 'gui.changeFirmware.window',
        defaultMessage: 'Firmware',
        description: 'Title of the window with the board\'s firmware: its version, updating and reflashing'
    }
});

const boardOf = (vm, deviceId) => {
    const runtime = vm && vm.runtime;
    if (!runtime || !runtime.boards || !deviceId) return null;
    return runtime.boards.get(runtime.analysisRealDeviceId ? runtime.analysisRealDeviceId(deviceId) : deviceId) || null;
};

/**
 * The firmware types of the selected board as component state.
 * @param {object} vm - the VM
 * @param {?string} deviceId - the selected device
 * @param {?string} peripheralName - the connected board, null while offline
 * @returns {{board: ?object, view: ?object}} the registry entry, and `firmwareTypesView`
 */
const useFirmwareTypes = (vm, deviceId, peripheralName) => {
    useBoardVariant(vm, deviceId); // rendered again when the type in force changes
    const {compatibility} = useCapabilities(vm);
    const board = boardOf(vm, deviceId);
    return {board, view: firmwareTypesView(board, peripheralName ? compatibility : null)};
};

/**
 * What the dialog says about the type that is picked.
 * @param {object} props - `picked` (the type), `running`, `wireless`
 * @returns {React.ReactElement} the note
 */
const Note = ({picked, running, wireless}) => {
    if (!picked.released && picked.id !== running) {
        return (
            <div
                className={styles.warning}
                data-note="unreleased"
            >
                <FormattedMessage
                    defaultMessage="This firmware is not released yet, so the editor cannot install it."
                    description="Change firmware version: the picked type has no published firmware"
                    id="gui.changeFirmware.unreleased"
                />
            </div>
        );
    }
    if (picked.id === running) {
        return (
            <div
                className={styles.note}
                data-note="running"
            >
                <FormattedMessage
                    defaultMessage="The connected board runs this firmware."
                    description="Change firmware version: the picked type is the one on the board"
                    id="gui.changeFirmware.running"
                />
            </div>
        );
    }
    if (wireless) {
        return (
            <div
                className={styles.warning}
                data-note="wireless"
            >
                <FormattedMessage
                    defaultMessage="Use the USB cable for this. Over Wi-Fi or Bluetooth there may be no space for the other firmware on the board, and it divides the board's memory differently. Connect the board by USB, then change it here." // eslint-disable-line @stylistic/max-len
                    description="Change firmware version: the board is connected over its own Wi-Fi or Bluetooth"
                    id="gui.changeFirmware.wireless"
                />
            </div>
        );
    }
    if (!running) {
        return (
            <div
                className={styles.note}
                data-note="offline"
            >
                <FormattedMessage
                    defaultMessage="No board is connected. The editor checks your blocks for the firmware you choose; connect the board by USB to install it." // eslint-disable-line @stylistic/max-len
                    description="Change firmware version: no board is connected, the choice counts for the blocks only"
                    id="gui.changeFirmware.offline"
                />
            </div>
        );
    }
    return (
        <div
            className={styles.warning}
            data-note="erases"
        >
            <FormattedMessage
                defaultMessage="Installing takes about a minute and erases the files on the board, your program included. Upload your program again afterwards. Blocks that the new firmware cannot run are marked, and the editor refuses to upload them." // eslint-disable-line @stylistic/max-len
                description="Change firmware version: what installing the other type does, before it starts"
                id="gui.changeFirmware.erases"
            />
        </div>
    );
};
Note.propTypes = {
    picked: PropTypes.shape({id: PropTypes.string, released: PropTypes.bool}).isRequired,
    running: PropTypes.string,
    wireless: PropTypes.bool
};

/**
 * The MakerBlocks micro:bit firmware, offered next to the official one (`firmware.alternatives`): one line on what it
 * is for and, on a micro:bit V2 that does not run it, the button that installs it.
 * @param {object} props - `alternative`, `state` (`makerblocksFirmwareState`), `onInstall`
 * @returns {React.ReactElement} the section
 */
const MakerBlocksFirmware = ({alternative, state, onInstall}) => (
    <div
        className={styles.note}
        data-makerblocks-firmware={state}
    >
        {state === 'installed' ? (
            <FormattedMessage
                defaultMessage="This micro:bit runs the MakerBlocks micro:bit firmware (MakerBlocks ABI {abi}): it loads MakeCode extensions with C++." // eslint-disable-line @stylistic/max-len
                description="Firmware window: the micro:bit runs the MakerBlocks firmware"
                id="gui.hardwareHeader.makerblocksFirmware.installed"
                values={{abi: alternative.abi}}
            />
        ) : (
            <React.Fragment>
                <FormattedMessage
                    defaultMessage="The MakerBlocks micro:bit firmware {version} is MicroPython that also loads MakeCode extensions with C++. For the micro:bit V2 only." // eslint-disable-line @stylistic/max-len
                    description="Firmware window: what the MakerBlocks micro:bit firmware is for, next to the official one" // eslint-disable-line @stylistic/max-len
                    id="gui.hardwareHeader.makerblocksFirmware.why"
                    values={{version: alternative.version || ''}}
                />
                {state === 'offer' || state === 'other-abi' ? (
                    <div
                        className={styles.warning}
                        data-testid="install-makerblocks-firmware-erases"
                    >
                        <FormattedMessage
                            defaultMessage="Installing erases every file on the micro:bit: the program and any files saved on it." // eslint-disable-line @stylistic/max-len
                            description="Firmware window: warning before installing the MakerBlocks micro:bit firmware" // eslint-disable-line @stylistic/max-len
                            id="gui.hardwareHeader.makerblocksFirmware.erases"
                        />
                    </div>
                ) : null}
                {state === 'offer' || state === 'other-abi' ? (
                    <button
                        className={styles.secondary}
                        data-testid="install-makerblocks-firmware"
                        type="button"
                        onClick={onInstall}
                    >
                        <FormattedMessage
                            defaultMessage="Install MakerBlocks micro:bit firmware"
                            description="Firmware window: button that installs the MakerBlocks micro:bit firmware"
                            id="gui.hardwareHeader.makerblocksFirmware.install"
                        />
                    </button>
                ) : null}
            </React.Fragment>
        )}
    </div>
);
MakerBlocksFirmware.propTypes = {
    alternative: PropTypes.shape({abi: PropTypes.number, version: PropTypes.string}).isRequired,
    onInstall: PropTypes.func.isRequired,
    state: PropTypes.string.isRequired
};

/**
 * The board as a Bluetooth adapter: what that is, and the button that installs its firmware.
 * @param {object} props - `cable`: the board is connected without its USB cable, which this needs; `onInstall`
 * @returns {React.ReactElement} the section
 */
const BluetoothAdapter = ({cable, onInstall}) => (
    <div
        className={styles.note}
        data-testid="bluetooth-adapter"
    >
        <div className={styles.name}>
            <FormattedMessage
                defaultMessage="Bluetooth adapter"
                description="A board that plays another board's sound on Bluetooth speakers: heading in the Firmware window and in the table of its wires" // eslint-disable-line @stylistic/max-len
                id="gui.changeFirmware.adapter.name"
            />
        </div>
        <FormattedMessage
            defaultMessage="This board can also be a Bluetooth adapter: it then plays the sound of another board on Bluetooth speakers and headphones, and runs no programs itself. The files on it stay, and you can turn it back at any time." // eslint-disable-line @stylistic/max-len
            description="Firmware window: what the Bluetooth adapter's firmware does with the board"
            id="gui.changeFirmware.adapter.why"
        />
        <button
            className={classNames(styles.secondary, styles.adapterButton)}
            data-testid="install-bluetooth-adapter"
            disabled={cable}
            type="button"
            onClick={onInstall}
        >
            <FormattedMessage
                defaultMessage="Make it a Bluetooth adapter"
                description="Firmware window: button that installs the Bluetooth adapter's firmware on the connected board" // eslint-disable-line @stylistic/max-len
                id="gui.changeFirmware.adapter.install"
            />
        </button>
    </div>
);
BluetoothAdapter.propTypes = {cable: PropTypes.bool, onInstall: PropTypes.func.isRequired};

/** The button of an install of the firmware the editor has for the board, by the verdict on the one it runs. */
const REINSTALL = {
    update: (
        <FormattedMessage
            defaultMessage="Update board"
            description="Button that installs the editor's newer firmware onto the board"
            id="gui.connection.updateBoard"
        />
    ),
    older: (
        <FormattedMessage
            defaultMessage="Install older"
            description="Button that installs the editor's own, older build of the same API onto a newer board"
            id="gui.connection.installOlder"
        />
    ),
    again: (
        <FormattedMessage
            defaultMessage="Reflash"
            description="Firmware window: button that writes the firmware the board already has once more"
            id="gui.changeFirmware.reflash"
        />
    )
};
const REINSTALL_OF = {updateRecommended: 'update', mustUpdate: 'update', boardNewer: 'older'};

/**
 * What installing the editor's firmware does to the connected board.
 * @param {object} props - `status` (`firmwareStatus`)
 * @returns {React.ReactElement} the notes
 */
const ReinstallNote = ({status}) => {
    if (!status.released) {
        return (
            <div
                className={styles.warning}
                data-note="unreleased"
            >
                <FormattedMessage
                    defaultMessage="This firmware is not released yet, so the editor cannot install it."
                    description="Change firmware version: the picked type has no published firmware"
                    id="gui.changeFirmware.unreleased"
                />
            </div>
        );
    }
    if (status.cable) return <CableNote />;
    if (status.erases) {
        return (
            <div
                className={styles.warning}
                data-note="reinstall-erases"
            >
                {status.erases === 'all' ? (
                    <FormattedMessage
                        defaultMessage="Installing erases every file on the micro:bit: the program and any files saved on it. Keep a copy of what you need first." // eslint-disable-line @stylistic/max-len
                        description="Warning before installing MicroPython or the MakerBlocks firmware on a micro:bit: the files on the board are erased" // eslint-disable-line @stylistic/max-len
                        id="gui.connection.installMicroPython.erases"
                    />
                ) : (
                    <FormattedMessage
                        defaultMessage="Installing this version erases the files on the board, your program included, because they move to another place. Upload your program again afterwards." // eslint-disable-line @stylistic/max-len
                        description="Note of the connection dialog: the editor's firmware divides the board's memory differently from the one on the board" // eslint-disable-line @stylistic/max-len
                        id="gui.connection.installErases"
                    />
                )}
            </div>
        );
    }
    return (
        <div
            className={styles.note}
            data-note="keeps-files"
        >
            {status.reinstall === 'again' ? (
                <FormattedMessage
                    defaultMessage="Reflash writes the same version again, for example when the board misbehaves. The files on the board stay, your program included." // eslint-disable-line @stylistic/max-len
                    description="Firmware window: what the Reflash button does on a board that is up to date"
                    id="gui.changeFirmware.reflashKeeps"
                />
            ) : (
                <FormattedMessage
                    defaultMessage="The files on the board stay, your program included."
                    description="Firmware window: what updating the board does to its files"
                    id="gui.changeFirmware.keepsFiles"
                />
            )}
        </div>
    );
};
const STATUS_SHAPE = PropTypes.shape({
    cable: PropTypes.bool,
    columns: PropTypes.object,
    erases: PropTypes.oneOf(['all', 'moved']),
    reinstall: PropTypes.oneOf(Object.keys(REINSTALL)),
    released: PropTypes.bool,
    verdict: PropTypes.string
});
ReinstallNote.propTypes = {status: STATUS_SHAPE.isRequired};

/**
 * What the connected board runs against what the editor has for it.
 * @param {?object} board - the board registry entry
 * @param {?object} compatibility - the connected board's verdict, null when none is connected
 * @returns {?object} `columns` (the version table), `verdict` (`versionVerdict`'s kind, or null), `reinstall`: what
 * installing the editor's firmware is (update, older, again), `released`, `cable`: it needs the USB cable, `erases`:
 * `all` files (the micro:bit), those that are `moved` by another layout, or null. Null without a connected board
 */
const firmwareStatus = (board, compatibility) => {
    if (!board || !compatibility) return null;
    const {firmware, name} = board.manifest;
    const verdict = versionVerdict(compatibility);
    const {erases} = firmwareInstallOf(board, null, compatibility);
    const daplink = Boolean(firmware && firmware.flasher === 'daplink');
    return {
        columns: versionColumns(compatibility, firmware || null, name),
        verdict: verdict ? verdict.kind : null,
        reinstall: (verdict && REINSTALL_OF[verdict.kind]) || 'again',
        released: Boolean(firmware),
        cable: needsCable(compatibility),
        erases: erases ? (daplink && 'all') || 'moved' : null
    };
};

/**
 * The window's content.
 * @param {object} props - `adapter` (the board can be a Bluetooth adapter), `alternative` and `alternativeState` (the
 * MakerBlocks micro:bit firmware), `status` (`firmwareStatus`), `view` (`firmwareTypesView`), `onChoose(id)`,
 * `onClose`, `onInstall(id)`, `onInstallAdapter`, `onInstallAlternative`, `onReinstall`
 * @returns {React.ReactElement} the body
 */
const FirmwarePanel = ({
    adapter, alternative, alternativeState, status, view,
    onChoose, onClose, onInstall, onInstallAdapter, onInstallAlternative, onReinstall
}) => {
    const {locale} = useIntl();
    const {chosen, running, types, wireless} = view || {types: []};
    const [id, setId] = useState(running || chosen);
    const picked = types.find(type => type.id === id) || types[0];
    const handlePick = useCallback(event => setId(event.target.value), []);
    const handleInstall = useCallback(() => onInstall(picked.id), [onInstall, picked]);
    const handleChoose = useCallback(() => onChoose(picked.id), [onChoose, picked]);
    // the type the board runs, or the only one: what the editor has for it can be written again
    const reinstalls = Boolean(status && (!picked || picked.id === running));
    return (
        <div
            className={styles.body}
            data-testid="change-firmware"
        >
            {status ? (
                <React.Fragment>
                    {status.verdict ? (
                        <div
                            className={styles.name}
                            data-testid="firmware-verdict"
                            data-verdict={status.verdict}
                        >
                            {VERSION_TITLES[status.verdict]}
                        </div>
                    ) : null}
                    <VersionTable columns={status.columns} />
                </React.Fragment>
            ) : null}
            {types.map(type => (
                <label
                    className={classNames(styles.type, type.id === picked.id ? styles.typeOn : null)}
                    key={type.id}
                >
                    <input
                        checked={type.id === picked.id}
                        data-testid={`change-firmware-${type.id}`}
                        name="makerblocks-firmware-type"
                        type="radio"
                        value={type.id}
                        onChange={handlePick}
                    />
                    <span>
                        <span className={styles.name}>{translateText(type.name, locale)}</span>
                        {type.id === running ? (
                            <span className={styles.mark}>
                                <FormattedMessage
                                    defaultMessage="On your board"
                                    description="Change firmware version: mark on the type the connected board runs"
                                    id="gui.changeFirmware.onBoard"
                                />
                            </span>
                        ) : null}
                        {type.description ? <div>{translateText(type.description, locale)}</div> : null}
                    </span>
                </label>
            ))}
            {reinstalls ? <ReinstallNote status={status} /> : null}
            {picked && !reinstalls ? (
                <Note
                    picked={picked}
                    running={running}
                    wireless={wireless}
                />
            ) : null}
            <div className={styles.buttons}>
                <button
                    className={styles.secondary}
                    type="button"
                    onClick={onClose}
                >
                    <FormattedMessage
                        defaultMessage="Cancel"
                        description="Change firmware version: closes the dialog without a change"
                        id="gui.changeFirmware.cancel"
                    />
                </button>
                {reinstalls ? (
                    <button
                        className={status.reinstall === 'update' ? styles.primary : styles.secondary}
                        data-reinstall={status.reinstall}
                        data-testid="firmware-reinstall"
                        disabled={status.cable || !status.released}
                        type="button"
                        onClick={onReinstall}
                    >
                        {REINSTALL[status.reinstall]}
                    </button>
                ) : null}
                {picked && running && !reinstalls ? (
                    <button
                        className={styles.primary}
                        data-testid="change-firmware-install"
                        disabled={wireless || !picked.released}
                        type="button"
                        onClick={handleInstall}
                    >
                        <FormattedMessage
                            defaultMessage="Install over USB"
                            description="Change firmware version: installs the picked type on the connected board"
                            id="gui.changeFirmware.install"
                        />
                    </button>
                ) : null}
                {picked && !running ? (
                    <button
                        className={styles.primary}
                        data-testid="change-firmware-choose"
                        disabled={picked.id === chosen}
                        type="button"
                        onClick={handleChoose}
                    >
                        <FormattedMessage
                            defaultMessage="Use this firmware"
                            description="Change firmware version, with no board connected: the editor checks blocks for it" // eslint-disable-line @stylistic/max-len
                            id="gui.changeFirmware.choose"
                        />
                    </button>
                ) : null}
            </div>
            {alternative && ['offer', 'other-abi', 'installed'].includes(alternativeState) ? (
                <MakerBlocksFirmware
                    alternative={alternative}
                    state={alternativeState}
                    onInstall={onInstallAlternative}
                />
            ) : null}
            {adapter && status ? (
                <BluetoothAdapter
                    cable={status.cable}
                    onInstall={onInstallAdapter}
                />
            ) : null}
        </div>
    );
};
FirmwarePanel.propTypes = {
    adapter: PropTypes.bool,
    alternative: PropTypes.object, // eslint-disable-line react/forbid-prop-types
    alternativeState: PropTypes.string,
    onChoose: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
    onInstall: PropTypes.func.isRequired,
    onInstallAdapter: PropTypes.func.isRequired,
    onInstallAlternative: PropTypes.func.isRequired,
    onReinstall: PropTypes.func.isRequired,
    status: STATUS_SHAPE,
    view: PropTypes.shape({
        chosen: PropTypes.string,
        running: PropTypes.string,
        types: PropTypes.arrayOf(PropTypes.object),
        wireless: PropTypes.bool
    })
};

const vmShape = PropTypes.shape({
    on: PropTypes.func,
    removeListener: PropTypes.func,
    runtime: PropTypes.object,
    uploadFirmwareToPeripheral: PropTypes.func
});

/** Whether a board has more than one firmware type. */
const hasFirmwareTypes = (vm, deviceId) => {
    const board = boardOf(vm, deviceId);
    return Boolean(board && board.written && board.written.variantKind === 'firmware');
};

/**
 * The window, mounted once in the menu bar.
 * @param {object} props - the VM, the selected device, the connected board's name and the dispatchers
 * @returns {?React.ReactElement} the window while open, for a connected board or one with firmware types
 */
const ChangeFirmwareBase = ({deviceId, peripheralName, vm, onOpenUploadProgress, onSetRealtimeConnection}) => {
    const intl = useIntl();
    const [open, setOpen] = useState(false);
    useEffect(() => onOpenChangeFirmware(() => setOpen(true)), []);
    const {compatibility} = useCapabilities(vm);
    const {board, view} = useFirmwareTypes(vm, deviceId, peripheralName);
    const status = firmwareStatus(board, peripheralName ? compatibility : null);
    const shows = Boolean(status || view);
    // without anything to show it is closed: it does not come back by itself with the next board
    useEffect(() => {
        if (!shows) setOpen(false);
    }, [shows]);
    const handleClose = useCallback(() => setOpen(false), []);
    const handleChoose = useCallback(id => {
        chooseVariant(vm, deviceId, id);
        setOpen(false);
    }, [vm, deviceId]);
    const start = useCallback(install => {
        if (!install) return;
        setOpen(false);
        startFirmwareInstall(vm, deviceId, install);
        onSetRealtimeConnection(false);
        onOpenUploadProgress(install);
    }, [vm, deviceId, onOpenUploadProgress, onSetRealtimeConnection]);
    const handleInstall = useCallback(id => start(firmwareTypeInstall(board, id)), [board, start]);
    const handleReinstall = useCallback(() => start(firmwareInstallOf(board, null, compatibility)),
        [board, compatibility, start]);
    const alternative = makerblocksFirmwareOf(board);
    const handleAlternative = useCallback(() => start(firmwareInstallOf(board, alternative)),
        [alternative, board, start]);
    const adapter = bluetoothAdapterOf(board);
    const handleAdapter = useCallback(() => start(firmwareInstallOf(board, adapter)), [adapter, board, start]);
    if (!open || !shows) return null;
    return (
        <Modal
            className={styles.modalContent}
            contentLabel={intl.formatMessage(messages.window)}
            id="makerblocksChangeFirmware"
            onRequestClose={handleClose}
        >
            <FirmwarePanel
                adapter={Boolean(adapter)}
                alternative={alternative}
                alternativeState={status ? makerblocksFirmwareState(alternative, compatibility.machine) : 'none'}
                key={view ? view.running : null} // what is picked starts again when the board says its type
                status={status}
                view={view}
                onChoose={handleChoose}
                onClose={handleClose}
                onInstall={handleInstall}
                onInstallAdapter={handleAdapter}
                onInstallAlternative={handleAlternative}
                onReinstall={handleReinstall}
            />
        </Modal>
    );
};
ChangeFirmwareBase.propTypes = {
    deviceId: PropTypes.string,
    onOpenUploadProgress: PropTypes.func.isRequired,
    onSetRealtimeConnection: PropTypes.func.isRequired,
    peripheralName: PropTypes.string,
    vm: vmShape
};

/**
 * The button that opens the window, in the settings of a board with firmware types: some of them need one of the two.
 * @param {object} props - `deviceId`, `vm`; `onOpen`: called as the window opens
 * @returns {?React.ReactElement} the button, null for a board with one firmware
 */
const ChangeFirmwareButton = ({deviceId, vm, onOpen}) => {
    const handleClick = useCallback(() => {
        if (onOpen) onOpen();
        openChangeFirmware();
    }, [onOpen]);
    if (!hasFirmwareTypes(vm, deviceId)) return null;
    return (
        <button
            className={styles.secondary}
            data-testid="change-firmware-button"
            type="button"
            onClick={handleClick}
        >
            <FormattedMessage {...messages.title} />
        </button>
    );
};
ChangeFirmwareButton.propTypes = {
    deviceId: PropTypes.string,
    onOpen: PropTypes.func,
    vm: vmShape
};

const mapStateToProps = state => ({
    deviceId: state.scratchGui.device ? state.scratchGui.device.deviceId : null,
    peripheralName: state.scratchGui.connectionModal ? state.scratchGui.connectionModal.peripheralName : null,
    vm: state.scratchGui.vm
});
const mapDispatchToProps = dispatch => ({
    onOpenUploadProgress: install => dispatch(openUploadProgress(install)),
    onSetRealtimeConnection: connected => dispatch(setRealtimeConnection(connected))
});

const ChangeFirmware = connect(mapStateToProps, mapDispatchToProps)(ChangeFirmwareBase);

export {ChangeFirmware as default, ChangeFirmwareBase, ChangeFirmwareButton, useFirmwareTypes};
