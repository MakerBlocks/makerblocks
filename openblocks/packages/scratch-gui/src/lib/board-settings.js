/**
 * OpenBlock / MakerBlocks: the Board settings dialog's side of the board settings (`manifest.settings`, the micro:bit's
 * Bluetooth security). The VM keeps the values and works out the one in force (`vm.boardSettings()`); this module
 * turns that into what the dialog shows, says whether the selected board has settings (the Settings menu offers the
 * dialog only then) and opens the dialog. What the person chooses there is a draft until it is saved
 * (`vm.saveBoardSettings`): setting id -> value, or null for back to the default.
 */
import {useEffect, useMemo, useState} from 'react';

import {reachWith} from './board-link';
import {connectedBy} from './connection-test';

const OPEN_EVENT = 'makerblocks-open-board-settings';

// What changes the board, the settings in force or what the connected board can apply.
const EVENTS = ['BOARD_SETTINGS_CHANGED', 'PACK_ADDED', 'PACK_REMOVED', 'BOARD_COMPATIBILITY', 'BOARD_LINK',
    'PERIPHERAL_CONNECTED', 'PERIPHERAL_DISCONNECTED', 'DEVICE_EXTENSION_ADDED', 'DEVICE_EXTENSION_REMOVED'];

/**
 * Whether a board of the registry declares settings.
 * @param {object} vm - the VM
 * @param {?string} deviceId - the selected device
 * @returns {boolean} true when the dialog has something to show
 */
const hasBoardSettings = (vm, deviceId) => {
    const boards = vm && vm.runtime && vm.runtime.boards;
    const board = boards && deviceId ? boards.get(vm.runtime.analysisRealDeviceId(deviceId)) : null;
    return Boolean(board && board.manifest.settings && board.manifest.settings.length);
};

/**
 * Where a value came from, as the dialog says it.
 * @param {string} source - `default`, `user`, `board` or `extension:<pack id>`
 * @param {object} vm - the VM, for the extension's name
 * @returns {{kind: string, name: ?string}} `default`, `user`, `board` or `extension` with the pack's name
 */
const sourceOf = (source, vm) => {
    if (source === 'default' || source === 'user' || source === 'board') return {kind: source, name: null};
    const id = source.replace(/^extension:/, '');
    const entry = vm.runtime.packs && vm.runtime.packs.get(id);
    return {kind: 'extension', name: entry && entry.pack ? entry.pack.name : id};
};

/** The setting that takes the connection away when it is switched off, by how the board is connected. */
const SWITCH_OF = {wifi: 'ota-wifi', bluetooth: 'ota-bluetooth'};

/**
 * What the Board settings dialog shows for the selected board.
 * @param {object} vm - the VM
 * @param {object} [draft] - what the person chose and has not saved
 * @returns {?object} `{boardName, connected, settings}`, or null when the board has no settings. Each setting:
 * `{id, label, description, value, isDefault, source: {kind, name}, options: [{value, label, description}], raw:
 * the raw names and values of the option in force, module, firmwareMissing, notices}`; a notice is
 * `{kind, names, value, values}` with the extensions' names. For a setting the board keeps, `known`: whether the
 * connected one says what it has, and `button`: what can be done with it beside choosing, `{value, label, chosen}`, or
 * null; `locked`: the network cannot be changed over itself; `scans`: the board can look for the networks to choose
 * from. `reach`: where the board is found without its cable with these settings (lib/board-link.js), or null.
 * `changed`: the part of the draft that differs from what is in force; `onBoard`: whether saving it writes to the board
 * and restarts it; `cuts`: `wifi` or `bluetooth` when that ends the connection in use; `noNetwork`: Wi-Fi is switched
 * on without the name of a network
 */
const boardSettingsView = (vm, draft = {}) => {
    if (!vm || typeof vm.boardSettings !== 'function') return null;
    const {board, settings, notices} = vm.boardSettings(draft);
    if (!board || !settings.length) return null;
    const saved = new Map(vm.boardSettings().settings.map(entry => [entry.id, entry]));
    const isChanged = ({id, value, source, active}) => {
        const before = saved.get(id);
        return id in draft && active &&
            (value !== before.value || (draft[id] === null && source !== before.source));
    };
    const changed = Object.fromEntries(settings.filter(isChanged).map(({id}) => [id, draft[id]]));
    const valueOf = id => (settings.find(entry => entry.id === id) || {value: null}).value;
    const checker = vm.runtime.capabilities;
    const compatibility = checker && checker.compatibility;
    const connected = compatibility && compatibility.boardId === board.id ? compatibility : null;
    const nameOf = source => (source === 'user' ? null : sourceOf(source, vm).name);
    const link = connected ? vm.runtime.boardLink || null : null;
    const by = connectedBy(vm);
    const kept = new Set(settings.filter(({setting}) => setting.scope).map(({id}) => id));
    return {
        changed,
        onBoard: Boolean(link) && Object.keys(changed).some(id => kept.has(id)),
        cuts: link && changed[SWITCH_OF[by]] === 'off' ? by : null,
        noNetwork: Boolean(link) && ('ota-wifi' in changed || 'ota-ssid' in changed) &&
            valueOf('ota-wifi') === 'on' && !valueOf('ota-ssid'),
        boardName: board.manifest.name,
        deviceId: board.deviceId,
        connected: Boolean(connected),
        reach: reachWith(settings, link, Boolean(connected), board.manifest.connection.updateButton),
        settings: settings.filter(entry => entry.active !== false).map(entry => {
            const {setting} = entry;
            const module = setting.requires ? setting.requires.module : null;
            const option = setting.options.find(item => item.value === entry.value);
            const button = setting.options.find(item => item.buttonOf);
            const offered = button && entry.known && saved.get(entry.id).value === button.buttonOf &&
                (option === button || entry.value === button.buttonOf);
            return {
                id: entry.id,
                type: setting.type,
                scope: setting.scope || null,
                secret: Boolean(setting.secret),
                label: setting.label,
                description: setting.description || null,
                value: (option && option.buttonOf) || entry.value,
                known: entry.known,
                changed: entry.id in changed,
                locked: by === 'wifi' && Boolean(link) && setting.scope === 'computer',
                scans: by === 'cable' && Boolean(link) && setting.reads === 'ssid',
                button: offered ? {
                    value: button.value,
                    label: button.label,
                    description: button.description || null,
                    chosen: option === button
                } : null,
                isDefault: entry.isDefault,
                source: sourceOf(entry.source, vm),
                options: setting.options.filter(item => !item.buttonOf).map(item => ({
                    value: item.value,
                    label: item.label,
                    description: item.description || null,
                    isDefault: !setting.scope && item.value === setting.default
                })),
                raw: (option && option.raw) || [],
                module,
                firmwareMissing: Boolean(module && connected && connected.modules &&
                    connected.modules[module] === false) || Boolean(link && setting.scope === 'board' && !entry.known),
                notices: notices.filter(notice => notice.setting === entry.id).map(notice => ({
                    kind: notice.kind,
                    names: notice.sources.map(nameOf),
                    value: notice.value,
                    values: notice.values || null
                }))
            };
        })
    };
};

/**
 * React hook: the dialog's view, again on every change and whenever `open` changes.
 * @param {object} vm - the VM
 * @param {boolean} open - whether the dialog is open
 * @param {object} draft - what the person chose and has not saved
 * @returns {?object} `boardSettingsView`, null while the dialog is closed
 */
const useBoardSettings = (vm, open, draft) => {
    const [change, setChange] = useState(0);
    useEffect(() => {
        if (!vm || typeof vm.on !== 'function') return;
        const update = () => setChange(count => count + 1);
        update();
        EVENTS.forEach(event => vm.on(event, update));
        return () => EVENTS.forEach(event => vm.removeListener(event, update));
    }, [vm, open]);
    // worked out while rendering: a radio button shows a choice in the same moment
    return useMemo(() => (open ? boardSettingsView(vm, draft) : null), [vm, open, draft, change]);
};

const COMPUTER_KEY = 'makerblocks.computerSettings';

/**
 * Give the VM the settings this browser keeps for every project and board (`scope: 'computer'`: the Wi-Fi network for
 * programming a board) and keep them when they change.
 * @param {object} vm - the VM
 * @returns {function} stop keeping them
 */
const keepComputerSettings = vm => {
    let kept = {};
    try {
        const saved = JSON.parse(window.localStorage.getItem(COMPUTER_KEY));
        if (saved && typeof saved === 'object' && !Array.isArray(saved)) {
            kept = Object.fromEntries(Object.entries(saved).filter(([, value]) => typeof value === 'string'));
        }
    } catch (e) {
        // nothing kept
    }
    vm.setComputerSettings(kept);
    const store = settings => {
        try {
            window.localStorage.setItem(COMPUTER_KEY, JSON.stringify(settings));
        } catch (e) {
            // they hold until the page is closed
        }
    };
    vm.on('COMPUTER_SETTINGS_CHANGED', store);
    return () => vm.removeListener('COMPUTER_SETTINGS_CHANGED', store);
};

/** Open the Board settings dialog (the Settings menu's item). */
const openBoardSettings = () => window.dispatchEvent(new CustomEvent(OPEN_EVENT));

/**
 * Listen for `openBoardSettings()`.
 * @param {function} handler - called when the dialog is asked for
 * @returns {function} stop listening
 */
const onOpenBoardSettings = handler => {
    window.addEventListener(OPEN_EVENT, handler);
    return () => window.removeEventListener(OPEN_EVENT, handler);
};

export {
    boardSettingsView,
    hasBoardSettings,
    keepComputerSettings,
    onOpenBoardSettings,
    openBoardSettings,
    useBoardSettings
};
