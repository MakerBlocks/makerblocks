/**
 * OpenBlock / MakerBlocks: what a micro:bit's banner says about its firmware, and whether the C++ of a MakeCode
 * extension can be built for it; the MakerBlocks micro:bit firmware offered next to the official one.
 */
import {loadBundledBoards} from '@makerblocks/boards';
import {
    ESP_BOARDS,
    firmwareOf,
    lastFirmware,
    microbitVersionOf,
    nativeTarget,
    parseMakerBlocksAbi,
    parseMakerBlocksEspAbi,
    rememberBoardFirmware,
    rememberFirmware,
    resetFirmwareMemory
} from '../../../src/lib/boards/firmware-abi';
import {
    alternativeDescriptor,
    makerblocksFirmwareOf,
    makerblocksFirmwareState
} from '../../../src/lib/boards/alternative-firmware';

const OFFICIAL = 'micro:bit with nRF52833';
const MAKERBLOCKS = 'micro:bit with nRF52833 (MakerBlocks ABI 1)';
const C3_ESP = 'Spotpear C3-1.44 MiniTV (version c65a092c3f) with ESP32C3 (MakerBlocks ESP ABI 1)';
const C3_OLD = 'Spotpear C3-1.44 MiniTV (version 4e19a2042b) with ESP32C3';

beforeEach(() => {
    window.localStorage.clear();
    resetFirmwareMemory();
});

describe('the banner', () => {
    test('the MakerBlocks ABI, from os.uname().machine or .version', () => {
        expect(parseMakerBlocksAbi(MAKERBLOCKS)).toBe(1);
        expect(parseMakerBlocksAbi('v2.1.2 MakerBlocks ABI 12 on 2026-12-17')).toBe(12);
        expect(parseMakerBlocksAbi(OFFICIAL)).toBeNull();
        expect(parseMakerBlocksAbi(null)).toBeNull();
    });

    test('the MakerBlocks ESP ABI of an ESP32 firmware with the runtime for MakeCode C++', () => {
        expect(parseMakerBlocksEspAbi(C3_ESP)).toBe(1);
        expect(parseMakerBlocksEspAbi(C3_OLD)).toBeNull();
        expect(parseMakerBlocksEspAbi(MAKERBLOCKS)).toBeNull();
        expect(parseMakerBlocksAbi(C3_ESP)).toBeNull();
    });

    test('the micro:bit version, from its processor', () => {
        expect(microbitVersionOf(MAKERBLOCKS)).toBe('v2');
        expect(microbitVersionOf('micro:bit with nRF51822')).toBe('v1');
        expect(microbitVersionOf('Spotpear C3-1.44 MiniTV')).toBeNull();
    });
});

describe('remembering the firmware', () => {
    test('every board that connects is remembered in the browser', () => {
        const listeners = {};
        const vm = {on: (event, fn) => {
            listeners[event] = fn;
        }};
        rememberBoardFirmware(vm);
        listeners.BOARD_COMPATIBILITY({boardId: 'bbc-microbit', machine: MAKERBLOCKS});
        expect(lastFirmware('bbc-microbit')).toMatchObject({machine: MAKERBLOCKS, abi: 1, version: 'v2'});
        resetFirmwareMemory();
        expect(lastFirmware('bbc-microbit')).toMatchObject({abi: 1}); // from local storage
        expect(rememberFirmware({boardId: null, machine: 'x'})).toBeNull();
    });

    test('the connected board counts first, else the last one seen', () => {
        rememberFirmware({boardId: 'bbc-microbit', machine: OFFICIAL});
        const vm = {runtime: {capabilities: {compatibility: {boardId: 'bbc-microbit', machine: MAKERBLOCKS}}}};
        expect(firmwareOf(vm, 'bbc-microbit')).toEqual({machine: MAKERBLOCKS, abi: 1, version: 'v2'});
        expect(firmwareOf({runtime: {capabilities: {compatibility: null}}}, 'bbc-microbit'))
            .toMatchObject({machine: OFFICIAL, abi: null});
        expect(firmwareOf(null, 'other')).toBeNull();
    });

    test('an ESP32 board is remembered with its MakerBlocks ESP ABI', () => {
        expect(rememberFirmware({boardId: 'spotpear-c3-minitv-144', machine: C3_ESP})).toMatchObject({abi: 1});
        expect(lastFirmware('spotpear-c3-minitv-144')).toMatchObject({machine: C3_ESP, abi: 1, version: null});
        const vm = {runtime: {capabilities: {compatibility: {boardId: 'spotpear-c3-minitv-144', machine: C3_OLD}}}};
        expect(firmwareOf(vm, 'spotpear-c3-minitv-144')).toMatchObject({abi: null});
    });
});

describe('nativeTarget', () => {
    const microbit = variant => ({id: 'bbc-microbit', variant});
    test.each([
        [microbit('v2'), {abi: 1, version: 'v2'}, {state: 'ready', abi: 1}],
        [microbit('v2'), {abi: null, version: 'v2'}, {state: 'official', abi: null}],
        [microbit('v2'), null, {state: 'unknown', abi: null}],
        [microbit('v1'), {abi: 1, version: 'v2'}, {state: 'v1', abi: null}],
        [microbit('v2'), {abi: null, version: 'v1'}, {state: 'v1', abi: null}],
        [{id: 'spotpear-c3-minitv-144'}, {abi: 1}, {
            state: 'ready',
            abi: 1,
            kind: 'esp',
            boardId: 'spotpear-c3-minitv-144',
            arch: 'rv32imc',
            chip: 'esp32c3',
            backend: 'riscv'
        }],
        [{id: 'spotpear-s3-lcd-128-box'}, {abi: 1}, {
            state: 'ready',
            abi: 1,
            kind: 'esp',
            boardId: 'spotpear-s3-lcd-128-box',
            arch: 'xtensawin',
            chip: 'esp32s3',
            backend: 'xtensa'
        }],
        [{id: 'spotpear-c3-minitv-144'}, {abi: null}, {state: 'esp-runtime', abi: null}],
        // the ESP32-P4 has an ABI number of its own (floats in FPU registers): its own headers and description
        [{id: 'waveshare-esp32-p4-wifi6-dev-kit'}, {abi: 1001}, {
            state: 'ready',
            abi: 1001,
            kind: 'esp',
            boardId: 'waveshare-esp32-p4-wifi6-dev-kit',
            arch: 'rv32imc',
            chip: 'esp32p4',
            backend: 'riscv'
        }],
        // two boards with one firmware: the same headers for both
        [{id: 'esp32-c6-devkitc-1'}, {abi: 1}, {
            state: 'ready',
            abi: 1,
            kind: 'esp',
            boardId: 'esp32-c6-devkitc-1',
            arch: 'rv32imc',
            chip: 'esp32c6',
            backend: 'riscv'
        }],
        [{id: 'nanoesp32-c6'}, {abi: 1}, {
            state: 'ready',
            abi: 1,
            kind: 'esp',
            boardId: 'nanoesp32-c6',
            arch: 'rv32imc',
            chip: 'esp32c6',
            backend: 'riscv'
        }],
        [{id: 'esp32-s3-devkitc-1'}, {abi: 1}, {
            state: 'ready',
            abi: 1,
            kind: 'esp',
            boardId: 'esp32-s3-devkitc-1',
            arch: 'xtensawin',
            chip: 'esp32s3',
            backend: 'xtensa'
        }],
        [{id: 'freenove-esp32-s3-wroom-lite'}, {abi: 1}, {
            state: 'ready',
            abi: 1,
            kind: 'esp',
            boardId: 'freenove-esp32-s3-wroom-lite',
            arch: 'xtensawin',
            chip: 'esp32s3',
            backend: 'xtensa'
        }],
        [{id: 'siyeenove-earm'}, {abi: 1}, {
            state: 'ready',
            abi: 1,
            kind: 'esp',
            boardId: 'siyeenove-earm',
            arch: 'rv32imc',
            chip: 'esp32c3',
            backend: 'riscv'
        }],
        [{id: 'lilygo-t-watch-2020-v3'}, {abi: 1}, {
            state: 'ready',
            abi: 1,
            kind: 'esp',
            boardId: 'lilygo-t-watch-2020-v3',
            arch: 'xtensawin',
            chip: 'esp32',
            backend: 'xtensa'
        }],
        [{id: 'lilygo-t-watch-s3'}, {abi: 1}, {
            state: 'ready',
            abi: 1,
            kind: 'esp',
            boardId: 'lilygo-t-watch-s3',
            arch: 'xtensawin',
            chip: 'esp32s3',
            backend: 'xtensa'
        }],
        [{id: 'waveshare-s3-touch-lcd-169'}, {abi: 1}, {
            state: 'ready',
            abi: 1,
            kind: 'esp',
            boardId: 'waveshare-s3-touch-lcd-169',
            arch: 'xtensawin',
            chip: 'esp32s3',
            backend: 'xtensa'
        }],
        [{id: 'xiao-esp32s3'}, {abi: 1}, {
            state: 'ready',
            abi: 1,
            kind: 'esp',
            boardId: 'xiao-esp32s3',
            arch: 'xtensawin',
            chip: 'esp32s3',
            backend: 'xtensa'
        }],
        [{id: 'esp32-wroom-32e'}, {abi: 1}, {
            state: 'ready',
            abi: 1,
            kind: 'esp',
            boardId: 'esp32-wroom-32e',
            arch: 'xtensawin',
            chip: 'esp32',
            backend: 'xtensa'
        }],
        [{id: 'yd-esp32-s3'}, {abi: 1}, {
            state: 'ready',
            abi: 1,
            kind: 'esp',
            boardId: 'yd-esp32-s3',
            arch: 'xtensawin',
            chip: 'esp32s3',
            backend: 'xtensa'
        }],
        [{id: 'esp32-s3-n8r2'}, {abi: 1}, {
            state: 'ready',
            abi: 1,
            kind: 'esp',
            boardId: 'esp32-s3-n8r2',
            arch: 'xtensawin',
            chip: 'esp32s3',
            backend: 'xtensa'
        }],
        [{id: 'spotpear-s3-amoled-143'}, null, {state: 'esp-unknown', abi: null}],
        [{id: 'some-other-board'}, {abi: 1}, {state: 'not-microbit', abi: null}],
        [null, null, {state: 'not-microbit', abi: null}]
    ])('%j seen %j: %j', (board, seen, expected) => {
        expect(nativeTarget(board, seen)).toEqual(expected);
    });
});

test('every bundled ESP32 board can have native modules, for its own chip', () => {
    const boards = loadBundledBoards()
        .map(({manifest}) => manifest)
        .filter(({mcu, tags}) => /^ESP32/.test(mcu || '') && !(tags || []).includes('example'));
    expect(boards.length).toBeGreaterThan(4);
    const chips = Object.fromEntries(boards.map(({id, mcu}) => [id, mcu.toLowerCase().replace('-', '')]));
    expect(Object.fromEntries(Object.entries(ESP_BOARDS).map(([id, {chip}]) => [id, chip]))).toEqual(chips);
});

describe('the MakerBlocks micro:bit firmware next to the official one', () => {
    const alternative = {
        id: 'makerblocks',
        name: 'MakerBlocks micro:bit firmware',
        version: 'abi1',
        release: 'fw-bbc-microbit-abi1',
        abi: 1,
        requires: ['v2'],
        images: [{
            name: 'v2',
            url: 'firmware/abi1/makerblocks.hex',
            size: 3,
            sha256: 'a'.repeat(64),
            usbBoardIds: ['9903']
        }]
    };
    const board = {
        id: 'bbc-microbit',
        baseUrl: 'static/boards/bbc-microbit/',
        manifest: {
            id: 'bbc-microbit',
            connection: {transport: 'serial'},
            firmware: {
                version: '1.1.1_2.1.2',
                flasher: 'daplink',
                release: 'fw-bbc-microbit-1.1.1_2.1.2',
                images: [{name: 'v2', url: 'firmware/1.1.1_2.1.2/v2.hex', usbBoardIds: ['9903']}],
                universal: {url: 'firmware/1.1.1_2.1.2/universal.hex'},
                alternatives: [alternative]
            }
        }
    };

    test('found in the manifest, read tolerantly', () => {
        expect(makerblocksFirmwareOf(board)).toBe(alternative);
        expect(makerblocksFirmwareOf({manifest: {firmware: {alternatives: [{id: 'x'}]}}})).toBeNull();
        expect(makerblocksFirmwareOf({manifest: {firmware: {}}})).toBeNull();
        expect(makerblocksFirmwareOf(null)).toBeNull();
    });

    test('flashed like the board\'s own firmware, with its images only', () => {
        const descriptor = alternativeDescriptor(board, alternative);
        expect(descriptor).toMatchObject({
            version: 'abi1',
            release: 'fw-bbc-microbit-abi1',
            flasher: 'daplink',
            images: [{name: 'v2', url: 'static/boards/bbc-microbit/firmware/abi1/makerblocks.hex', usbBoardIds: ['9903']}]
        });
        expect(descriptor.universal).toBeUndefined();
    });

    test('offered on a V2 that does not run it', () => {
        expect(makerblocksFirmwareState(alternative, OFFICIAL)).toBe('offer');
        expect(makerblocksFirmwareState(alternative, MAKERBLOCKS)).toBe('installed');
        expect(makerblocksFirmwareState(alternative, 'micro:bit with nRF52833 (MakerBlocks ABI 2)')).toBe('other-abi');
        expect(makerblocksFirmwareState(alternative, 'micro:bit with nRF51822')).toBe('not-v2');
        expect(makerblocksFirmwareState(null, OFFICIAL)).toBe('none');
    });
});
