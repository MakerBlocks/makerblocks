/**
 * OpenBlock / MakerBlocks: the firmware types of a board that has several (a manifest with `variantKind: "firmware"`:
 * the ESP32-C3 SuperMini's Standard and Wireless updates). A connected board says which it runs, and the VM follows
 * (`_followConnectedVariant`); changing it is an install over USB, since each type divides the flash its own way.
 */
import {boardVariants, firmwareTypesOf, toFirmwareDescriptor, withVariant} from '@makerblocks/boards';

const OPEN_EVENT = 'makerblocks-change-firmware';

/** Open the dialog (components/change-firmware/change-firmware.jsx, mounted once in the menu bar). */
const openChangeFirmware = () => window.dispatchEvent(new window.CustomEvent(OPEN_EVENT));

/**
 * @param {function} listener - called when the dialog is asked for
 * @returns {function} stop listening
 */
const onOpenChangeFirmware = listener => {
    window.addEventListener(OPEN_EVENT, listener);
    return () => window.removeEventListener(OPEN_EVENT, listener);
};

/**
 * The firmware types of a board, for the dialog and its buttons.
 * @param {?object} board - the board registry entry (`written`, `variant`)
 * @param {?object} compatibility - the connected board's verdict, null when none is connected
 * @returns {?{types: Array<{id: string, name: string, description: ?string, released: boolean}>, chosen: ?string,
 * running: ?string, wireless: boolean}} `running`: the type on the connected board; `wireless`: it is connected over
 * its own Wi-Fi or Bluetooth; null for a board with one type
 */
const firmwareTypesView = (board, compatibility) => {
    const written = board && board.written;
    const types = written ? firmwareTypesOf(written) : [];
    if (types.length < 2) return null;
    const connection = compatibility && compatibility.connection;
    return {
        types: types.map(({id, name, firmware}) => ({
            id,
            name,
            description: boardVariants(written).find(variant => variant.id === id).description || null,
            released: Boolean(firmware)
        })),
        chosen: board.variant,
        running: (compatibility && compatibility.firmwareType) || null,
        wireless: Boolean(connection &&
            (connection.wifi || (connection.bluetooth && connection.bluetooth.via === 'direct')))
    };
};

/**
 * The install of one of a board's firmware types, for the upload window (`firmwareInstallOf`'s shape). The files on
 * the board go with it: they are in another place with each type.
 * @param {object} board - the board registry entry (`written`, `baseUrl`)
 * @param {string} id - the type
 * @returns {?{kind: string, version: string, erases: boolean, descriptor: object}} null for a type not released
 */
const firmwareTypeInstall = (board, id) => {
    const manifest = withVariant(board.written, id);
    const descriptor = toFirmwareDescriptor(manifest, board.baseUrl || null);
    if (!descriptor) return null;
    return {kind: 'makerblocks', version: manifest.firmware.version, erases: true, descriptor};
};

export {firmwareTypeInstall, firmwareTypesView, onOpenChangeFirmware, openChangeFirmware};
