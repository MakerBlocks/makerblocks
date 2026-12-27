import React from 'react';
import {act, fireEvent} from '@testing-library/react';
import EventEmitter from 'events';

import {renderWithIntl} from '../../helpers/intl-helpers.jsx';
import {BoardInfoBase} from '../../../src/components/board-info/board-info.jsx';
import {openBoardInfo} from '../../../src/lib/board-info';
import {onOpenChangeFirmware} from '../../../src/lib/boards/firmware-types';

jest.mock('../../../src/containers/modal.jsx', () => ({
    __esModule: true,
    default: ({children}) => <div>{children}</div> // eslint-disable-line react/prop-types
}));

const compatibility = {
    state: 'compatible',
    reason: 'Your board is compatible.',
    boardName: 'Spotpear C3-1.44 MiniTV',
    firmwareVersion: 'abc123',
    built: '2026-09-10',
    boardApi: '1.7.0',
    manifestApi: '1.7.0',
    features: ['display-128x128', 'led']
};
const fakeVm = (verdict = compatibility) => {
    const vm = new EventEmitter();
    vm.runtime = {
        capabilities: {report: null, compatibility: verdict, checking: false, uploadBlock: () => ({blocked: false, reasons: [], opcodes: []})},
        boards: {get: () => ({manifest: {name: 'SpotPear C3-1.44', firmware: {version: 'def456', apiVersion: '1.7.0', built: '2026-09-11'}}})}
    };
    return vm;
};
const show = (vm, peripheralName = 'Spotpear C3-1.44 MiniTV') => {
    const view = renderWithIntl(<BoardInfoBase
        deviceId="makerblocks"
        peripheralName={peripheralName}
        vm={vm}
    />);
    expect(view.queryByTestId('board-info')).toBeNull();
    act(() => openBoardInfo());
    return view;
};

describe('the Board information window', () => {
    test('there is none while no board is connected, and it does not come up by itself with the next one', () => {
        const offline = show(fakeVm(), null);
        expect(offline.queryByTestId('board-info')).toBeNull();
        offline.unmount();
        const vm = fakeVm();
        const view = show(vm);
        expect(view.getByTestId('board-info')).toBeTruthy();
        const say = verdict => act(() => {
            vm.runtime.capabilities.compatibility = verdict;
            vm.emit('BOARD_COMPATIBILITY');
        });
        say(null);
        expect(view.queryByTestId('board-info')).toBeNull();
        say(compatibility);
        expect(view.queryByTestId('board-info')).toBeNull();
    });

    test('it shows the versions and features of the connected board, and leads to its firmware', () => {
        const {getByTestId, queryByTestId} = show(fakeVm());
        expect(getByTestId('version-board-image').textContent).toBe('abc123');
        expect(getByTestId('version-editor-image').textContent).toBe('def456');
        expect(getByTestId('version-board-api').textContent).toBe('1.7.0');
        expect(getByTestId('board-info-features').textContent).toContain('display-128x128, led');
        expect(getByTestId('board-info').textContent).toContain('Your board is compatible.');
        const firmware = jest.fn();
        const stop = onOpenChangeFirmware(firmware);
        fireEvent.click(getByTestId('board-info-firmware'));
        stop();
        expect(firmware).toHaveBeenCalledTimes(1);
        expect(queryByTestId('board-info')).toBeNull();
    });

    test('where the board is found comes first: the network with its name on it, Bluetooth, and the code', () => {
        const vm = fakeVm();
        vm.runtime.boardLink = {
            name: 'makerblocks-1a2b',
            ssid: 'Home',
            address: '192.168.1.57',
            wifi: true,
            bluetooth: true,
            code: 'K7MR4X',
            bluetoothName: 'MakerBlocks-BOX128-1A2B',
            hotspot: ['MakerBlocks-1A2B', 'MAKEK7MR4X']
        };
        const {getByTestId, queryByTestId} = show(vm);
        expect(getByTestId('board-link-wifi').textContent).toBe('Homemakerblocks-1a2b.local192.168.1.57');
        expect(getByTestId('board-link-bluetooth').textContent).toBe('MakerBlocks-BOX128-1A2B');
        expect(getByTestId('board-link-code').textContent).toBe('K7MR4X');
        const text = getByTestId('board-info').textContent;
        expect(text.indexOf('K7MR4X')).toBeLessThan(text.indexOf('abc123'));

        const change = changes => act(() => {
            vm.runtime.boardLink = changes && Object.assign({}, vm.runtime.boardLink, changes);
            vm.emit('BOARD_LINK', vm.runtime.boardLink);
        });
        change({address: '', bluetooth: false, code: ''});
        expect(getByTestId('board-link-no-address').textContent).toMatch(/SSID/);
        expect(queryByTestId('board-link-bluetooth')).toBeNull();
        expect(getByTestId('board-link-code').textContent).toMatch(/anyone/);
        change({wifi: false});
        expect(getByTestId('board-link').textContent).toMatch(/needs the USB cable/);
        change(null);
        expect(queryByTestId('board-link')).toBeNull();
    });
});
