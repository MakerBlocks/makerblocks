/**
 * OpenBlock / MakerBlocks: the connect dialog's decisions (docs/design-connect-flow.md), pure so the unit tests
 * cover every branch without a board. The VM's connect-policy verdict (`BOARD_COMPATIBILITY`,
 * devices/board-compatibility.js) is turned into the step the dialog shows and the buttons that step offers.
 */

/** The dialog steps a verdict can lead to. */
const OUTCOMES = {
    /** the port could not be read or the board went away: the error step with Try again */
    error: 'error',
    /** nothing that answers like our firmware: offer the selected board's image */
    unknownSoftware: 'unknownSoftware',
    /** the ROM's download mode (BOOT0 held): say so, offer Try again and the flash */
    inBootloader: 'inBootloader',
    /** our firmware, a board id this editor has no profile for */
    unknownBoard: 'unknownBoard',
    /** our firmware, another board this editor knows: offer to switch the profile */
    switchBoard: 'switchBoard',
    /** our firmware, the selected board: the version dialog */
    version: 'version'
};

const NOT_OURS = ['no-firmware', 'unknown-build'];
const PORT_TROUBLE = ['port-unreadable', 'board-gone'];

/**
 * Which step a verdict leads to.
 * @param {?object} compatibility - the VM's verdict (`state`, `boardId`, ...)
 * @param {?string} selectedBoardId - the manifest id of the board profile in use
 * @param {function(string): ?object} findBoard - looks a board id up in the profiles the editor knows
 * @returns {?string} an OUTCOMES value, or null without a verdict
 */
const outcomeFor = (compatibility, selectedBoardId, findBoard) => {
    if (!compatibility) return null;
    if (PORT_TROUBLE.includes(compatibility.state)) return OUTCOMES.error;
    if (compatibility.state === 'in-bootloader') return OUTCOMES.inBootloader;
    if (NOT_OURS.includes(compatibility.state)) return OUTCOMES.unknownSoftware;
    const boardId = compatibility.boardId || null;
    if (boardId && selectedBoardId && boardId !== selectedBoardId) {
        return findBoard(boardId) ? OUTCOMES.switchBoard : OUTCOMES.unknownBoard;
    }
    return OUTCOMES.version;
};

/**
 * What the version step says and offers (docs/design-connect-flow.md decisions 10-17).
 * @param {?object} compatibility - the VM's verdict for our firmware on the selected board
 * @returns {?{kind: string, tone: string, autoConnect: boolean, canConnect: boolean, primary: string}} `kind`
 * upToDate | updateRecommended | mustUpdate | boardNewer; `tone` ok | update | blocked | newer (the colour);
 * `autoConnect` connect without asking (decision 14); `canConnect` "Use as it is" is offered; `primary` the
 * recommended button, `flash` or `connect`. Null for no verdict or one that is not about versions.
 */
const versionVerdict = compatibility => {
    const state = compatibility ? compatibility.state : null;
    const {firmwareVersion, expectedVersion, boardNewer} = compatibility || {};
    const differs = Boolean(firmwareVersion && expectedVersion && firmwareVersion !== expectedVersion);
    if (state === 'incompatible') {
        return {kind: 'mustUpdate', tone: 'blocked', autoConnect: false, canConnect: false, primary: 'flash'};
    }
    if (state === 'older' || (state === 'compatible' && differs && !boardNewer)) {
        return {kind: 'updateRecommended', tone: 'update', autoConnect: false, canConnect: true, primary: 'flash'};
    }
    if (state === 'compatible' && boardNewer) {
        return {kind: 'boardNewer', tone: 'newer', autoConnect: false, canConnect: true, primary: 'connect'};
    }
    if (state === 'compatible') {
        return {kind: 'upToDate', tone: 'ok', autoConnect: true, canConnect: true, primary: 'connect'};
    }
    return null;
};

/**
 * Which board answered while none was selected (decision 42).
 * @param {?object} compatibility - the VM's verdict for the board detector
 * @param {Array.<object>} boards - the VM's board registry entries (`id`, `manifest`)
 * @returns {?object} the entry, or null: it did not say, or this editor does not know it
 */
const detectedBoard = (compatibility, boards) => {
    if (!compatibility) return null;
    const known = compatibility.boardId && boards.find(({id}) => id === compatibility.boardId);
    if (known) return known;
    // a board on its maker's own MicroPython (the micro:bit) has only its banner to say what it is
    return boards.find(({manifest}) => {
        const probe = manifest.connection.probe;
        return Boolean(probe && probe.identity === 'uname' && probe.bannerPrefix &&
            String(compatibility.machine || '').startsWith(probe.bannerPrefix));
    }) || null;
};

/**
 * Why no board was connected, for the card that failed (decision 43). The keys are those of the panel's sentences.
 * @type {object}
 */
const CAUSES = Object.freeze({
    /** the Bluetooth link would not stay up */
    brokeOff: 'brokeOff',
    /** another program or tab has the port */
    busy: 'busy',
    /** nothing answered */
    silent: 'silent',
    /** something else than MakerBlocks firmware answered */
    noFirmware: 'noFirmware',
    /** the board is a Bluetooth adapter for another board */
    adapter: 'adapter',
    /** the chip waits in its ROM's download mode */
    bootloader: 'bootloader',
    /** the browser's or the flasher's own words */
    other: 'other'
});

/** What browsers say when their list of ports or devices was closed without a choice. */
const NOTHING_CHOSEN = /cancelled the requestDevice\(\) chooser|No (port|device) selected by the user/i;
/** web-serial-ble's words for a link that would not stay up. */
const BROKE_OFF = /Bluetooth connection to the board broke off/;
/** Chrome's words for a port it cannot have. */
const BUSY = /Access denied|Failed to open serial port|port is already open/i;

/**
 * @param {?string} message - an error's message
 * @returns {?string} one of CAUSES, or null: nothing failed, the person closed the browser's list
 */
const causeOfError = message => {
    if (NOTHING_CHOSEN.test(message || '')) return null;
    if (BROKE_OFF.test(message || '')) return CAUSES.brokeOff;
    return BUSY.test(message || '') ? CAUSES.busy : CAUSES.other;
};

/**
 * @param {string} outcome - an OUTCOMES value for a board that could not be told
 * @param {object} compatibility - its verdict
 * @returns {string} one of CAUSES
 */
const causeOfVerdict = (outcome, compatibility) => {
    if (outcome === OUTCOMES.error) return CAUSES.other;
    if (outcome === OUTCOMES.inBootloader) return CAUSES.bootloader;
    if (compatibility.bluetoothAdapter) return CAUSES.adapter;
    return compatibility.state === 'no-firmware' ? CAUSES.silent : CAUSES.noFirmware;
};

/** The flash's four stages (decision 19), each recognised from the flasher's log lines. */
const FLASH_STAGES = [
    /Downloading firmware/i,
    /Connecting to the device bootloader|Connected to ESP|Connecting to DAPLink/i,
    /Writing [^:]+: \d{1,3}%/,
    /Finished writing|is restarting|Hard resetting/i
];

/**
 * The stage a flasher log line belongs to.
 * @param {string} line - a line of the upload console
 * @returns {?number} 0 download, 1 connect, 2 write, 3 restart; null for any other line
 */
const flashStageOf = line => {
    for (let stage = FLASH_STAGES.length - 1; stage >= 0; stage--) {
        if (FLASH_STAGES[stage].test(line || '')) return stage;
    }
    return null;
};

/**
 * The two columns of the version dialog and the connected step.
 * @param {?object} compatibility - the verdict
 * @param {?object} manifestFirmware - the selected profile's `firmware` block (version, apiVersion, built)
 * @param {?string} boardName - the profile's product name
 * @returns {{board: object, editor: object}} `{name, image, built, api}` for each column (null where unknown)
 */
const versionColumns = (compatibility, manifestFirmware, boardName) => ({
    board: {
        name: (compatibility && compatibility.boardName) || null,
        image: (compatibility && compatibility.firmwareVersion) || null,
        built: (compatibility && compatibility.built) || null,
        api: (compatibility && compatibility.boardApi) || null
    },
    editor: {
        name: boardName || null,
        image: (manifestFirmware && manifestFirmware.version) || null,
        built: (manifestFirmware && manifestFirmware.built) || null,
        api: (manifestFirmware && manifestFirmware.apiVersion) || (compatibility && compatibility.manifestApi) || null
    }
});

/**
 * The percentage a flash log line reports, if any (`Writing app: 42%`).
 * @param {string} line - a line of the upload console
 * @returns {?number} 0..100, or null
 */
const flashPercentOf = line => {
    const match = /Writing [^:]+: (\d{1,3})%/.exec(line || '');
    return match ? Math.min(100, parseInt(match[1], 10)) : null;
};

export {
    CAUSES,
    OUTCOMES,
    causeOfError,
    causeOfVerdict,
    detectedBoard,
    flashPercentOf,
    flashStageOf,
    outcomeFor,
    versionColumns,
    versionVerdict
};
