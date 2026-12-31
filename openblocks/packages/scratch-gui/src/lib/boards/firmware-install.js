/**
 * OpenBlock / MakerBlocks: a firmware install started from the editor (Board information's Install, the banner's
 * Reflash / Update, the alert's Upload firmware), shown in the upload window in its firmware mode: what is
 * installed, whether the board's files go with it, and the descriptor to install again with.
 */
import {BLUETOOTH_ADAPTER, alternativeDescriptor} from './alternative-firmware';

/**
 * Whether the editor's firmware for a board divides the flash differently from the one the board runs: one of them has
 * two slots for firmware (`ota`), the other has one. The files are then in another place, and the board starts without
 * them.
 * @param {?object} board - the board registry entry (`manifest`)
 * @param {?object} compatibility - the connected board's verdict (`features`, `boardId`)
 * @returns {boolean} true when the board said enough to know that its files go
 */
const layoutChanges = (board, compatibility) => {
    const wanted = board && board.manifest;
    const live = compatibility && compatibility.features;
    if (!wanted || !wanted.firmware || !live || !live.length || compatibility.boardId !== wanted.id) return false;
    return live.includes('ota') !== (wanted.features || []).includes('ota');
};

/**
 * What an install writes, for the upload window.
 * @param {?object} board - the board registry entry (`manifest`, `baseUrl`)
 * @param {?object} [alternative] - an entry of `firmware.alternatives` (the MakerBlocks micro:bit firmware, the
 * Bluetooth adapter's) to install instead of the board's own firmware
 * @param {?object} [compatibility] - the connected board's verdict
 * @returns {{kind: string, version: ?string, erases: boolean, descriptor: ?object}} `kind`: `makerblocksMicrobit`
 * or `bluetoothAdapter` (the alternatives), `micropython` (the board's maker's own MicroPython, the micro:bit) or
 * `makerblocks` (MakerBlocks firmware); `erases`: the install wipes the board's files (an image written through the
 * board's USB interface chip replaces the whole flash; esptool writes the bootloader, the partition table and the app,
 * and leaves the filesystem where it is, unless `layoutChanges`);
 * `descriptor`: the flasher's descriptor, null for the board's own (the VM has it)
 */
const firmwareInstallOf = (board, alternative = null, compatibility = null) => {
    const manifest = board && board.manifest ? board.manifest : {};
    const own = manifest.firmware || {};
    const erases = own.flasher === 'daplink' || layoutChanges(board, compatibility);
    if (alternative && board) {
        return {
            kind: alternative.id === BLUETOOTH_ADAPTER ? 'bluetoothAdapter' : 'makerblocksMicrobit',
            version: alternative.version || own.version || null,
            erases,
            descriptor: alternativeDescriptor(board, alternative)
        };
    }
    // a board on its maker's own MicroPython (the micro:bit) is known by its banner, as the connect dialog says
    const stock = Boolean(manifest.connection && manifest.connection.probe &&
        manifest.connection.probe.identity === 'uname');
    return {kind: stock ? 'micropython' : 'makerblocks', version: own.version || null, erases, descriptor: null};
};

/**
 * Start an install: the VM writes the firmware and reports through the upload events.
 * @param {object} vm - the VM
 * @param {string} deviceId - the device id
 * @param {{descriptor: ?object}} install - from `firmwareInstallOf`
 */
const startFirmwareInstall = (vm, deviceId, install) => {
    vm.uploadFirmwareToPeripheral(deviceId, null, (install && install.descriptor) || null);
};

export {firmwareInstallOf, layoutChanges, startFirmwareInstall};
