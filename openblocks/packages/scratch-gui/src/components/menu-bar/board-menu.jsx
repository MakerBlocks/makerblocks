/**
 * OpenBlock / MakerBlocks: Settings > Board settings: everything about the selected board in one place. The board's own
 * settings, what the connected board said, its firmware, how drivers are sent, the Bluetooth bridge and the program
 * mode. A line that cannot be used now stays in the menu and says why. A dot marks the way to a firmware update.
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';
import {connect} from 'react-redux';

import useMenuNavigation from '../../hooks/use-menu-navigation';
import {openBoardInfo} from '../../lib/board-info';
import {hasBoardSettings, openBoardSettings} from '../../lib/board-settings';
import {openChangeFirmware} from '../../lib/boards/firmware-types';
import {versionVerdict} from '../../lib/connect-flow';
import {useCapabilities} from '../../lib/makerblocks-capabilities';
import {translateText} from '../../lib/makerblocks-l10n';
import {useFirmwareTypes} from '../change-firmware/change-firmware.jsx';
import {MenuItem, Submenu} from '../menu/menu.jsx';
import BluetoothMenu from './bluetooth-menu.jsx';
import UploadMenu from './upload-menu.jsx';

import deviceIcon from './icon--device.svg';
import dropdownCaret from './dropdown-caret.svg';
import settingsStyles from './settings-menu.css';
import styles from './board-menu.css';

const messages = defineMessages({
    chooseBoard: {
        id: 'gui.boardMenu.chooseBoard',
        defaultMessage: 'Choose a board first',
        description: 'Settings > Board settings: under a line that needs a board chosen in the editor'
    },
    connectBoard: {
        id: 'gui.boardMenu.connectBoard',
        defaultMessage: 'Connect a board first',
        description: 'Settings > Board settings: under a line that needs a connected board'
    },
    noSettings: {
        id: 'gui.boardMenu.noSettings',
        defaultMessage: 'This board has no settings',
        description: 'Settings > Board settings: under General settings, for a board without any'
    },
    updateAvailable: {
        id: 'gui.boardMenu.updateAvailable',
        defaultMessage: 'An update is available',
        description: 'Settings > Board settings > Firmware, and the dot that leads there: the editor has newer firmware'
    },
    uploadOnly: {
        id: 'gui.boardMenu.uploadOnly',
        defaultMessage: 'This board only has upload mode',
        description: 'Settings > Board settings: why the program mode cannot be changed'
    }
});

/**
 * Whether the editor has newer firmware for the connected board.
 * @param {object} vm - the VM
 * @param {?string} peripheralName - the connected board, null while offline
 * @returns {boolean} true when updating it is recommended or needed
 */
const useFirmwareUpdate = (vm, peripheralName) => {
    const {compatibility} = useCapabilities(vm);
    const verdict = peripheralName ? versionVerdict(compatibility) : null;
    return Boolean(verdict && ['updateRecommended', 'mustUpdate'].includes(verdict.kind));
};

/**
 * The dot that leads to a firmware update.
 * @returns {React.ReactElement} the dot
 */
const UpdateDot = () => {
    const label = useIntl().formatMessage(messages.updateAvailable);
    return (
        <span
            aria-label={label}
            className={styles.dot}
            data-testid="firmware-update-dot"
            role="img"
            title={label}
        />
    );
};

/**
 * One line of the menu.
 * @param {object} props - `children` (the text), `hint` (a second line: why it is off, or news), `disabled`, `dot`,
 * `testId`, `onClick`
 * @returns {React.ReactElement} the line
 */
const BoardMenuItem = ({children, disabled, dot, hint, testId, onClick}) => (
    <MenuItem
        isDataMenuItem
        className={classNames(styles.item, {[styles.disabled]: disabled})}
        data-testid={testId}
        isDisabled={disabled}
        onClick={disabled ? null : onClick}
    >
        <div className={styles.text}>
            {children}
            {dot ? <UpdateDot /> : null}
        </div>
        {hint ? <div className={styles.hint}><FormattedMessage {...hint} /></div> : null}
    </MenuItem>
);
BoardMenuItem.propTypes = {
    children: PropTypes.node.isRequired,
    disabled: PropTypes.bool,
    dot: PropTypes.bool,
    hint: PropTypes.shape({id: PropTypes.string}),
    onClick: PropTypes.func,
    testId: PropTypes.string.isRequired
};

/**
 * The firmware line: with the name of the type for a board that has several, which can be chosen without the board.
 * @param {object} props - `deviceId`, `peripheralName`, `vm`, `onClick`
 * @returns {React.ReactElement} the line
 */
const FirmwareItem = ({deviceId, peripheralName, vm, onClick}) => {
    const {locale} = useIntl();
    const update = useFirmwareUpdate(vm, peripheralName);
    const {view} = useFirmwareTypes(vm, deviceId, peripheralName);
    const type = view && view.types.find(({id}) => id === (view.running || view.chosen));
    const disabled = !deviceId || !(peripheralName || view);
    let hint = update ? messages.updateAvailable : null;
    if (disabled) hint = deviceId ? messages.connectBoard : messages.chooseBoard;
    return (
        <BoardMenuItem
            disabled={disabled}
            dot={update}
            hint={hint}
            testId="firmware-item"
            onClick={onClick}
        >
            {type ? (
                <FormattedMessage
                    defaultMessage="Firmware: {type}…"
                    description="Settings > Board settings: which type of firmware the board has; opens the firmware window" // eslint-disable-line @stylistic/max-len
                    id="gui.changeFirmware.type"
                    values={{type: translateText(type.name, locale)}}
                />
            ) : (
                <FormattedMessage
                    defaultMessage="Firmware…"
                    description="Opens the window with the board's firmware: its version, updating and reflashing"
                    id="gui.boardMenu.firmware"
                />
            )}
        </BoardMenuItem>
    );
};
FirmwareItem.propTypes = {
    deviceId: PropTypes.string,
    onClick: PropTypes.func.isRequired,
    peripheralName: PropTypes.string,
    vm: PropTypes.object // eslint-disable-line react/forbid-prop-types
};

/**
 * The program mode: whether programs are uploaded to the board, or run in the editor. Only a board with both can
 * change it.
 * @param {object} props - `canSwitch`, `deviceId`, `isRealtimeMode`, `onToggle`
 * @returns {React.ReactElement} the line
 */
const ProgramModeItem = ({canSwitch, deviceId, isRealtimeMode, onToggle}) => (
    <BoardMenuItem
        disabled={!canSwitch}
        hint={canSwitch ? null : messages[deviceId ? 'uploadOnly' : 'chooseBoard']}
        testId="program-mode-item"
        onClick={onToggle}
    >
        {isRealtimeMode ? (
            <FormattedMessage
                defaultMessage="Program mode: Live"
                description="Settings > Board settings: programs run in the editor, which talks to the board"
                id="gui.boardMenu.programModeLive"
            />
        ) : (
            <FormattedMessage
                defaultMessage="Program mode: Upload"
                description="Settings > Board settings: programs are uploaded to the board and run there"
                id="gui.boardMenu.programModeUpload"
            />
        )}
    </BoardMenuItem>
);
ProgramModeItem.propTypes = {
    canSwitch: PropTypes.bool,
    deviceId: PropTypes.string,
    isRealtimeMode: PropTypes.bool,
    onToggle: PropTypes.func
};

/**
 * The sub-menu.
 * @param {object} props - `depth`; `onClose`: closes the Settings menu as a window opens; `onToggleProgramMode`; the
 * rest from the store
 * @returns {React.ReactElement} the line in the Settings menu, with the sub-menu
 */
const BoardMenuBase = ({
    canSwitchMode, depth, deviceId, isRealtimeMode, isRtl, peripheralName, vm, onClose, onToggleProgramMode
}) => {
    const {isExpanded, handleKeyDown, handleOnOpen, menuRef} = useMenuNavigation({depth, isRtl});
    const {compatibility} = useCapabilities(vm);
    const update = useFirmwareUpdate(vm, peripheralName);
    const hasSettings = hasBoardSettings(vm, deviceId);
    const connected = Boolean(peripheralName && compatibility);
    const open = useCallback(show => {
        show();
        if (onClose) onClose();
    }, [onClose]);
    const handleSettings = useCallback(() => open(openBoardSettings), [open]);
    const handleInfo = useCallback(() => open(openBoardInfo), [open]);
    const handleFirmware = useCallback(() => open(openChangeFirmware), [open]);
    let settingsHint = null;
    if (!hasSettings) settingsHint = messages[deviceId ? 'noSettings' : 'chooseBoard'];
    return (
        <MenuItem
            isDataMenuItemWrapper
            isExpanded={isExpanded()}
            ref={menuRef}
            onKeyDown={handleKeyDown}
        >
            <div
                data-menu-item
                className={settingsStyles.option}
                data-testid="board-menu"
                onClick={handleOnOpen}
            >
                <img
                    alt=""
                    src={deviceIcon}
                    style={{width: 24}}
                />
                <span className={settingsStyles.submenuLabel}>
                    <FormattedMessage
                        defaultMessage="Board settings"
                        description="Settings sub-menu with everything about the selected board"
                        id="gui.menuBar.boardSettings"
                    />
                    {update ? <UpdateDot /> : null}
                </span>
                <img
                    alt=""
                    className={settingsStyles.expandCaret}
                    src={dropdownCaret}
                />
            </div>
            <Submenu
                className={classNames(settingsStyles.preferenceSubmenu, styles.submenu)}
                menuClassName={settingsStyles.menu}
                place={isRtl ? 'left' : 'right'}
            >
                <BoardMenuItem
                    disabled={!hasSettings}
                    hint={settingsHint}
                    testId="board-settings-item"
                    onClick={handleSettings}
                >
                    <FormattedMessage
                        defaultMessage="General settings…"
                        description="Settings > Board settings: opens the settings of the selected board (Wi-Fi, the micro:bit's Bluetooth security)" // eslint-disable-line @stylistic/max-len
                        id="gui.boardSettings.menuItem"
                    />
                </BoardMenuItem>
                <BoardMenuItem
                    disabled={!connected}
                    hint={connected ? null : messages.connectBoard}
                    testId="board-info-item"
                    onClick={handleInfo}
                >
                    <FormattedMessage
                        defaultMessage="Board information…"
                        description="Settings > Board settings: opens what the connected board said about itself"
                        id="gui.boardMenu.information"
                    />
                </BoardMenuItem>
                <FirmwareItem
                    deviceId={deviceId}
                    peripheralName={peripheralName}
                    vm={vm}
                    onClick={handleFirmware}
                />
                <UploadMenu depth={depth + 1} />{/* pack drivers compiled (.mpy) or as .py */}
                <BluetoothMenu depth={depth + 1} />{/* boards through a Bluetooth bridge */}
                <ProgramModeItem
                    canSwitch={canSwitchMode}
                    deviceId={deviceId}
                    isRealtimeMode={isRealtimeMode}
                    onToggle={onToggleProgramMode}
                />
            </Submenu>
        </MenuItem>
    );
};
BoardMenuBase.propTypes = {
    canSwitchMode: PropTypes.bool,
    depth: PropTypes.number.isRequired,
    deviceId: PropTypes.string,
    isRealtimeMode: PropTypes.bool,
    isRtl: PropTypes.bool,
    onClose: PropTypes.func,
    onToggleProgramMode: PropTypes.func,
    peripheralName: PropTypes.string,
    vm: PropTypes.object // eslint-disable-line react/forbid-prop-types
};

const mapStateToProps = state => {
    const {connectionModal, device, programMode, vm} = state.scratchGui;
    return {
        canSwitchMode: Boolean(programMode && programMode.isSupportSwitchMode),
        deviceId: (device && device.deviceId) || null,
        isRealtimeMode: programMode ? programMode.isRealtimeMode : true,
        isRtl: state.locales.isRtl,
        peripheralName: (connectionModal && connectionModal.peripheralName) || null,
        vm
    };
};
const BoardMenu = connect(mapStateToProps, () => ({}))(BoardMenuBase);

/** The dot for the Settings button itself: the menu below it is closed most of the time. */
const FirmwareUpdateDotBase = ({peripheralName, vm}) => (useFirmwareUpdate(vm, peripheralName) ? <UpdateDot /> : null);
FirmwareUpdateDotBase.propTypes = {
    peripheralName: PropTypes.string,
    vm: PropTypes.object // eslint-disable-line react/forbid-prop-types
};
const FirmwareUpdateDot = connect(mapStateToProps, () => ({}))(FirmwareUpdateDotBase);

export {BoardMenu as default, FirmwareUpdateDot};
