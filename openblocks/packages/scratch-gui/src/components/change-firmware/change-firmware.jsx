/**
 * OpenBlock / MakerBlocks: "Change firmware version" for a board with more than one firmware type
 * (lib/boards/firmware-types.js): the button, and the dialog that says what each type can do and installs another one.
 * An install needs the USB cable: over Wi-Fi or Bluetooth only the same type can be replaced, as the other divides the
 * board's memory differently and may not fit. Without a board the choice is what the editor checks the blocks against.
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useState} from 'react';
import {connect} from 'react-redux';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';

import Modal from '../../containers/modal.jsx';
import {startFirmwareInstall} from '../../lib/boards/firmware-install';
import {
    firmwareTypeInstall, firmwareTypesView, onOpenChangeFirmware, openChangeFirmware
} from '../../lib/boards/firmware-types';
import {chooseVariant, useBoardVariant} from '../../lib/boards/variants';
import {useCapabilities} from '../../lib/makerblocks-capabilities';
import {translateText} from '../../lib/makerblocks-l10n';
import {openUploadProgress} from '../../reducers/modals';
import {setRealtimeConnection} from '../../reducers/connection-modal';

import styles from './change-firmware.css';

const messages = defineMessages({
    title: {
        id: 'gui.changeFirmware.title',
        defaultMessage: 'Change firmware version',
        description: 'Button, and the title of the dialog, that change which type of firmware a board runs'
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
 * The dialog's content.
 * @param {object} props - `view` (`firmwareTypesView`), `onChoose(id)`, `onInstall(id)`, `onClose`
 * @returns {React.ReactElement} the body
 */
const ChangeFirmwarePanel = ({view, onChoose, onClose, onInstall}) => {
    const {locale} = useIntl();
    const {chosen, running, types, wireless} = view;
    const [id, setId] = useState(running || chosen);
    const picked = types.find(type => type.id === id) || types[0];
    const handlePick = useCallback(event => setId(event.target.value), []);
    const handleInstall = useCallback(() => onInstall(picked.id), [onInstall, picked.id]);
    const handleChoose = useCallback(() => onChoose(picked.id), [onChoose, picked.id]);
    return (
        <div
            className={styles.body}
            data-testid="change-firmware"
        >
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
            <Note
                picked={picked}
                running={running}
                wireless={wireless}
            />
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
                {running ? (
                    <button
                        className={styles.primary}
                        data-testid="change-firmware-install"
                        disabled={wireless || !picked.released || picked.id === running}
                        type="button"
                        onClick={handleInstall}
                    >
                        <FormattedMessage
                            defaultMessage="Install over USB"
                            description="Change firmware version: installs the picked type on the connected board"
                            id="gui.changeFirmware.install"
                        />
                    </button>
                ) : (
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
                )}
            </div>
        </div>
    );
};
ChangeFirmwarePanel.propTypes = {
    onChoose: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
    onInstall: PropTypes.func.isRequired,
    view: PropTypes.shape({
        chosen: PropTypes.string,
        running: PropTypes.string,
        types: PropTypes.arrayOf(PropTypes.object),
        wireless: PropTypes.bool
    }).isRequired
};

const vmShape = PropTypes.shape({
    on: PropTypes.func,
    removeListener: PropTypes.func,
    runtime: PropTypes.object,
    uploadFirmwareToPeripheral: PropTypes.func
});

/** Whether a board has more than one firmware type; what follows is only rendered for one that has. */
const hasFirmwareTypes = (vm, deviceId) => {
    const board = boardOf(vm, deviceId);
    return Boolean(board && board.written && board.written.variantKind === 'firmware');
};

/**
 * The dialog, of a board with firmware types.
 * @param {object} props - the VM, the selected device, the connected board's name and the dispatchers
 * @returns {?React.ReactElement} the dialog while open
 */
const ChangeFirmwareDialog = ({deviceId, peripheralName, vm, onOpenUploadProgress, onSetRealtimeConnection}) => {
    const intl = useIntl();
    const [open, setOpen] = useState(false);
    useEffect(() => onOpenChangeFirmware(() => setOpen(true)), []);
    const {board, view} = useFirmwareTypes(vm, deviceId, peripheralName);
    const handleClose = useCallback(() => setOpen(false), []);
    const handleChoose = useCallback(id => {
        chooseVariant(vm, deviceId, id);
        setOpen(false);
    }, [vm, deviceId]);
    const handleInstall = useCallback(id => {
        const install = firmwareTypeInstall(board, id);
        if (!install) return;
        setOpen(false);
        startFirmwareInstall(vm, deviceId, install);
        onSetRealtimeConnection(false);
        onOpenUploadProgress(install);
    }, [vm, deviceId, board, onOpenUploadProgress, onSetRealtimeConnection]);
    if (!open || !view) return null;
    return (
        <Modal
            className={styles.modalContent}
            contentLabel={intl.formatMessage(messages.title)}
            id="makerblocksChangeFirmware"
            onRequestClose={handleClose}
        >
            <ChangeFirmwarePanel
                view={view}
                onChoose={handleChoose}
                onClose={handleClose}
                onInstall={handleInstall}
            />
        </Modal>
    );
};
ChangeFirmwareDialog.propTypes = {
    deviceId: PropTypes.string,
    onOpenUploadProgress: PropTypes.func.isRequired,
    onSetRealtimeConnection: PropTypes.func.isRequired,
    peripheralName: PropTypes.string,
    vm: vmShape
};

/**
 * The dialog, mounted once in the menu bar.
 * @param {object} props - `ChangeFirmwareDialog`'s
 * @returns {?React.ReactElement} the dialog, null for a board with one firmware
 */
const ChangeFirmwareBase = props => (hasFirmwareTypes(props.vm, props.deviceId) ?
    <ChangeFirmwareDialog {...props} /> : null);
ChangeFirmwareBase.propTypes = ChangeFirmwareDialog.propTypes;

/**
 * The button of a board with firmware types.
 * @param {object} props - `className`; `compact`: the name of the type instead of the sentence (the hardware header);
 * `onOpen`: called as the dialog opens
 * @returns {?React.ReactElement} the button
 */
const FirmwareTypeButton = ({className, compact, deviceId, peripheralName, vm, onOpen}) => {
    const intl = useIntl();
    const {view} = useFirmwareTypes(vm, deviceId, peripheralName);
    const handleClick = useCallback(() => {
        if (onOpen) onOpen();
        openChangeFirmware();
    }, [onOpen]);
    if (!view) return null;
    const now = view.types.find(type => type.id === (view.running || view.chosen));
    return (
        <button
            aria-label={intl.formatMessage(messages.title)}
            className={compact ? classNames(styles.headerButton, className) : className || styles.secondary}
            data-firmware-type={now ? now.id : null}
            data-testid={compact ? 'firmware-type-button' : 'change-firmware-button'}
            title={intl.formatMessage(messages.title)}
            type="button"
            onClick={handleClick}
        >
            {compact && now ? (
                <FormattedMessage
                    defaultMessage="Firmware: {type}"
                    description="Button in the hardware header: which type of firmware the board has; opens the dialog that changes it" // eslint-disable-line @stylistic/max-len
                    id="gui.changeFirmware.type"
                    values={{type: translateText(now.name, intl.locale)}}
                />
            ) : <FormattedMessage {...messages.title} />}
        </button>
    );
};
FirmwareTypeButton.propTypes = {
    className: PropTypes.string,
    compact: PropTypes.bool,
    deviceId: PropTypes.string,
    onOpen: PropTypes.func,
    peripheralName: PropTypes.string,
    vm: vmShape
};

/**
 * The button that opens the dialog: only for a board with firmware types.
 * @param {object} props - `FirmwareTypeButton`'s
 * @returns {?React.ReactElement} the button
 */
const ChangeFirmwareButtonBase = props => (hasFirmwareTypes(props.vm, props.deviceId) ?
    <FirmwareTypeButton {...props} /> : null);
ChangeFirmwareButtonBase.propTypes = FirmwareTypeButton.propTypes;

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
const ChangeFirmwareButton = connect(mapStateToProps, () => ({}))(ChangeFirmwareButtonBase);

export {ChangeFirmware as default, ChangeFirmwareBase, ChangeFirmwareButton, ChangeFirmwareButtonBase};
