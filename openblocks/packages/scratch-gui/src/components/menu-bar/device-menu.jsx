import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';

import Divider from '../divider/divider.jsx';

import connectionTitle from '../../lib/connection-title';
import {wayOf} from '../../lib/connect-transport';
import {useCapabilities} from '../../lib/makerblocks-capabilities';

import menuBarStyles from './menu-bar.css';
import styles from './device-menu.css';

import deviceIcon from './icon--device.svg';
import connectedIcon from './icon--connected.svg';
import unconnectedIcon from './icon--unconnected.svg';
import bluetoothIcon from './icon--bluetooth.svg';
import wifiIcon from './icon--wifi.svg';
import codeIcon from './icon--code.svg';

const messages = defineMessages({
    showCode: {
        id: 'gui.makerblocks.code.showPanel',
        defaultMessage: 'Show the code and the console',
        description: 'Menu bar button (upload mode) that shows the Python code panel and the board console'
    },
    hideCode: {
        id: 'gui.makerblocks.code.hidePanel',
        defaultMessage: 'Hide the code and the console',
        description: 'Menu bar button (upload mode) that hides the Python code panel and the board console'
    }
});

const WAY_ICON = {cable: connectedIcon, bluetooth: bluetoothIcon, wifi: wifiIcon};

/**
 * MakerBlocks: the button for the board and its connection (docs/design-connect-flow.md decision 40): how the board is
 * connected as an icon, and the board's name; a click opens the connection panel. Without a board, a chip and "No
 * device selected".
 * @param {object} props - `vm`, `deviceName` (the selected board), `peripheralName` (null while offline),
 * `isConnecting` (a board is being looked for), `onOpenConnectionModal`
 * @returns {React.ReactElement} the button.
 */
const BoardButton = ({deviceName, isConnecting, onOpenConnectionModal, peripheralName, vm}) => {
    const intl = useIntl();
    const {compatibility} = useCapabilities(vm);
    const way = peripheralName ? wayOf(compatibility && compatibility.connection) : null;
    let state = 'offline';
    if (way) state = 'connected';
    else if (isConnecting) state = 'connecting';
    let icon = way ? WAY_ICON[way] : unconnectedIcon;
    if (!deviceName) icon = deviceIcon;
    return (
        <button
            className={classNames(menuBarStyles.menuBarItem, menuBarStyles.hoverable, styles.boardButton)}
            data-connected={way ? 'true' : 'false'}
            data-state={deviceName ? way || state : 'none'}
            data-testid="connection-status"
            title={connectionTitle(intl, deviceName, state, way)}
            onClick={onOpenConnectionModal}
        >
            <img
                alt=""
                className={classNames(styles.boardIcon, {[styles.boardIconConnecting]: state === 'connecting'})}
                draggable={false}
                src={icon}
            />
            <span className={styles.label}>
                {deviceName ? deviceName : (
                    <FormattedMessage
                        defaultMessage="No device selected"
                        description="Text for menubar no device select button"
                        id="gui.menuBar.noDeviceSelected"
                    />
                )}
            </span>
        </button>
    );
};

BoardButton.propTypes = {
    deviceName: PropTypes.string,
    isConnecting: PropTypes.bool,
    onOpenConnectionModal: PropTypes.func,
    peripheralName: PropTypes.string,
    vm: PropTypes.object
};

/*
 * MakerBlocks: the button next to the connection that shows or hides the code panel (the Python code
 * and the board's console) in upload mode.
 * @param {object} props - see propTypes.
 * @returns {React.ReactElement} the button.
 */
const CodePanelButton = ({isCodePanelVisible, onToggleCodePanel}) => {
    const intl = useIntl();
    const label = intl.formatMessage(isCodePanelVisible ? messages.hideCode : messages.showCode);
    return (
        <button
            className={classNames(menuBarStyles.menuBarItem, menuBarStyles.hoverable, styles.codePanelButton, {
                [menuBarStyles.active]: isCodePanelVisible
            })}
            aria-label={label}
            aria-pressed={isCodePanelVisible}
            data-testid="code-panel-button"
            title={label}
            onClick={onToggleCodePanel}
        >
            <img
                alt=""
                className={styles.codePanelIcon}
                draggable={false}
                src={codeIcon}
            />
        </button>
    );
};

CodePanelButton.propTypes = {
    isCodePanelVisible: PropTypes.bool,
    onToggleCodePanel: PropTypes.func
};

/*
 * The hardware controls for the menu bar: the board with its connection and, in upload mode, the code button. Purely
 * presentational; the menu bar supplies state and callbacks. The program mode is under Settings > Board settings
 * (board-menu.jsx).
 * @param {object} props - see propTypes.
 * @returns {React.ReactElement} the controls.
 */
const DeviceMenu = ({
    deviceName,
    isCodePanelVisible,
    isConnecting,
    isRealtimeMode,
    onOpenConnectionModal,
    onToggleCodePanel,
    peripheralName,
    vm
}) => (
    <React.Fragment>
        <Divider className={classNames(menuBarStyles.divider)} />
        <BoardButton
            deviceName={deviceName}
            isConnecting={isConnecting}
            peripheralName={peripheralName}
            vm={vm}
            onOpenConnectionModal={onOpenConnectionModal}
        />
        <Divider className={classNames(menuBarStyles.divider)} />
        {isRealtimeMode === false && onToggleCodePanel ? (
            <CodePanelButton
                isCodePanelVisible={isCodePanelVisible}
                onToggleCodePanel={onToggleCodePanel}
            />
        ) : null}
    </React.Fragment>
);

DeviceMenu.propTypes = {
    deviceName: PropTypes.string,
    isCodePanelVisible: PropTypes.bool,
    isConnecting: PropTypes.bool,
    isRealtimeMode: PropTypes.bool,
    onOpenConnectionModal: PropTypes.func,
    onToggleCodePanel: PropTypes.func,
    peripheralName: PropTypes.string,
    vm: PropTypes.object
};

export {
    DeviceMenu as default,
    BoardButton,
    CodePanelButton
};
