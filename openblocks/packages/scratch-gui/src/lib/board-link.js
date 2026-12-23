/**
 * OpenBlock / MakerBlocks: how a board is reached without its cable, for the board information and the Board settings:
 * its name on the Wi-Fi network, its Bluetooth name and its code. A connected board says all of it itself, also what
 * is still switched off (`vm.runtime.boardLink`, from the firmware's `makerblocks_net.info()`), so that a board
 * without a screen, or with a broken one, can be found too.
 */
import {useEffect, useState} from 'react';

/** What stands for a board's own name while none is connected. */
const NAME_PATTERN = 'makerblocks-xxxx';

/** The address of a board in its own network, in update mode. */
const HOTSPOT_ADDRESS = '192.168.4.1';

const EARLIER_CODE = /^\d{8}$/;

/**
 * How a connected board is reached now.
 * @param {?object} link - what the board said
 * @returns {?object} `{wifi: ?{ssid, host, address}, bluetooth: ?{name}, code: ?string}`: null for what is off; `code`
 * is empty when the board asks for none
 */
const reachNow = link => {
    if (!link) return null;
    return {
        wifi: link.wifi ? {ssid: link.ssid || '', host: `${link.name}.local`, address: link.address || ''} : null,
        bluetooth: link.bluetooth && link.bluetoothName ? {name: link.bluetoothName} : null,
        code: link.code || ''
    };
};

/**
 * How the board will be reached with the settings chosen in the dialog.
 * @param {Array.<{id: string, value: string}>} settings - the settings in force
 * @param {?object} link - what the connected board said, or null
 * @param {boolean} connected - whether a board is connected
 * @returns {?object} `reachNow`'s fields, `code` null when it is not known yet, and `hotspot` (the board's own
 * network: `{ssid, password}`), `known` (false: no board is connected) and `later` (something changes with
 * the next upload); null for a board, or a firmware, that is programmed by cable only
 */
const reachWith = (settings, link, connected) => {
    const valueOf = id => (settings.find(setting => setting.id === id) || {value: null}).value;
    const wifiChoice = valueOf('ota-wifi');
    if (wifiChoice === null || (connected && !link)) return null;
    const bluetoothChoice = valueOf('ota-bluetooth');
    const codeChoice = valueOf('ota-code');
    const now = reachNow(link);
    const chosen = (choice, asItIs) => (choice === 'on' || (choice !== 'off' && asItIs));
    const ssid = (wifiChoice === 'on' && valueOf('ota-ssid')) || (link && link.ssid) || '';
    const wifi = chosen(wifiChoice, Boolean(now && now.wifi)) ? {
        ssid,
        host: `${link ? link.name : NAME_PATTERN}.local`,
        address: now && now.wifi && now.wifi.ssid === ssid ? now.wifi.address : ''
    } : null;
    // a board has Bluetooth on until somebody switches it off
    const hasBluetooth = bluetoothChoice !== null && (!link || Boolean(link.bluetoothName));
    const bluetooth = hasBluetooth && chosen(bluetoothChoice, now ? Boolean(now.bluetooth) : true) ?
        {name: link ? link.bluetoothName : null} : null;
    let code = link ? link.code || '' : null;
    if (codeChoice === 'off') code = '';
    // the board makes up a new one when it had none, and when it still has the eight digits of an earlier firmware
    else if (codeChoice === 'on' && (!code || EARLIER_CODE.test(code))) code = null;
    const sameCode = Boolean(link) && code === (link.code || '');
    return {
        wifi,
        bluetooth,
        code,
        hotspot: link && link.hotspot && sameCode ? {ssid: link.hotspot[0], password: link.hotspot[1]} : null,
        known: Boolean(link),
        later: Boolean(link) && !(sameCode && Boolean(wifi) === Boolean(now.wifi) &&
            Boolean(bluetooth) === Boolean(now.bluetooth) && (!wifi || wifi.ssid === now.wifi.ssid))
    };
};

/**
 * React hook: what the connected board said about how it is reached.
 * @param {object} vm - the VM
 * @returns {?object} `vm.runtime.boardLink`
 */
const useBoardLink = vm => {
    const current = () => (vm && vm.runtime && vm.runtime.boardLink) || null;
    const [link, setLink] = useState(current);
    useEffect(() => {
        if (!vm || !vm.on) return;
        const update = () => setLink(current());
        update();
        vm.on('BOARD_LINK', update);
        return () => vm.removeListener('BOARD_LINK', update);
    }, [vm]);
    return link;
};

export {HOTSPOT_ADDRESS, reachNow, reachWith, useBoardLink};
