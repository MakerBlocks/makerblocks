import EventEmitter from 'events';
import React from 'react';
import {act, fireEvent, screen, waitFor} from '@testing-library/react';

import {renderWithIntl} from '../../helpers/intl-helpers.jsx';
import {BluetoothTest, WifiTest} from '../../../src/components/connection-test/connection-test.jsx';
import InstalledStep from '../../../src/components/connection-test/installed-step.jsx';
import {networkInForce, testWifi} from '../../../src/lib/connection-test';

const LINK = {
    name: 'makerblocks-1a2b',
    ssid: '',
    address: '',
    wifi: false,
    bluetooth: true,
    code: 'K7MR4X',
    bluetoothName: 'MakerBlocks-BOX128-1A2B',
    hotspot: ['MakerBlocks-1A2B', 'MAKEK7MR4X']
};

/** A VM whose board answers a Wi-Fi test with `answers`, in turn. */
const fakeVm = ({answers = [], connection = null, link = LINK, values = {}} = {}) => {
    const vm = new EventEmitter();
    const settings = Object.assign(
        {'ota-wifi': 'off', 'ota-ssid': link ? link.ssid : '', 'ota-password': null, 'ota-bluetooth': 'on'}, values);
    const board = {
        resumeProgram: jest.fn(() => Promise.resolve()),
        scanWifi: () => Promise.resolve({result: 'found', networks: [{ssid: 'Home', rssi: -50, secured: true}]})
    };
    board.testWifi = jest.fn(network => {
        const answer = answers.shift();
        if (answer instanceof Error) return Promise.reject(answer);
        if (answer.result === 'joined') {
            vm.runtime.boardLink = Object.assign({}, link, {wifi: true, ssid: network.ssid, address: answer.address});
        }
        return Promise.resolve(answer);
    });
    Object.assign(vm, {
        board,
        settings,
        boardSettings: draft => ({settings: Object.entries(Object.assign({}, settings, draft))
            .map(([id, value]) => ({id, value: value || '', known: value !== null}))}),
        setBoardSetting: (id, value) => {
            settings[id] = value;
        },
        runtime: {
            boardLink: link,
            capabilities: {compatibility: {boardApi: '1.11.0', firmwareVersion: 'cf62284688', connection}},
            peripheralExtensions: {box: board}
        }
    });
    return vm;
};
const JOINED = {result: 'joined', address: '192.168.1.57'};
/** Who is found: the board by its name, by its address, or neither. */
const looks = (name, address) => ({
    look: where => Promise.resolve((where.name ? name : address) ? {name: 'makerblocks-1a2b'} : null),
    sleep: () => Promise.resolve()
});
const text = id => screen.getByTestId(id).textContent;
const outcomeOf = id => screen.getByTestId(id).getAttribute('data-outcome');

describe('testWifi', () => {
    const network = {ssid: 'Home', password: 'secret'};

    test('keeps the network only once the board is on it', async () => {
        const vm = fakeVm({answers: [{result: 'password'}, JOINED]});
        expect(await testWifi(vm, 'box', network, looks(true, true))).toEqual({result: 'password'});
        expect(vm.settings['ota-ssid']).toBe('');
        const stages = [];
        const options = Object.assign({onStage: stage => stages.push(stage)}, looks(true, true));
        expect(await testWifi(vm, 'box', network, options))
            .toEqual({result: 'works', address: '192.168.1.57', host: 'makerblocks-1a2b.local'});
        expect(stages).toEqual(['board', 'computer']);
        expect(vm.settings).toMatchObject({'ota-ssid': 'Home', 'ota-password': 'secret'});
    });

    test('tells a board found by its address only from one this computer cannot reach', async () => {
        const vm = fakeVm({answers: [JOINED, JOINED]});
        expect((await testWifi(vm, 'box', network, looks(false, true))).result).toBe('addressOnly');
        expect((await testWifi(vm, 'box', network, looks(false, false))).result).toBe('unreachable');
    });

    test('a board that cannot be asked', async () => {
        const vm = fakeVm({answers: [new Error('The board is not connected')]});
        expect(await testWifi(vm, 'box', network, looks(true, true)))
            .toEqual({result: 'failed', detail: 'The board is not connected'});
    });

    test('uses the network of the Board settings, also one that is only typed in', () => {
        expect(networkInForce(fakeVm())).toBeNull();
        expect(networkInForce(fakeVm({values: {'ota-wifi': 'on', 'ota-ssid': 'Home', 'ota-password': 'pw'}})))
            .toEqual({ssid: 'Home', password: 'pw'});
        const school = fakeVm({link: Object.assign({}, LINK, {ssid: 'School', wifi: true})});
        expect(networkInForce(school)).toEqual({ssid: 'School', password: null});
        expect(networkInForce(school, {'ota-ssid': 'Cafe', 'ota-password': ''})).toEqual({ssid: 'Cafe', password: ''});
    });

    test('a password only the board knows is left alone, also in the settings', async () => {
        const vm = fakeVm({answers: [JOINED]});
        await testWifi(vm, 'box', {ssid: 'School', password: null}, looks(true, true));
        expect(vm.settings).toMatchObject({'ota-ssid': '', 'ota-password': null});
    });
});

describe('the screen after a firmware install', () => {
    const show = (vm, options) => {
        const onFinish = jest.fn();
        renderWithIntl(<InstalledStep
            boardName="SpotPear BOX"
            deviceId="box"
            options={options}
            vm={vm}
            onFinish={onFinish}
        />);
        return onFinish;
    };

    test('says everything about the board and can be left without a test', () => {
        const onFinish = show(fakeVm());
        ['SpotPear BOX', '1.11.0', 'cf62284688', 'makerblocks-1a2b.local', 'Not set up yet', 'MakerBlocks-BOX128-1A2B',
            'K7MR4X', 'MAKEK7MR4X', '192.168.4.1'].forEach(part => expect(text('installed-details')).toContain(part));
        expect(text('installed-test')).toBe('Test Wi-Fi');
        expect(text('installed-finish')).toBe('Finish, no test');
        fireEvent.click(screen.getByTestId('installed-finish'));
        expect(onFinish).toHaveBeenCalled();
    });

    test('a board without a network gets one; a wrong password can be corrected', async () => {
        const vm = fakeVm({answers: [{result: 'password'}, JOINED]});
        show(vm, looks(true, true));
        fireEvent.click(screen.getByTestId('installed-test'));
        expect(vm.board.testWifi).not.toHaveBeenCalled();
        expect(screen.getByTestId('installed-test').disabled).toBe(true);
        await act(async () => {
            fireEvent.click(screen.getByTestId('network-picker'));
            await Promise.resolve();
        });
        fireEvent.click(screen.getByTestId('network'));
        const password = screen.getByTestId('installed-password');
        expect(password.type).toBe('password');
        fireEvent.change(password, {target: {value: 'wrong'}});
        fireEvent.click(screen.getByTestId('installed-test'));
        expect(text('wifi-test-result')).toContain('The board joins Home');
        await waitFor(() => expect(outcomeOf('wifi-test-result')).toBe('password'));
        expect(text('installed-test')).toBe('Test again');
        expect(text('installed-finish')).toBe('Finish');
        fireEvent.change(password, {target: {value: 'secret'}});
        fireEvent.keyDown(password, {key: 'Enter'});
        await waitFor(() => expect(outcomeOf('wifi-test-result')).toBe('works'));
        expect(vm.board.testWifi).toHaveBeenLastCalledWith({ssid: 'Home', password: 'secret'});
        expect(text('wifi-test-result')).toContain('makerblocks-1a2b.local');
        expect(document.body.textContent).not.toContain('secret');
        expect(screen.queryByTestId('installed-test')).toBeNull();
        expect(screen.queryByTestId('installed-ssid')).toBeNull();
    });

    test('a known network is tested at once', async () => {
        const vm = fakeVm({answers: [JOINED], values: {'ota-wifi': 'on', 'ota-ssid': 'Home', 'ota-password': 'pw'}});
        show(vm, looks(false, false));
        fireEvent.click(screen.getByTestId('installed-test'));
        await waitFor(() => expect(outcomeOf('wifi-test-result')).toBe('unreachable'));
        expect(screen.queryByTestId('installed-ssid')).toBeNull();
        expect(text('installed-test')).toBe('Test again');
    });

    test('no test over the Wi-Fi it is connected with', () => {
        show(fakeVm({connection: {transport: 'wifi', wifi: {name: 'makerblocks-1a2b'}}}));
        expect(screen.queryByTestId('installed-test')).toBeNull();
        expect(text('installed-finish')).toBe('Finish');
    });
});

describe('the tests in the Board settings', () => {
    const HOME = {'ota-wifi': 'on', 'ota-ssid': 'Home', 'ota-password': 'pw'};
    const wifi = vm => renderWithIntl(<WifiTest
        deviceId="box"
        vm={vm}
    />);

    test('Wi-Fi: the network in force, and how it went', async () => {
        const vm = fakeVm({answers: [{result: 'notFound'}], values: HOME});
        wifi(vm);
        fireEvent.click(screen.getByTestId('wifi-test'));
        await waitFor(() => expect(outcomeOf('wifi-test-result')).toBe('notFound'));
        expect(vm.board.testWifi).toHaveBeenCalledWith({ssid: 'Home', password: 'pw'});
        expect(text('wifi-test-result')).toMatch(/Home.*2\.4 GHz/);
    });

    test.each([
        ['no board', {link: null, values: HOME}, /Connect the board/],
        ['no network', {values: {'ota-wifi': 'on'}}, /Fill in the name/],
        ['connected over Wi-Fi', {connection: {wifi: {name: 'x'}}, values: HOME}, /so it works/]
    ])('Wi-Fi with %s: the button says why not', (name, options, why) => {
        wifi(fakeVm(options));
        const button = screen.getByTestId('wifi-test');
        expect(button.disabled).toBe(true);
        expect(button.parentElement.textContent).toMatch(why);
    });

    test('Bluetooth: the board\'s name and code, and how it went', async () => {
        const attempt = jest.fn(() => Promise.resolve({result: 'works'}));
        renderWithIntl(<BluetoothTest
            attempt={attempt}
            vm={fakeVm()}
        />);
        await act(async () => {
            fireEvent.click(screen.getByTestId('bluetooth-test'));
            await Promise.resolve();
        });
        expect(attempt).toHaveBeenCalledWith({name: 'MakerBlocks-BOX128-1A2B', code: 'K7MR4X'});
        await waitFor(() => expect(outcomeOf('bluetooth-test-result')).toBe('works'));
    });

    test('Bluetooth that is off on the board is switched on first', () => {
        renderWithIntl(<BluetoothTest vm={fakeVm({link: Object.assign({}, LINK, {bluetooth: false})})} />);
        expect(screen.getByTestId('bluetooth-test').disabled).toBe(true);
        expect(screen.getByTestId('bluetooth-test').parentElement.textContent).toMatch(/Save this setting first/);
    });
});
