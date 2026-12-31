/**
 * OpenBlock / MakerBlocks: what a firmware install started from the editor writes, for the upload window's firmware
 * mode (lib/boards/firmware-install.js).
 */
import {loadBundledBoards} from '@makerblocks/boards';

import {adapterDiffers, bluetoothAdapterOf} from '../../../src/lib/boards/alternative-firmware';
import {firmwareInstallOf, layoutChanges, startFirmwareInstall} from '../../../src/lib/boards/firmware-install';
import reducer, {openUploadProgress, closeUploadProgress, openFileManager} from '../../../src/reducers/modals';

const MICROBIT = {
    id: 'bbc-microbit',
    baseUrl: 'static/boards/bbc-microbit/',
    manifest: {
        id: 'bbc-microbit',
        name: 'BBC micro:bit',
        connection: {transport: 'serial', probe: {identity: 'uname'}},
        firmware: {
            version: '1.1.1_2.1.2',
            flasher: 'daplink',
            release: 'fw-bbc-microbit-1.1.1_2.1.2',
            images: [{name: 'v2', url: 'firmware/1.1.1_2.1.2/v2.hex', usbBoardIds: ['9903']}]
        }
    }
};
const ALTERNATIVE = {
    id: 'makerblocks',
    version: '2.1.2_makerblocks1',
    abi: 1,
    release: 'fw-bbc-microbit-abi1',
    requires: ['v2'],
    images: [{name: 'v2', url: 'firmware/2.1.2_makerblocks1/makerblocks.hex', usbBoardIds: ['9903']}]
};
const C3 = {
    id: 'spotpear-c3-minitv-144',
    manifest: {
        id: 'spotpear-c3-minitv-144',
        name: 'SpotPear C3-1.44',
        connection: {transport: 'serial'},
        firmware: {version: '4e19a2042b', chip: 'esp32c3', images: []}
    }
};

describe('firmwareInstallOf', () => {
    test('the MakerBlocks micro:bit firmware: its version, the files go, its own descriptor', () => {
        const install = firmwareInstallOf(MICROBIT, ALTERNATIVE);
        expect(install).toMatchObject({kind: 'makerblocksMicrobit', version: '2.1.2_makerblocks1', erases: true});
        expect(install.descriptor.images.map(image => image.url))
            .toEqual(['static/boards/bbc-microbit/firmware/2.1.2_makerblocks1/makerblocks.hex']);
    });
    test('the Bluetooth adapter for a board with an ESP32: the files stay, the images are the sharing board\'s', () => {
        const [board] = loadBundledBoards().filter(({id}) => id === 'freenove-esp32-wroom');
        const adapter = bluetoothAdapterOf(board);
        const install = firmwareInstallOf(Object.assign({baseUrl: 'static/boards/freenove-esp32-wroom/'}, board), adapter);
        expect(install).toMatchObject({kind: 'bluetoothAdapter', version: adapter.version, erases: false});
        expect(install.descriptor).toMatchObject({chip: 'esp32', version: adapter.version});
        const {bootloader, partitionTable, app} = install.descriptor;
        expect([bootloader, partitionTable, app].map(({addr}) => addr)).toEqual([0x1000, 0x8000, 0x10000]);
        expect(app.url).toMatch(/boards\/esp32-wroom-32e\/firmware\/\d[\d.]*_bluetooth\//);
        expect(adapterDiffers(adapter, '0.1')).toBe(true);
        expect(adapterDiffers(adapter, adapter.version.split('_')[0])).toBe(false);
        expect(adapterDiffers(null, '0.1')).toBe(false);
        expect(bluetoothAdapterOf(C3)).toBeNull();
    });
    test('the micro:bit\'s own firmware is MicroPython, written through the USB interface: the files go', () => {
        expect(firmwareInstallOf(MICROBIT)).toEqual({
            kind: 'micropython', version: '1.1.1_2.1.2', erases: true, descriptor: null
        });
    });
    test('an ESP32 board\'s own firmware is MakerBlocks firmware, written by esptool: the files stay', () => {
        expect(firmwareInstallOf(C3)).toEqual({kind: 'makerblocks', version: '4e19a2042b', erases: false, descriptor: null});
    });
    test('a board whose firmware has one slot, and an update with two: the files move, so they go', () => {
        const two = {id: C3.id, manifest: Object.assign({}, C3.manifest, {features: ['wifi', 'ota']})};
        const live = features => ({boardId: C3.id, features});
        expect(firmwareInstallOf(two, null, live(['wifi'])).erases).toBe(true);
        expect(firmwareInstallOf(two, null, live(['wifi', 'ota'])).erases).toBe(false);
        expect(layoutChanges(C3, live(['wifi', 'ota']))).toBe(true); // back to an older firmware
        expect(layoutChanges(C3, live(['wifi']))).toBe(false);
        // nothing is claimed about a board that did not say, or that is another one
        expect(layoutChanges(two, live([]))).toBe(false);
        expect(layoutChanges(two, {boardId: 'other', features: ['wifi']})).toBe(false);
        expect(layoutChanges(two, null)).toBe(false);
    });
    test('no board known: still a firmware install, nothing claimed about the files', () => {
        expect(firmwareInstallOf(null)).toEqual({kind: 'makerblocks', version: null, erases: false, descriptor: null});
    });
    test('startFirmwareInstall hands the VM the descriptor, null for the board\'s own', () => {
        const vm = {uploadFirmwareToPeripheral: jest.fn()};
        startFirmwareInstall(vm, 'makerblocks', firmwareInstallOf(C3));
        const alternative = firmwareInstallOf(MICROBIT, ALTERNATIVE);
        startFirmwareInstall(vm, 'bbcmicrobit', alternative);
        expect(vm.uploadFirmwareToPeripheral.mock.calls).toEqual([
            ['makerblocks', null, null],
            ['bbcmicrobit', null, alternative.descriptor]
        ]);
    });
});

describe('the upload window\'s mode in the modals state', () => {
    test('opened for an install it keeps the install; opened for a program, none', () => {
        const install = firmwareInstallOf(C3);
        let state = reducer(undefined, openUploadProgress(install)); // eslint-disable-line no-undefined
        expect(state.uploadProgress).toBe(true);
        expect(state.uploadProgressFirmware).toEqual(install);
        state = reducer(state, closeUploadProgress());
        expect(state.uploadProgress).toBe(false);
        state = reducer(state, openUploadProgress());
        expect(state.uploadProgressFirmware).toBeNull();
    });
    test('another window opening leaves it alone', () => {
        const install = firmwareInstallOf(C3);
        const state = reducer(reducer(undefined, openUploadProgress(install)), openFileManager()); // eslint-disable-line no-undefined
        expect(state.uploadProgressFirmware).toEqual(install);
    });
});
