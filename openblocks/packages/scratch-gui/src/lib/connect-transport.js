/**
 * OpenBlock / MakerBlocks: how the connect dialog reaches a board, by USB cable, by Bluetooth or by Wi-Fi
 * (docs/design-connect-flow.md, decisions 35-39; mock-up approved on 2026-12-16).
 *
 * The dialog asks only when the answer matters: the browser has a cable route and Bluetooth, and the board can be
 * reached over Bluetooth (its manifest has `ble-direct`, or the person said they use a Bluetooth bridge); or a board
 * that is reached by cable or Wi-Fi has been on Wi-Fi before ("Connect another way" gets there the first time). What
 * was chosen is remembered per board, in the browser's local storage; where that is not available the dialog asks
 * each time.
 */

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
 * The ways this browser can reach a board.
 * @param {?object} manifest - the selected board's manifest
 * @param {object} [options] - where the answer comes from
 * @param {?object} [options.nav] - the browser's navigator
 * @param {boolean} [options.bridge] - the person uses a Bluetooth bridge
 * @returns {Array.<string>} CONNECT_BY values, the cable first
 */
const waysToConnect = (manifest, {nav = browserNavigator(), bridge = usesBluetoothBridge()} = {}) => {
    if (!nav || !manifest) return [];
    const features = manifest.features || [];
    const ways = [];
    if ('serial' in nav || 'usb' in nav) ways.push(CONNECT_BY.cable);
    if ('bluetooth' in nav && (features.includes('ble-direct') || bridge)) ways.push(CONNECT_BY.bluetooth);
    if (features.includes('wifi-direct')) ways.push(CONNECT_BY.wifi);
    return ways;
};

/**
 * Whether the connect dialog asks how the board is connected.
 * @param {?object} manifest - the selected board's manifest
 * @param {object} [options] - `waysToConnect`'s
 * @returns {boolean} true when there is more than one way
 */
const offersTransportChoice = (manifest, options) => waysToConnect(manifest, options).length > 1;

/**
 * Whether the dialog starts with that question, or with the cable and "Connect another way" beside it.
 * @param {?object} choice - `ways`, `last` and `remember`; null when there is one way only
 * @param {boolean} knownOnWifi - the editor knows such a board on Wi-Fi (lib/wifi-boards.js)
 * @returns {boolean} true when it asks
 */
const asksFirst = (choice, knownOnWifi) => {
    if (!choice || (choice.remember && choice.last)) return false;
    return choice.ways.includes(CONNECT_BY.bluetooth) || knownOnWifi || choice.last === CONNECT_BY.wifi;
};

/**
 * The transport device-link opens for an answer. The cable is named outright, so a stored `makerblocks.transport`
 * override does not turn the "USB cable" answer into Bluetooth.
 * @param {?string} connectBy - a CONNECT_BY value, or null (the dialog did not ask)
 * @param {?object} [nav] - the browser's navigator
 * @returns {?string} `serial`, `usb`, `ble`, `wifi`, or null (device-link decides)
 */
const transportFor = (connectBy, nav = browserNavigator()) => {
    if (connectBy === CONNECT_BY.bluetooth) return 'ble';
    if (connectBy === CONNECT_BY.wifi) return 'wifi';
    if (connectBy === CONNECT_BY.cable) return nav && 'serial' in nav ? 'serial' : 'usb';
    return null;
};

/**
 * What was chosen last for a board, and whether to use it without asking.
 * @param {string} boardId - the manifest id
 * @returns {{last: ?string, remember: boolean}} the last answer and the remember choice
 */
const rememberedChoice = boardId => {
    const last = read(`${PREFIX}${boardId}.last`);
    return {
        last: Object.values(CONNECT_BY).includes(last) ? last : null,
        remember: read(`${PREFIX}${boardId}.remember`) === 'true'
    };
};

/**
 * Keep an answer for a board.
 * @param {string} boardId - the manifest id
 * @param {string} connectBy - a CONNECT_BY value
 * @param {boolean} remember - use it next time without asking
 */
const rememberChoice = (boardId, connectBy, remember) => {
    write(`${PREFIX}${boardId}.last`, connectBy);
    write(`${PREFIX}${boardId}.remember`, remember ? 'true' : null);
};

/**
 * Ask again next time (the dialog's "Connect another way").
 * @param {string} boardId - the manifest id
 */
const forgetChoice = boardId => write(`${PREFIX}${boardId}.remember`, null);

/**
 * Whether a connection cannot install board software. A board reached over its own Bluetooth or Wi-Fi has no reset
 * lines and no bootloader to write to; it takes new software only when the one it runs can put it into its other slot
 * (`makerblocks_net`, with `makerblocks_update`) and the board has one (the manifest's `ota`). A Bluetooth bridge
 * drives the board's reset lines and can.
 * @param {?object} compatibility - the verdict: `connection` (device-link `describeConnection`) and `modules`
 * @param {?object} [manifest] - the selected board's manifest
 * @returns {boolean} true when installing needs the USB cable
 */
const needsCable = (compatibility, manifest) => {
    const connection = compatibility && compatibility.connection;
    const wireless = connection &&
        (connection.wifi || (connection.bluetooth && connection.bluetooth.via === 'direct'));
    if (!wireless) return false;
    const updates = compatibility.modules && compatibility.modules.makerblocks_net;
    return !(updates && manifest && (manifest.features || []).includes('ota'));
};

export {
    CONNECT_BY,
    asksFirst,
    forgetChoice,
    needsCable,
    offersTransportChoice,
    rememberChoice,
    rememberedChoice,
    setUsesBluetoothBridge,
    transportFor,
    usesBluetoothBridge,
    waysToConnect
};
