/**
 * OpenBlock / MakerBlocks: the board in use and how it is connected, in words: the title of the connection window and
 * the tooltip of the menu bar's button.
 */
import {defineMessages} from 'react-intl';

const messages = defineMessages({
    none: {
        id: 'gui.connection.title.none',
        defaultMessage: 'No Selected Board',
        description: 'Title of the connection window while no board is selected'
    },
    offline: {
        id: 'gui.connection.title.offline',
        defaultMessage: '{board}: Offline',
        description: 'Title of the connection window: the selected board is not connected'
    },
    connectingCable: {
        id: 'gui.connection.title.connectingUsb',
        defaultMessage: '{board}: Connecting by USB…',
        description: 'Title of the connection window while the board is looked for on the USB cable'
    },
    connectingBluetooth: {
        id: 'gui.connection.title.connectingBluetooth',
        defaultMessage: '{board}: Connecting by Bluetooth…',
        description: 'Title of the connection window while the board is looked for over Bluetooth'
    },
    connectingWifi: {
        id: 'gui.connection.title.connectingWifi',
        defaultMessage: '{board}: Connecting by Wi-Fi…',
        description: 'Title of the connection window while the board is looked for over Wi-Fi'
    },
    installing: {
        id: 'gui.connection.title.installing',
        defaultMessage: '{board}: Installing…',
        description: 'Title of the connection window while firmware is installed on the board'
    },
    connectedCable: {
        id: 'gui.connection.title.connectedUsb',
        defaultMessage: '{board}: Connected by USB',
        description: 'Title of the connection window: the board is connected with the USB cable'
    },
    connectedBluetooth: {
        id: 'gui.connection.title.connectedBluetooth',
        defaultMessage: '{board}: Connected by Bluetooth',
        description: 'Title of the connection window: the board is connected over Bluetooth'
    },
    connectedWifi: {
        id: 'gui.connection.title.connectedWifi',
        defaultMessage: '{board}: Connected by Wi-Fi',
        description: 'Title of the connection window: the board is connected over Wi-Fi'
    },
    failedCable: {
        id: 'gui.connection.title.failedUsb',
        defaultMessage: '{board}: USB failed',
        description: 'Title of the connection window: connecting with the USB cable failed'
    },
    failedBluetooth: {
        id: 'gui.connection.title.failedBluetooth',
        defaultMessage: '{board}: Bluetooth failed',
        description: 'Title of the connection window: connecting over Bluetooth failed'
    },
    failedWifi: {
        id: 'gui.connection.title.failedWifi',
        defaultMessage: '{board}: Wi-Fi failed',
        description: 'Title of the connection window: connecting over Wi-Fi failed'
    }
});

const WAY = {cable: 'Cable', bluetooth: 'Bluetooth', wifi: 'Wifi'};

/**
 * @param {object} intl - react-intl's
 * @param {?string} board - the selected board's name
 * @param {string} [state] - offline | connecting | installing | connected | failed
 * @param {?string} [way] - CONNECT_BY, for connecting, connected and failed
 * @returns {string} the title
 */
const connectionTitle = (intl, board, state = 'offline', way = null) => {
    if (!board) return intl.formatMessage(messages.none);
    return intl.formatMessage(messages[`${state}${WAY[way] || ''}`] || messages[state] || messages.offline, {board});
};

export {connectionTitle as default};
