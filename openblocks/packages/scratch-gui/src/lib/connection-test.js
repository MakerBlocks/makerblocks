/**
 * OpenBlock / MakerBlocks: whether a board can be programmed without its cable, tried while it is connected: the board
 * joins the Wi-Fi network at once, without an upload, and this computer then looks for it there; or the browser
 * connects to it over Bluetooth beside the cable. Used after a firmware install and in the Board settings.
 */
import {savedBluetoothCodes} from './wifi-boards';
import {getDevicePeripheral} from './device-files';

// device-link is loaded on first use, as in the file manager
const lookForBoard = where => import('@makerblocks/device-link').then(link => link.lookForBoard(where));
const tryBluetooth = board => import('@makerblocks/device-link').then(link => link.testBluetooth(board));

/** A name needs a moment to spread on the network, and the browser may be asking the person for permission. */
const LOOKS = 3;
const LOOK_PAUSE_MS = 1000;

const connectionOf = vm => {
    const checker = vm && vm.runtime && vm.runtime.capabilities;
    return (checker && checker.compatibility && checker.compatibility.connection) || null;
};

/**
 * How the connected board is connected.
 * @param {object} vm - the VM
 * @returns {string} `cable`, `bluetooth` or `wifi`
 */
const connectedBy = vm => {
    const connection = connectionOf(vm);
    if (connection && connection.wifi) return 'wifi';
    return connection && connection.bluetooth ? 'bluetooth' : 'cable';
};

const settingOf = (vm, id) => {
    const {settings} = vm.boardSettings();
    const entry = settings.find(setting => setting.id === id);
    return entry ? entry.value : null;
};

/**
 * @param {object} vm - the VM
 * @returns {boolean} whether the selected board can be programmed over Wi-Fi
 */
const hasWifi = vm => Boolean(vm && vm.boardSettings) && settingOf(vm, 'ota-wifi') !== null;

/**
 * The network a test uses: the one in the Board settings, else the one the board has.
 * @param {object} vm - the VM
 * @returns {?{ssid: string, password: ?string}} null when there is none; `password` null: only the board knows it
 */
const networkInForce = vm => {
    if (!hasWifi(vm)) return null;
    if (settingOf(vm, 'ota-wifi') === 'on') {
        const ssid = settingOf(vm, 'ota-ssid');
        return ssid ? {ssid, password: settingOf(vm, 'ota-password') || ''} : null;
    }
    const link = vm.runtime.boardLink;
    return link && link.ssid ? {ssid: link.ssid, password: null} : null;
};

/**
 * Keep the network that worked in the Board settings, so that the next upload does not change it back.
 * @param {object} vm - the VM
 * @param {{ssid: string, password: ?string}} network - the network
 */
const keepNetwork = (vm, {ssid, password}) => {
    if (password !== null) {
        vm.setBoardSetting('ota-wifi', 'on');
        vm.setBoardSetting('ota-ssid', ssid);
        vm.setBoardSetting('ota-password', password);
    } else if (settingOf(vm, 'ota-wifi') === 'off') {
        vm.setBoardSetting('ota-wifi', 'keep');
    }
};

/**
 * Let the connected board join a network, and look for it there from this computer.
 * @param {object} vm - the VM
 * @param {string} deviceId - the selected device
 * @param {{ssid: string, password: ?string}} network - `networkInForce`, or what the person typed
 * @param {object} [options] - `onStage(stage)` with `board` and then `computer`; `look` and `sleep` for tests
 * @returns {Promise<{result: string, address: ?string, host: ?string, detail: ?string}>} `works`; `addressOnly`: this
 * computer finds the board by its address, not by its name; `unreachable`: only the board is on the network;
 * `notFound`, `password`, `noAnswer`, `busy`: it is not; `failed`: the board could not be asked
 */
const testWifi = async (vm, deviceId, network, options = {}) => {
    const {onStage = () => {}, look = lookForBoard,
        sleep = ms => new Promise(resolve => setTimeout(resolve, ms))} = options;
    onStage('board');
    let joined;
    try {
        joined = await getDevicePeripheral(vm, deviceId).testWifi(network);
    } catch (e) {
        return {result: 'failed', detail: (e && e.message) || String(e)};
    }
    if (joined.result !== 'joined') return joined;
    keepNetwork(vm, network);
    onStage('computer');
    const {address} = joined;
    const name = vm.runtime.boardLink ? vm.runtime.boardLink.name : null;
    const found = {address, host: name ? `${name}.local` : address};
    for (let i = 0; i < LOOKS; i++) {
        if (i) await sleep(LOOK_PAUSE_MS);
        const [byName, byAddress] = await Promise.all([name ? look({name}) : null, look({address})]);
        if (byName) return Object.assign({result: 'works'}, found);
        if (byAddress && i === LOOKS - 1) return Object.assign({result: 'addressOnly'}, found);
    }
    return Object.assign({result: 'unreachable'}, found);
};

/**
 * Connect to the board over Bluetooth, beside the cable. Call it from a click: the browser shows its list.
 * @param {object} vm - the VM
 * @param {function} [attempt] - device-link's `testBluetooth`, for tests
 * @returns {Promise<{result: string, detail: ?string}>} `works`, `cancelled`, `code`, `unsupported` or `failed`
 */
const testBluetooth = (vm, attempt = tryBluetooth) => {
    const {bluetoothName, code} = vm.runtime.boardLink;
    return attempt({name: bluetoothName, code: code || savedBluetoothCodes()[bluetoothName] || ''})
        .catch(e => ({result: 'failed', detail: (e && e.message) || String(e)}));
};

export {connectedBy, hasWifi, networkInForce, testBluetooth, testWifi};
