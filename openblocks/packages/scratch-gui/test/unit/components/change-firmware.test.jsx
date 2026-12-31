import React from 'react';
import {act, cleanup, fireEvent} from '@testing-library/react';
import EventEmitter from 'events';
import {loadBundledBoards} from '@makerblocks/boards';

import {openChangeFirmware} from '../../../src/lib/boards/firmware-types';
import {renderWithIntl} from '../../helpers/intl-helpers.jsx';
import {ChangeFirmwareBase, ChangeFirmwareButton} from '../../../src/components/change-firmware/change-firmware.jsx';

jest.mock('../../../src/containers/modal.jsx', () => ({
    __esModule: true,
    default: ({children}) => <div>{children}</div> // eslint-disable-line react/prop-types
}));

const bundled = loadBundledBoards().find(({id}) => id === 'makergo-esp32c3-supermini');
const DEVICE = bundled.manifest.deviceId;

/** The board with both of its firmware types released. */
const board = () => {
    const written = JSON.parse(JSON.stringify(bundled.manifest));
    written.firmware.alternatives = [{
        id: 'wireless',
        name: 'Wireless updates',
        version: 'abc_wireless',
        release: 'x',
        images: [{name: 'app', addr: '0x10000', url: 'firmware/abc_wireless/micropython.bin'}]
    }];
    delete written.variants[0].status;
    return {id: bundled.id, deviceId: DEVICE, written, manifest: written, variant: 'standard', baseUrl: null};
};

const fakeVm = (entry, compatibility) => Object.assign(new EventEmitter(), {
    runtime: {
        analysisRealDeviceId: id => id,
        boards: {get: id => (id === DEVICE ? entry : null)},
        capabilities: {
            report: null,
            compatibility,
            checking: false,
            uploadBlock: () => ({blocked: false, reasons: [], opcodes: []})
        }
    },
    uploadFirmwareToPeripheral: jest.fn(),
    setBoardVariant: jest.fn(() => Promise.resolve(true))
});

const open = (vm, connected = true) => {
    const onOpenUploadProgress = jest.fn();
    const props = {deviceId: DEVICE, peripheralName: connected ? 'SuperMini' : null, vm};
    const view = renderWithIntl(<React.Fragment>
        <ChangeFirmwareButton
            {...props}
        />
        <ChangeFirmwareBase
            {...props}
            onOpenUploadProgress={onOpenUploadProgress}
            onSetRealtimeConnection={jest.fn()}
        />
    </React.Fragment>);
    act(() => {
        fireEvent.click(view.getByTestId('change-firmware-button'));
    });
    return Object.assign(view, {onOpenUploadProgress, note: () => document.querySelector('[data-note]').dataset.note});
};

describe('the Firmware window, of a board with firmware types', () => {
    test('no button for a board with one firmware', () => {
        const vm = fakeVm({id: 'c3', deviceId: 'c3', written: {variants: []}, variant: null}, null);
        const {container} = renderWithIntl(<ChangeFirmwareButton
            deviceId={DEVICE}
            vm={vm}
        />);
        expect(container.innerHTML).toBe('');
    });

    test('over USB the other type is installed, after the warning that the files go', () => {
        const vm = fakeVm(board(), {firmwareType: 'standard', connection: {transport: 'serial'}});
        const {getByTestId, note, onOpenUploadProgress, queryByTestId} = open(vm);
        expect(queryByTestId('change-firmware-install')).toBeNull();
        expect(note()).toBe('keeps-files');
        expect(getByTestId('firmware-reinstall').textContent).toBe('Reflash');
        fireEvent.click(getByTestId('change-firmware-wireless'));
        expect(note()).toBe('erases');
        fireEvent.click(getByTestId('change-firmware-install'));
        expect(onOpenUploadProgress).toHaveBeenCalledWith(expect.objectContaining({
            version: 'abc_wireless', erases: true
        }));
        const [id, files, descriptor] = vm.uploadFirmwareToPeripheral.mock.calls[0];
        expect([id, files, descriptor.version]).toEqual([DEVICE, null, 'abc_wireless']);
        expect(queryByTestId('change-firmware')).toBeNull();
    });

    test.each([
        ['Wi-Fi', {transport: 'wifi', wifi: {host: 'makerblocks-1a2b.local'}}],
        ['Bluetooth', {transport: 'ble', bluetooth: {via: 'direct', name: 'x'}}]
    ])('over %s it says to use the USB cable', (_, connection) => {
        const {getByTestId, note} = open(fakeVm(board(), {firmwareType: 'wireless', connection}));
        fireEvent.click(getByTestId('change-firmware-standard'));
        expect(note()).toBe('wireless');
        expect(document.querySelector('[data-note]').textContent).toContain('Use the USB cable');
        expect(getByTestId('change-firmware-install').disabled).toBe(true);
    });

    test('with no board connected the type is chosen for the blocks', () => {
        const vm = fakeVm(board(), null);
        const {getByTestId, note, queryByTestId} = open(vm, false);
        expect(queryByTestId('change-firmware-install')).toBeNull();
        fireEvent.click(getByTestId('change-firmware-wireless'));
        expect(note()).toBe('offline');
        fireEvent.click(getByTestId('change-firmware-choose'));
        expect(vm.setBoardVariant).toHaveBeenCalledWith(DEVICE, 'wireless');
    });

    test('a type that is not released cannot be installed', () => {
        const entry = Object.assign(board(), {written: bundled.manifest});
        const {getByTestId, note} = open(fakeVm(entry, {firmwareType: 'standard', connection: null}));
        fireEvent.click(getByTestId('change-firmware-wireless'));
        expect(note()).toBe('unreleased');
        expect(getByTestId('change-firmware-install').disabled).toBe(true);
    });
});

describe('the Firmware window, of a board with one firmware', () => {
    const c3 = () => {
        const {id, manifest} = loadBundledBoards().find(entry => entry.id === 'spotpear-c3-minitv-144');
        return {id, deviceId: DEVICE, written: manifest, manifest, baseUrl: null};
    };
    const show = (entry, compatibility, connected = true) => {
        const vm = fakeVm(entry, compatibility && Object.assign({
            state: 'compatible', boardId: entry.id, features: entry.manifest.features
        }, compatibility));
        const onOpenUploadProgress = jest.fn();
        const onSetRealtimeConnection = jest.fn();
        const view = renderWithIntl(<ChangeFirmwareBase
            deviceId={DEVICE}
            peripheralName={connected ? 'a board' : null}
            vm={vm}
            onOpenUploadProgress={onOpenUploadProgress}
            onSetRealtimeConnection={onSetRealtimeConnection}
        />);
        act(() => openChangeFirmware());
        const note = () => (view.container.querySelector('[data-note]') || {dataset: {}}).dataset.note;
        return Object.assign(view, {vm, onOpenUploadProgress, onSetRealtimeConnection, note});
    };

    test('without a connected board there is nothing to show', () => {
        expect(show(c3(), null, false).queryByTestId('change-firmware')).toBeNull();
    });

    test('up to date: Reflash writes the board\'s own firmware again and keeps the files', () => {
        const {firmware} = c3().manifest;
        const {getByTestId, note, onOpenUploadProgress, onSetRealtimeConnection, vm} =
            show(c3(), {firmwareVersion: firmware.version, expectedVersion: firmware.version});
        expect(getByTestId('firmware-verdict').textContent).toBe('Your board is up to date');
        expect(note()).toBe('keeps-files');
        expect(getByTestId('firmware-reinstall').textContent).toBe('Reflash');
        fireEvent.click(getByTestId('firmware-reinstall'));
        expect(vm.uploadFirmwareToPeripheral).toHaveBeenCalledWith(DEVICE, null, null);
        expect(onSetRealtimeConnection).toHaveBeenCalledWith(false);
        expect(onOpenUploadProgress).toHaveBeenCalledWith(expect.objectContaining({
            version: firmware.version, erases: false
        }));
    });

    test.each([
        ['older', {state: 'older'}, 'Update recommended', 'Update board'],
        ['too old', {state: 'incompatible'}, 'This board needs an update', 'Update board'],
        ['newer', {boardNewer: true}, 'Your board is newer than this editor', 'Install older']
    ])('a board with %s firmware', (_, compatibility, verdict, button) => {
        const {getByTestId} = show(c3(), compatibility);
        expect(getByTestId('firmware-verdict').textContent).toBe(verdict);
        expect(getByTestId('firmware-reinstall').textContent).toBe(button);
    });

    test('firmware that moves the files says that they go', () => {
        const features = c3().manifest.features.filter(feature => feature !== 'ota');
        expect(show(c3(), {features}).note()).toBe('reinstall-erases');
    });

    test('over Wi-Fi: installed there by a board that can take it, else with the cable', () => {
        const connection = {transport: 'wifi', wifi: {host: 'makerblocks-1a2b.local'}};
        const able = show(c3(), {connection, modules: {makerblocks_net: true}});
        expect(able.getByTestId('firmware-reinstall').disabled).toBe(false);
        able.unmount();
        const unable = show(c3(), {connection, modules: {}});
        expect(unable.getByTestId('connect-needs-cable')).toBeTruthy();
        expect(unable.getByTestId('firmware-reinstall').disabled).toBe(true);
    });

    test('a board with an ESP32 can become a Bluetooth adapter, with the cable', () => {
        const {baseUrl, id, manifest} = loadBundledBoards().find(entry => entry.id === 'esp32-wroom-32e');
        const entry = {id, deviceId: DEVICE, written: manifest, manifest, baseUrl: baseUrl || null};
        const {getByTestId, onOpenUploadProgress, vm} = show(entry, {});
        fireEvent.click(getByTestId('install-bluetooth-adapter'));
        expect(onOpenUploadProgress).toHaveBeenCalledWith(expect.objectContaining({kind: 'bluetoothAdapter'}));
        expect(vm.uploadFirmwareToPeripheral.mock.calls[0][2].version)
            .toBe(manifest.firmware.alternatives[0].version);
        cleanup();
        const wireless = show(entry, {connection: {transport: 'wifi', wifi: {host: 'x'}}, modules: {}});
        expect(wireless.getByTestId('install-bluetooth-adapter').disabled).toBe(true);
        cleanup();
        expect(show(c3(), {}).queryByTestId('install-bluetooth-adapter')).toBeNull();
    });

    test('a board without a released firmware has nothing to install', () => {
        const entry = c3();
        entry.manifest = Object.assign({}, entry.manifest, {firmware: null});
        const {getByTestId, note} = show(entry, {});
        expect(note()).toBe('unreleased');
        expect(getByTestId('firmware-reinstall').disabled).toBe(true);
    });

    test('a micro:bit V2 on the official firmware is offered the MakerBlocks micro:bit firmware', () => {
        const alternative = {
            id: 'makerblocks',
            name: 'MakerBlocks micro:bit firmware',
            version: 'abi1',
            abi: 1,
            release: 'fw-bbc-microbit-abi1',
            requires: ['v2'],
            images: [{name: 'v2', url: 'firmware/abi1/makerblocks.hex', usbBoardIds: ['9903']}]
        };
        const entry = {
            id: 'bbc-microbit',
            baseUrl: 'static/boards/bbc-microbit/',
            manifest: {
                id: 'bbc-microbit',
                name: 'BBC micro:bit',
                connection: {transport: 'serial'},
                firmware: {
                    version: '1.1.1_2.1.2',
                    flasher: 'daplink',
                    release: 'fw-bbc-microbit-1.1.1_2.1.2',
                    images: [{name: 'v2', url: 'firmware/1.1.1_2.1.2/v2.hex', usbBoardIds: ['9903']}],
                    alternatives: [alternative]
                }
            }
        };
        entry.written = entry.manifest;
        const microbit = machine => show(entry, {
            reason: `${machine}, MicroPython 2.1.2.`, machine, features: []
        });
        const {getByTestId, container, onOpenUploadProgress, onSetRealtimeConnection, unmount, vm} =
            microbit('micro:bit with nRF52833');
        expect(getByTestId('firmware-reinstall').textContent).toBe('Reflash');
        expect(container.querySelector('[data-note]').textContent).toContain('erases every file on the micro:bit');
        const section = container.querySelector('[data-makerblocks-firmware]');
        expect(section.getAttribute('data-makerblocks-firmware')).toBe('offer');
        expect(section.textContent).toContain('also loads MakeCode extensions with C++. For the micro:bit V2 only.');
        expect(getByTestId('install-makerblocks-firmware-erases').textContent)
            .toBe('Installing erases every file on the micro:bit: the program and any files saved on it.');
        fireEvent.click(getByTestId('install-makerblocks-firmware'));
        const [deviceId, files, descriptor] = vm.uploadFirmwareToPeripheral.mock.calls[0];
        expect([deviceId, files]).toEqual([DEVICE, null]);
        expect(descriptor.images.map(image => image.url)).toEqual(['static/boards/bbc-microbit/firmware/abi1/makerblocks.hex']);
        expect(onSetRealtimeConnection).toHaveBeenCalledWith(false);
        // the upload window opens in its firmware mode, for this firmware, and says the board's files go
        expect(onOpenUploadProgress).toHaveBeenCalledWith({
            kind: 'makerblocksMicrobit',
            version: 'abi1',
            erases: true,
            descriptor
        });
        unmount();

        const installed = microbit('micro:bit with nRF52833 (MakerBlocks ABI 1)');
        expect(installed.container.querySelector('[data-makerblocks-firmware]').textContent)
            .toContain('runs the MakerBlocks micro:bit firmware (MakerBlocks ABI 1)');
        expect(installed.queryByTestId('install-makerblocks-firmware')).toBeNull();
        expect(installed.queryByTestId('install-makerblocks-firmware-erases')).toBeNull();
        installed.unmount();

        const v1 = microbit('micro:bit with nRF51822');
        expect(v1.container.querySelector('[data-makerblocks-firmware]')).toBeNull();
    });
});
