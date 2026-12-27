const SET_ID = 'scratch-gui/connection-modal/setId';
const SET_NAME = 'scratch-gui/connection-modal/setName';
const CLEAR_NAME = 'scratch-gui/connection-modal/clearName';
const SET_REALTIME_CONNECTION = 'scratch-gui/connection-modal/setRealtimeConnection';
const SET_CONNECTING = 'scratch-gui/connection-modal/setConnecting';
const SET_LIST_ALL = 'scratch-gui/connection-modal/setListAll';

const initialState = {
    extensionId: null,
    // OpenBlock/MakerBlocks: hardware device connection state
    peripheralName: null,
    // a board is being looked for, for the menu bar's icon
    isConnecting: false,
    realtimeConnection: false,
    isListAll: false
};

const reducer = function (state, action) {
    if (typeof state === 'undefined') state = initialState;
    switch (action.type) {
    case SET_ID:
        return Object.assign({}, state, {
            extensionId: action.extensionId
        });
    case SET_NAME:
        return Object.assign({}, state, {
            peripheralName: action.peripheralName
        });
    case CLEAR_NAME:
        return Object.assign({}, state, {
            peripheralName: null
        });
    case SET_REALTIME_CONNECTION:
        return Object.assign({}, state, {
            realtimeConnection: action.isConnected
        });
    case SET_CONNECTING:
        return Object.assign({}, state, {
            isConnecting: action.isConnecting
        });
    case SET_LIST_ALL:
        return Object.assign({}, state, {
            isListAll: action.isListAll
        });
    default:
        return state;
    }
};

const setConnectionModalExtensionId = function (extensionId) {
    return {
        type: SET_ID,
        extensionId: extensionId
    };
};

const setConnectionModalPeripheralName = function (peripheralName) {
    return {
        type: SET_NAME,
        peripheralName: peripheralName
    };
};

const clearConnectionModalPeripheralName = function () {
    return {
        type: CLEAR_NAME
    };
};

const setRealtimeConnection = function (isConnected) {
    return {
        type: SET_REALTIME_CONNECTION,
        isConnected: isConnected
    };
};

const setConnecting = function (isConnecting) {
    return {
        type: SET_CONNECTING,
        isConnecting: isConnecting
    };
};

const setListAll = function (isListAll) {
    return {
        type: SET_LIST_ALL,
        isListAll: isListAll
    };
};

export {
    reducer as default,
    initialState as connectionModalInitialState,
    setConnectionModalExtensionId,
    setConnectionModalPeripheralName,
    clearConnectionModalPeripheralName,
    setRealtimeConnection,
    setConnecting,
    setListAll
};
