/**
 * OpenBlock / MakerBlocks: the Wi-Fi networks a board on the USB cable sees, looked for again and again while a list
 * of them is open (components/network-picker). The board looks, not this computer: a web page cannot, and only what
 * the board sees can it join. Each look stops the program on the board; `resumeProgram` starts it again.
 */
import {useEffect, useState} from 'react';

import {getDevicePeripheral} from './device-files';

/** From the start of one look to the next; a look takes the board about 3 seconds. */
const EVERY_MS = 5000;
const PAUSE_MS = 500;

/** A look misses networks that are there: one is gone when this many in a row did not see it. */
const GONE_AFTER = 3;

/** The signals (dBm) from which 4, 3 and 2 parts of the Wi-Fi symbol are lit. */
const LEVELS = [-55, -67, -78];

/**
 * @param {number} rssi - a signal in dBm
 * @returns {number} how many of the symbol's 4 parts are lit
 */
const levelOf = rssi => {
    const below = LEVELS.findIndex(from => rssi >= from);
    return below < 0 ? 1 : 4 - below;
};

/**
 * What the board saw, added to what the list shows. The first look is sorted by signal; after that nothing moves
 * under the pointer: new networks come last, and one that is gone stays, marked.
 * @param {Array.<object>} rows - `{ssid, rssi, secured, missed}`
 * @param {Array.<{ssid: string, rssi: number, secured: boolean}>} found - the networks seen now
 * @returns {Array.<object>} the rows
 */
const mergeNetworks = (rows, found) => {
    const seen = new Map(found.map(network => [network.ssid, network]));
    const shown = new Set(rows.map(({ssid}) => ssid));
    return [
        ...rows.map(row => (seen.has(row.ssid) ?
            Object.assign({missed: 0}, seen.get(row.ssid)) :
            Object.assign({}, row, {missed: row.missed + 1}))),
        ...found.filter(({ssid}) => !shown.has(ssid))
            .sort((a, b) => b.rssi - a.rssi)
            .map(network => Object.assign({missed: 0}, network))
    ];
};

const isGone = row => !row || row.missed >= GONE_AFTER;

const LOOKING = {state: 'looking', rows: [], detail: null};

/**
 * React hook: the networks around the board while a list is open.
 * @param {?function(): Promise<object>} scan - the peripheral's `scanWifi`
 * @param {boolean} open - whether the list is open; each opening starts anew
 * @returns {{state: string, rows: Array.<object>, detail: ?string}} `state`: `looking` until the first look is back,
 * `ready`, `busy` (the program took the radio for Bluetooth) or `failed`
 */
const useWifiNetworks = (scan, open) => {
    const [networks, setNetworks] = useState(LOOKING);
    useEffect(() => {
        if (!open || !scan) return;
        let timer = null;
        let live = true;
        const look = () => {
            const started = Date.now();
            const show = next => {
                if (!live) return;
                setNetworks(next);
                timer = setTimeout(look, Math.max(PAUSE_MS, EVERY_MS - (Date.now() - started)));
            };
            return scan().then(({detail, networks: found, result}) => show(({rows}) => (result === 'found' ?
                {state: 'ready', rows: mergeNetworks(rows, found), detail: null} :
                {state: result, rows, detail})
            ), error => show(before => (before.state === 'ready' ? before :
                {state: 'failed', rows: [], detail: (error && error.message) || String(error)})));
        };
        look();
        return () => {
            live = false;
            clearTimeout(timer);
            setNetworks(LOOKING);
        };
    }, [open, scan]);
    return networks;
};

const scanNetworks = (vm, deviceId) => getDevicePeripheral(vm, deviceId).scanWifi();

/**
 * Start the board's program again, if a look or a test stopped it.
 * @param {object} vm - the VM
 * @param {string} deviceId - the selected device
 */
const resumeProgram = (vm, deviceId) => {
    const board = getDevicePeripheral(vm, deviceId);
    // a board that was unplugged meanwhile starts its program by itself
    if (board && board.resumeProgram && vm.runtime.boardLink) board.resumeProgram().catch(() => {});
};

export {isGone, levelOf, mergeNetworks, resumeProgram, scanNetworks, useWifiNetworks};
