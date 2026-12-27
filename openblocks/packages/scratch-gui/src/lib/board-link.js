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
 * @param {Array.<{id: string, value: string, known: boolean}>} settings - the settings in force
 * @param {?object} link - what the connected board said, or null
 * @param {boolean} connected - whether a board is connected
 * @param {string} [button] - what to hold for the board's update mode when it is not BOOT
 * @returns {?object} `reachNow`'s fields, `code` null when it is not known yet, and `hotspot` (the board's own
 * network: `{ssid, password, button}`), `known` (false: no board is connected) and `later` (something changes once the
 * settings are saved); null for a board, or a firmware, that is programmed by cable only
 */
const reachWith = (settings, link, connected, button) => {
    const settingOf = id => settings.find(setting => setting.id === id) || {value: null, known: false};
    const wifiSetting = settingOf('ota-wifi');
    if (wifiSetting.value === null || (connected && !link)) return null;
    const now = reachNow(link);
    const ssid = settingOf('ota-ssid').value || '';
    // without a board: this browser has a network for it, so it has Wi-Fi as well
    const wifi = (wifiSetting.known ? wifiSetting.value === 'on' : Boolean(ssid)) ? {
        ssid,
        host: `${link ? link.name : NAME_PATTERN}.local`,
        address: now && now.wifi && now.wifi.ssid === ssid ? now.wifi.address : ''
    } : null;
    const bluetooth = settingOf('ota-bluetooth').value === 'on' && (!link || link.bluetoothName) ?
        {name: link ? link.bluetoothName : null} : null;
    let code = link ? link.code || '' : null;
    const asked = settingOf('ota-code');
    if (asked.known && asked.value === 'off') code = '';
    // the board makes up a new one, or has one from before
    else if (asked.known && (asked.value === 'new' || !code)) code = null;
    const sameCode = Boolean(link) && code === (link.code || '');
    return {
        wifi,
        bluetooth,
        code,
        hotspot: link && link.hotspot && sameCode ?
            {ssid: link.hotspot[0], password: link.hotspot[1], button} : null,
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
