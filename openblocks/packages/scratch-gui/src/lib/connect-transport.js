/**
 * OpenBlock / MakerBlocks: how the editor reaches a board, by USB cable, by Bluetooth or by Wi-Fi
 * (docs/design-connect-flow.md, decisions 35-46): which of the connection panel's cards can be used, and which way was
 * used last, kept per board in the browser's local storage.
 */
import {canReachBoards} from './makerblocks-browser';

const PREFIX = 'makerblocks.connect.';
const BRIDGE_KEY = `${PREFIX}bleBridge`;

/** The answers: by cable (Web Serial, or the WebUSB polyfill on Android), by Bluetooth or by Wi-Fi. */
const CONNECT_BY = Object.freeze({cable: 'cable', bluetooth: 'bluetooth', wifi: 'wifi'});

const browserNavigator = () => (typeof navigator === 'undefined' ? null : navigator);

const storage = () => {
    try {
        return typeof window === 'undefined' ? null : window.localStorage;
    } catch (error) {
        return null; // a sandboxed frame may refuse local storage
    }
};

const read = key => {
    const store = storage();
    try {
        return store ? store.getItem(key) : null;
    } catch (error) {
        return null;
    }
};

const write = (key, value) => {
    const store = storage();
    try {
        if (!store) return;
        if (value === null) store.removeItem(key);
        else store.setItem(key, value);
    } catch (error) {
        // Not kept: the dialog asks again next time.
    }
};

/**
 * @returns {boolean} whether the person said they use a Bluetooth bridge (Settings > Bluetooth bridge)
 */
const usesBluetoothBridge = () => read(BRIDGE_KEY) === 'true';

/**
 * @param {boolean} value - whether the person uses a Bluetooth bridge
 */
const setUsesBluetoothBridge = value => write(BRIDGE_KEY, value ? 'true' : null);

/**
 * The connection panel's cards: how each way to a board stands with this board in this browser.
 * @param {?object} manifest - the selected board's manifest; null while none is selected: any board may be meant
 * @param {object} [options] - where the answer comes from
 * @param {?object} [options.nav] - the browser's navigator
 * @param {boolean} [options.bridge] - the person uses a Bluetooth bridge
 * @returns {Array.<{kind: string, missing: ?string}>} CONNECT_BY values; `missing` null: it can be used, else what is
 * in the way: the `browser`, the `board`, or a Bluetooth `bridge` the person does not use
 */
const waysToConnect = (manifest, {nav = browserNavigator(), bridge = usesBluetoothBridge()} = {}) => {
    const features = (manifest && manifest.features) || [];
    const missing = {
        [CONNECT_BY.bluetooth]: () => {
            if (!nav || !('bluetooth' in nav)) return 'browser';
            if (!manifest || bridge || features.includes('ble-direct')) return null;
            // the bridge is wired to a serial port of the board: any board with firmware of ours has one
            return features.includes('wifi-direct') ? 'bridge' : 'board';
        },
        [CONNECT_BY.wifi]: () => {
            if (!canReachBoards(nav)) return 'browser';
            return !manifest || features.includes('wifi-direct') ? null : 'board';
        },
        [CONNECT_BY.cable]: () => (nav && ('serial' in nav || 'usb' in nav) ? null : 'browser')
    };
    return [CONNECT_BY.bluetooth, CONNECT_BY.wifi, CONNECT_BY.cable].map(kind => ({kind, missing: missing[kind]()}));
};

/**
 * What the Bluetooth card reaches.
 * @param {?object} manifest - the selected board's manifest, or null
 * @param {boolean} [bridge] - the person uses a Bluetooth bridge
 * @returns {string} `direct`: the board itself, `bridge`, or `both`
 */
const bluetoothReach = (manifest, bridge = usesBluetoothBridge()) => {
    const direct = !manifest || (manifest.features || []).includes('ble-direct');
    if (!direct) return 'bridge';
    return bridge ? 'both' : 'direct';
};

/**
 * How a connection reaches the board, as a card.
 * @param {?object} connection - device-link `describeConnection`
 * @returns {string} a CONNECT_BY value
 */
const wayOf = connection => {
    if (connection && connection.wifi) return CONNECT_BY.wifi;
    return connection && connection.bluetooth ? CONNECT_BY.bluetooth : CONNECT_BY.cable;
};

/**
 * The transport device-link opens for an answer. The cable is named outright, so a stored `makerblocks.transport`
 * override does not turn the "USB cable" answer into Bluetooth.
 * @param {?string} connectBy - a CONNECT_BY value, or null
 * @param {?object} [nav] - the browser's navigator
 * @returns {?string} `serial`, `usb`, `ble`, `wifi`, or null (device-link decides)
 */
const transportFor = (connectBy, nav = browserNavigator()) => {
    if (connectBy === CONNECT_BY.bluetooth) return 'ble';
    if (connectBy === CONNECT_BY.wifi) return 'wifi';
    if (connectBy === CONNECT_BY.cable) return nav && 'serial' in nav ? 'serial' : 'usb';
    return null;
};

/** Under what the last way is kept while no board is selected. */
const ANY_BOARD = 'any';

/**
 * How a board was connected last.
 * @param {?string} boardId - the manifest id; null while no board is selected
 * @returns {?string} a CONNECT_BY value, or null
 */
const lastWay = boardId => {
    const last = read(`${PREFIX}${boardId || ANY_BOARD}.last`);
    return Object.values(CONNECT_BY).includes(last) ? last : null;
};

/**
 * Keep how a board was connected, for the mark on that card.
 * @param {string} boardId - the manifest id
 * @param {string} connectBy - a CONNECT_BY value
 */
const rememberWay = (boardId, connectBy) => {
    write(`${PREFIX}${boardId}.last`, connectBy);
    write(`${PREFIX}${ANY_BOARD}.last`, connectBy);
};

/**
 * Whether a connection cannot install board software. A board reached over its own Bluetooth or Wi-Fi has no reset
 * lines and no bootloader to write to; it takes new software only when the one it runs can put it into its other slot
 * (`makerblocks_net`, with `makerblocks_update`) and says it has one (`ota` among its features: the C3 MiniTV has it
 * since API 1.10). A Bluetooth bridge drives the board's reset lines and can.
 * @param {?object} compatibility - the verdict: `connection` (device-link `describeConnection`), `modules`, `features`
 * @returns {boolean} true when installing needs the USB cable
 */
const needsCable = compatibility => {
    const connection = compatibility && compatibility.connection;
    const wireless = connection &&
        (connection.wifi || (connection.bluetooth && connection.bluetooth.via === 'direct'));
    if (!wireless) return false;
    const updates = compatibility.modules && compatibility.modules.makerblocks_net;
    return !(updates && (compatibility.features || []).includes('ota'));
};

export {
    CONNECT_BY,
    bluetoothReach,
    lastWay,
    needsCable,
    rememberWay,
    setUsesBluetoothBridge,
    transportFor,
    usesBluetoothBridge,
    wayOf,
    waysToConnect
};
