/**
 * OpenBlock / MakerBlocks: another firmware a board's manifest offers next to its own (`firmware.alternatives`): the
 * MakerBlocks micro:bit firmware, the official MicroPython for the micro:bit V2 plus the loading of native modules, so
 * that MakeCode extensions with C++ run (firmware-abi.js), or the Bluetooth adapter's for a board with an ESP32, which
 * then plays another board's sound. Installed the way the board's own firmware is.
 */
import {toFirmwareDescriptor} from '@makerblocks/boards';

import {microbitVersionOf, parseMakerBlocksAbi} from './firmware-abi';

/**
 * The MakerBlocks firmware a board's manifest offers, if any.
 * @param {?object} board - the board registry entry (`manifest`)
 * @returns {?object} the `firmware.alternatives` entry with an ABI (`{id, name, version, release, abi, requires,
 * images}`), or null
 */
const makerblocksFirmwareOf = board => {
    const firmware = board && board.manifest ? board.manifest.firmware : null;
    const alternatives = firmware && Array.isArray(firmware.alternatives) ? firmware.alternatives : [];
    return alternatives.find(alt => alt && typeof alt.abi === 'number' && Array.isArray(alt.images) &&
        alt.images.length) || null;
};

/** The `firmware.alternatives` id of the Bluetooth adapter's firmware (bluetooth-adapter/ in the repository). */
const BLUETOOTH_ADAPTER = 'bluetooth-adapter';

/**
 * The Bluetooth adapter's firmware a board's manifest offers, if any.
 * @param {?object} board - the board registry entry (`manifest`)
 * @returns {?object} the `firmware.alternatives` entry, or null
 */
const bluetoothAdapterOf = board => {
    const firmware = board && board.manifest ? board.manifest.firmware : null;
    return ((firmware && firmware.alternatives) || []).find(({id}) => id === BLUETOOTH_ADAPTER) || null;
};

/**
 * Whether the editor has another version of the adapter's firmware than the connected adapter runs.
 * @param {?object} alternative - the firmware the editor has (`bluetoothAdapterOf`)
 * @param {?string} running - the adapter's version, `0.2`
 * @returns {boolean} true when installing it would change it
 */
const adapterDiffers = (alternative, running) =>
    Boolean(alternative && running && alternative.version !== `${running}_bluetooth`);

/**
 * The flasher's descriptor of an alternative firmware: the board's own descriptor with the alternative's images.
 * @param {object} board - the board registry entry (`manifest`, `baseUrl`)
 * @param {object} alternative - an entry of `firmware.alternatives`
 * @returns {object} the descriptor (`toFirmwareDescriptor`)
 */
const alternativeDescriptor = (board, alternative) => {
    const own = board.manifest.firmware;
    const firmware = Object.assign({}, own, {
        version: alternative.version || own.version,
        release: alternative.release || own.release,
        images: alternative.images
    });
    delete firmware.universal;
    delete firmware.alternatives;
    return toFirmwareDescriptor(Object.assign({}, board.manifest, {firmware}), board.baseUrl || null);
};

/**
 * What a connected board's firmware is, against the MakerBlocks firmware of its manifest.
 * @param {?object} alternative - the MakerBlocks firmware (`makerblocksFirmwareOf`)
 * @param {?string} machine - the connected board's `os.uname().machine`
 * @returns {string} `installed` (it runs that firmware's ABI), `offer` (a V2 that could take it), `other-abi`
 * (it runs the MakerBlocks firmware of another ABI: offer it too), `not-v2` (a V1 or an unknown board) or `none` (the
 * manifest offers no such firmware)
 */
const makerblocksFirmwareState = (alternative, machine) => {
    if (!alternative) return 'none';
    const needsV2 = (alternative.requires || []).includes('v2');
    if (needsV2 && microbitVersionOf(machine) !== 'v2') return 'not-v2';
    const abi = parseMakerBlocksAbi(machine);
    if (abi === alternative.abi) return 'installed';
    return abi === null ? 'offer' : 'other-abi';
};

export {
    BLUETOOTH_ADAPTER, adapterDiffers, alternativeDescriptor, bluetoothAdapterOf, makerblocksFirmwareOf,
    makerblocksFirmwareState
};
