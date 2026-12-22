import React from 'react';
import {act, fireEvent} from '@testing-library/react';
import EventEmitter from 'events';
import {loadBundledBoards} from '@makerblocks/boards';

import {renderWithIntl} from '../../helpers/intl-helpers.jsx';
import {
    ChangeFirmwareBase, ChangeFirmwareButtonBase
} from '../../../src/components/change-firmware/change-firmware.jsx';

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
        <ChangeFirmwareButtonBase
            compact
            {...props}
        />
        <ChangeFirmwareBase
            {...props}
            onOpenUploadProgress={onOpenUploadProgress}
            onSetRealtimeConnection={jest.fn()}
        />
    </React.Fragment>);
    act(() => {
        fireEvent.click(view.getByTestId('firmware-type-button'));
    });
    return Object.assign(view, {onOpenUploadProgress, note: () => document.querySelector('[data-note]').dataset.note});
};

describe('Change firmware version', () => {
    test('no button for a board with one firmware', () => {
        const vm = fakeVm({id: 'c3', deviceId: 'c3', written: {variants: []}, variant: null}, null);
        const {container} = renderWithIntl(<ChangeFirmwareButtonBase
            deviceId={DEVICE}
            vm={vm}
        />);
        expect(container.innerHTML).toBe('');
    });

    test('over USB the other type is installed, after the warning that the files go', () => {
        const vm = fakeVm(board(), {firmwareType: 'standard', connection: {transport: 'serial'}});
        const {getByTestId, note, onOpenUploadProgress, queryByTestId} = open(vm);
        expect(getByTestId('firmware-type-button').textContent).toBe('Firmware: Standard');
        expect(note()).toBe('running');
        expect(getByTestId('change-firmware-install').disabled).toBe(true);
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
