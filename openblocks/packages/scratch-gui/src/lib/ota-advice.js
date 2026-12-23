/**
 * OpenBlock / MakerBlocks: blocks that get in the way of programming the board without its cable (Board settings,
 * `ota-wifi` and `ota-bluetooth`): a note in the block's tooltip, and a toast when the block arrives or its network is
 * changed to another one.
 */
import {setBlockNote} from './makerblocks-block-notes';
import {announcePinAdvice} from './makerblocks-toast';

const OTHER_NETWORK = 'The editor programs this board over another Wi-Fi network (Board settings). Once this block ' +
    'runs, the board leaves that network and the editor may no longer find it: then use the USB cable, or update ' +
    'mode (hold BOOT for 3 seconds after the board started).';
const CHANNEL = 'This board also joins a Wi-Fi network for programming without the cable (Board settings). Wireless ' +
    'messages then use that network\'s channel: boards on another channel do not hear them.';
const TAKES_BLUETOOTH = 'This block\'s extension uses Bluetooth itself. While it runs, the editor may not find the ' +
    'board over Bluetooth: use the USB cable, Wi-Fi, or update mode (hold BOOT for 3 seconds after the board ' +
    'started).';
const ONE_RADIO = 'This board has memory for Wi-Fi or for Bluetooth, not for both. A program with this block ' +
    'restarts the board without Wi-Fi, and the editor cannot reach it over Wi-Fi: use the USB cable, or update mode ' +
    '(hold BOOT for 3 seconds after the board started).';
const ONE_RADIO_EXTENSION = 'This board has memory for Wi-Fi or for Bluetooth, not for both, and this block\'s ' +
    'extension uses Bluetooth itself. Switch programming over Wi-Fi off in the Board settings, or the board stops ' +
    'when the program runs.';

/**
 * What the board settings say about programming without the cable.
 * @param {object} vm - the VM
 * @returns {{wifi: boolean, ssid: string, bluetooth: boolean, oneRadio: boolean, boardId: ?string}} the connected
 * board's settings, or what this browser knows of boards: one that has a network for them programs them over Wi-Fi;
 * `oneRadio` for a board that is programmed over Wi-Fi only, since it has no memory for Bluetooth beside it
 */
const otaSettings = vm => {
    const {board, settings} = typeof vm.boardSettings === 'function' ? vm.boardSettings() : {board: null, settings: []};
    const settingOf = id => settings.find(entry => entry.id === id) || {value: null, known: false};
    const wifi = settingOf('ota-wifi');
    const ssid = settingOf('ota-ssid').value || '';
    const has = feature => Boolean(board && (board.manifest.features || []).includes(feature));
    const direct = has('ble-direct');
    return {
        boardId: board ? board.id : null,
        wifi: wifi.known ? wifi.value === 'on' : Boolean(ssid),
        ssid,
        bluetooth: direct && settingOf('ota-bluetooth').value !== 'off',
        oneRadio: has('wifi-direct') && !direct
    };
};

/**
 * The packs whose driver takes the board's Bluetooth for itself: Python that uses the `bluetooth` module. MakeCode's
 * UART service shares it with the editor's link (makerblocks_gatt.py) and is not among them.
 * @param {object} vm - the VM
 * @param {?string} boardId - the board
 * @returns {Array.<string>} the packs' ids
 */
const bluetoothPacks = (vm, boardId) => {
    const packs = vm.runtime && vm.runtime.packs;
    if (!packs || !packs.forBoard || !boardId) return [];
    return packs.forBoard(boardId)
        .filter(entry => /(^|\n)\s*(import|from) (bluetooth|aioble)\b/.test(
            (packs.driverFor && packs.driverFor(entry, boardId)) || ''))
        .map(entry => entry.id);
};

/**
 * What a block is told about programming without the cable.
 * @param {object} block - a Blockly block
 * @param {object} ota - `otaSettings`
 * @param {Array.<string>} packs - `bluetoothPacks`
 * @returns {?string} the advice, or null
 */
const otaAdvice = (block, ota, packs) => {
    const {type} = block;
    if (ota.wifi && /_network_join$/.test(type)) {
        const input = block.getInputTargetBlock && block.getInputTargetBlock('SSID');
        const typed = input && input.isShadow() ? input.getFieldValue('TEXT') : null;
        // a name worked out while the program runs cannot be compared here
        return typed !== null && typed !== ota.ssid ? OTHER_NETWORK : null;
    }
    if (ota.wifi && /_(open|set)WirelessCommunication(Channel)?$/.test(type)) return CHANNEL;
    const ofPack = id => type.startsWith(`${id}_`) || type.includes(`_${id}_`);
    if (ota.wifi && ota.oneRadio) {
        if (/_messages_/.test(type) && block.getFieldValue('BY') === 'bluetooth') return ONE_RADIO;
        if (packs.some(ofPack)) return ONE_RADIO_EXTENSION;
    }
    if (ota.bluetooth && packs.some(ofPack)) return TAKES_BLUETOOTH;
    return null;
};

/**
 * Keep the advice of a workspace current.
 * @param {object} ScratchBlocks - scratch-blocks module
 * @param {object} workspace - the main workspace
 * @param {object} vm - the VM
 * @param {function} [announce] - shows a toast (tests)
 * @returns {function} detach
 */
const installOtaAdvice = (ScratchBlocks, workspace, vm, announce = announcePinAdvice) => {
    if (!workspace || !vm || !vm.runtime) return () => {};
    let scheduled = null;
    let quiet = true; // a project that opens says it in the tooltips only
    const told = new Map(); // block id -> the advice it had
    const recompute = () => {
        scheduled = null;
        const ota = otaSettings(vm);
        const packs = bluetoothPacks(vm, ota.boardId);
        const say = vm.runtime.sayText || (text => text);
        const now = new Map();
        workspace.getAllBlocks(false).forEach(block => {
            if (block.isInsertionMarker && block.isInsertionMarker()) return;
            const advice = otaAdvice(block, ota, packs);
            setBlockNote(block, 'ota', advice ? `⚠ ${say(advice)}` : null);
            if (!advice) return;
            now.set(block.id, advice);
            if (!quiet && told.get(block.id) !== advice) announce({level: 'warning', texts: [say(advice)]});
        });
        told.clear();
        now.forEach((advice, id) => told.set(id, advice));
        quiet = false;
    };
    const schedule = () => {
        if (!scheduled) scheduled = setTimeout(recompute, 0);
    };
    const listener = event => {
        const {UI, FINISHED_LOADING} = ScratchBlocks.Events;
        if (event.type === FINISHED_LOADING) quiet = true;
        // while a block is dragged or its text is typed there is nothing to say yet
        if (event.type !== UI && !(workspace.isDragging && workspace.isDragging())) schedule();
    };
    workspace.addChangeListener(listener);
    const events = ['BOARD_SETTINGS_CHANGED', 'BOARD_LINK', 'PACK_ADDED', 'PACK_REMOVED'];
    events.forEach(name => vm.on(name, schedule));
    schedule();
    return () => {
        workspace.removeChangeListener(listener);
        events.forEach(name => vm.removeListener(name, schedule));
        if (scheduled) clearTimeout(scheduled);
    };
};

export {bluetoothPacks, installOtaAdvice, otaAdvice, otaSettings};
