import classNames from 'classnames';
import PropTypes from 'prop-types';
import React from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';

import Divider from '../divider/divider.jsx';

import menuBarStyles from './menu-bar.css';
import styles from './device-menu.css';

import deviceIcon from './icon--device.svg';
import connectedIcon from './icon--connected.svg';
import unconnectedIcon from './icon--unconnected.svg';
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

/*
 * Menu-bar button showing the selected device (or "No device selected") that
 * opens the device library.
 * @param {object} props - see propTypes.
 * @returns {React.ReactElement} the button.
 */
const DeviceSelectorButton = ({deviceName, onOpenDeviceLibrary}) => (
    <button
        className={classNames(menuBarStyles.menuBarItem, menuBarStyles.hoverable, styles.deviceButton)}
        onClick={onOpenDeviceLibrary}
    >
        <img
            className={styles.deviceIcon}
            src={deviceIcon}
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

DeviceSelectorButton.propTypes = {
    deviceName: PropTypes.string,
    onOpenDeviceLibrary: PropTypes.func
};

/*
 * Menu-bar button showing the peripheral connection state that opens the
 * connection modal.
 * @param {object} props - see propTypes.
 * @returns {React.ReactElement} the button.
 */
const ConnectionStatusButton = ({peripheralName, onOpenConnectionModal}) => (
    <button
        className={classNames(menuBarStyles.menuBarItem, menuBarStyles.hoverable, styles.connectionButton)}
        data-connected={peripheralName ? 'true' : 'false'}
        data-testid="connection-status"
        onClick={onOpenConnectionModal}
    >
        {peripheralName ? (
            <React.Fragment>
                <img
                    className={styles.connectedIcon}
                    src={connectedIcon}
                />
                <span className={styles.label}>{peripheralName}</span>
            </React.Fragment>
        ) : (
            <React.Fragment>
                <img
                    className={styles.unconnectedIcon}
                    src={unconnectedIcon}
                />
                <span className={styles.label}>
                    {/* OpenBlock / MakerBlocks: the editor works offline until this button connects a board */}
                    <FormattedMessage
                        defaultMessage="Offline · Connect"
                        description="Menu bar button while no board is connected; it opens the connection dialog"
                        id="gui.menuBar.offlineConnect"
                    />
                </span>
            </React.Fragment>
        )}
    </button>
);

ConnectionStatusButton.propTypes = {
    onOpenConnectionModal: PropTypes.func,
    peripheralName: PropTypes.string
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
 * The OpenBlock hardware controls for the menu bar: device selector, connection status and, in upload mode, the
 * code button. Purely presentational; the menu bar supplies state and callbacks. The program mode is under
 * Settings > Board settings (board-menu.jsx).
 * @param {object} props - see propTypes.
 * @returns {React.ReactElement} the controls.
 */
const DeviceMenu = ({
    deviceName,
    isCodePanelVisible,
    isRealtimeMode,
    onOpenConnectionModal,
    onOpenDeviceLibrary,
    onToggleCodePanel,
    peripheralName
}) => (
    <React.Fragment>
        <Divider className={classNames(menuBarStyles.divider)} />
        <DeviceSelectorButton
            deviceName={deviceName}
            onOpenDeviceLibrary={onOpenDeviceLibrary}
        />
        <Divider className={classNames(menuBarStyles.divider)} />
        <ConnectionStatusButton
            peripheralName={peripheralName}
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
    isRealtimeMode: PropTypes.bool,
    onOpenConnectionModal: PropTypes.func,
    onOpenDeviceLibrary: PropTypes.func,
    onToggleCodePanel: PropTypes.func,
    peripheralName: PropTypes.string
};

export {
    DeviceMenu as default,
    DeviceSelectorButton,
    CodePanelButton,
    ConnectionStatusButton
};
