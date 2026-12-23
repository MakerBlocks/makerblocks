/**
 * OpenBlock / MakerBlocks: the boards this browser has met, for the Wi-Fi step of the connect dialog. A page cannot
 * look for them, so each is remembered when it says its name, address and code: after a firmware install and whenever
 * it is connected (the VM's `BOARD_LINK`). Kept in local storage and not in a cookie: a cookie would send the names and
 * codes to the web server.
 */
import {useEffect, useState} from 'react';

// device-link is loaded on first use, as in the file manager
const lookForBoard = where => import('@makerblocks/device-link').then(link => link.lookForBoard(where));

const KEY = 'makerblocks.wifiBoards';
const MOST = 20;

/**
 * @returns {Array.<{name: ?string, address: ?string, code: string, boardId: ?string, wifi: ?boolean}>} the boards, the
 * last used first; `wifi` false: programming over Wi-Fi was off when the board was last met
 */
const savedBoards = () => {
    try {
        const list = JSON.parse(window.localStorage.getItem(KEY));
        return Array.isArray(list) ? list.filter(entry => entry && (entry.name || entry.address)) : [];
    } catch (e) {
        return [];
    }
};

const store = list => {
    try {
        window.localStorage.setItem(KEY, JSON.stringify(list.slice(0, MOST)));
    } catch (e) {
        // not kept: the person types it in again
    }
};

const same = (a, b) => (a.name && b.name ? a.name === b.name : Boolean(a.address) && a.address === b.address);

/**
 * Remember a board, or what changed about it; it becomes the first.
 * @param {object} board - `{name, address, code, boardId, wifi}`
 */
const saveBoard = board => {
    const list = savedBoards();
    const known = list.find(entry => same(entry, board)) || {};
    const given = Object.fromEntries(Object.entries(board).filter(([, value]) => value || value === false));
    store([Object.assign({}, known, given), ...list.filter(entry => entry !== known)]);
};

/**
 * Forget a board.
 * @param {object} board - an entry of `savedBoards()`
 */
const forgetBoard = board => store(savedBoards().filter(entry => !same(entry, board)));

/**
 * @param {string} boardId - a board's manifest id
 * @returns {boolean} whether the editor knows a board of this kind that takes programs over Wi-Fi
 */
const knownOnWifi = boardId => savedBoards()
    .some(entry => entry.wifi !== false && (!entry.boardId || entry.boardId === boardId));

const CODES_KEY = 'makerblocks.bluetoothCodes';

/**
 * @returns {object} the codes of the boards this browser met, by their Bluetooth names: in the browser's own list of
 * Bluetooth devices the person picks the board, so the page only learns its name
 */
const savedBluetoothCodes = () => {
    try {
        const codes = JSON.parse(window.localStorage.getItem(CODES_KEY));
        return codes && typeof codes === 'object' && !Array.isArray(codes) ? codes : {};
    } catch (e) {
        return {};
    }
};

const saveBluetoothCode = (name, code) => {
    const others = Object.entries(savedBluetoothCodes()).filter(([known]) => known !== name);
    try {
        window.localStorage.setItem(CODES_KEY,
            JSON.stringify(Object.fromEntries([[name, code], ...others].slice(0, MOST))));
    } catch (e) {
        // not kept: the person types it in again
    }
};

/**
 * Keep the list up to date with what connected boards say.
 * @param {object} vm - the VM
 * @returns {function} stop
 */
const followBoards = vm => {
    const update = link => {
        if (!link || !link.name) return;
        if (link.bluetoothName && link.code) saveBluetoothCode(link.bluetoothName, link.code);
        const boards = vm.runtime.boards;
        const board = boards && boards.get && link.deviceId ?
            boards.get(vm.runtime.analysisRealDeviceId(link.deviceId)) : null;
        saveBoard({
            name: link.name,
            address: link.address,
            code: link.code,
            boardId: board && board.id,
            wifi: Boolean(link.wifi)
        });
    };
    vm.runtime.on('BOARD_LINK', update);
    return () => vm.runtime.removeListener('BOARD_LINK', update);
};

/**
 * React hook: the saved boards of a kind, each with whether it answers now (`online`: true, false, or null while it is
 * asked).
 * @param {?string} boardId - the selected board
 * @param {function} [look] - device-link's `lookForBoard`, for tests
 * @returns {{boards: Array.<object>, forget: function}} the boards
 */
const useWifiBoards = (boardId, look = lookForBoard) => {
    const [boards, setBoards] = useState(() =>
        savedBoards().filter(entry => !entry.boardId || !boardId || entry.boardId === boardId));
    const [online, setOnline] = useState({});
    useEffect(() => {
        let asking = true;
        boards.forEach(entry => look(entry).then(found => {
            if (asking) setOnline(state => Object.assign({}, state, {[entry.name || entry.address]: Boolean(found)}));
        }));
        return () => {
            asking = false;
        };
    }, []); // asked once, when the list opens
    return {
        boards: boards.map(entry => {
            const answer = online[entry.name || entry.address];
            return Object.assign({}, entry, {online: typeof answer === 'boolean' ? answer : null});
        }),
        forget: entry => {
            forgetBoard(entry);
            setBoards(list => list.filter(other => !same(other, entry)));
        }
    };
};

export {followBoards, forgetBoard, knownOnWifi, saveBoard, savedBluetoothCodes, savedBoards, useWifiBoards};
