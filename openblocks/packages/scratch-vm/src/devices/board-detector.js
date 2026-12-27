/**
 * OpenBlock / MakerBlocks: connecting while no board is selected (docs/design-connect-flow.md decisions 40-46). A scan
 * belongs to a peripheral, and a board's peripheral exists only once that board is loaded; the detector is one that
 * stands for no board. Its scan identifies whatever is on the port: the verdict (`BOARD_COMPATIBILITY`, `deviceId`
 * `boardDetector`) says which board it is, and the GUI selects that one and scans again on the same port.
 */
const CommonPeripheral = require('./common/common-peripheral');

const BOARD_DETECTOR = 'boardDetector';

/** The console's baud rate; the USB ports of the boards ignore it and a Bluetooth or Wi-Fi link has none. */
const BAUD_RATE = 115200;

/**
 * Register the detector with the runtime, once.
 * @param {Runtime} runtime - the runtime
 * @returns {string} the id to scan and disconnect it by
 */
const boardDetector = runtime => {
    if (!runtime.peripheralExtensions[BOARD_DETECTOR]) {
        // no firmware and no link descriptor: nothing is expected of the board
        const detector =
            new CommonPeripheral(runtime, BOARD_DETECTOR, BOARD_DETECTOR, ['*'], {baudRate: BAUD_RATE}, {});
        runtime.registerPeripheralExtension(BOARD_DETECTOR, detector);
    }
    return BOARD_DETECTOR;
};

module.exports = {BOARD_DETECTOR, boardDetector};
