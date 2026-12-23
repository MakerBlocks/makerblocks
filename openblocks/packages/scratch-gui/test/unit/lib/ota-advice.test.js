import EventEmitter from 'events';

import {bluetoothPacks, installOtaAdvice, otaAdvice, otaSettings} from '../../../src/lib/ota-advice';

const BOX = {id: 'spotpear-s3-lcd-128-box', manifest: {features: ['ble-direct', 'wifi-direct']}};

const C3 = {id: 'spotpear-c3-minitv-144', manifest: {features: ['wifi', 'ble', 'wifi-direct']}};

const fakeVm = (values, board = BOX) => Object.assign(new EventEmitter(), {
    boardSettings: () => ({
        board,
        settings: Object.entries(values).map(([id, value]) => ({id, value, known: value !== null}))
    }),
    runtime: {
        packs: {
            forBoard: () => [{id: 'beacon'}, {id: 'neopixel'}],
            driverFor: ({id}) => (id === 'beacon' ? 'import time\nimport bluetooth\n' : '# no bluetooth here\n')
        }
    }
});

const block = (type, ssid, id = type) => ({
    id,
    type,
    tooltip: 'own',
    setTooltip (text) {
        this.tooltip = text;
    },
    isShadow: () => false,
    isInsertionMarker: () => false,
    getInputTargetBlock: () => (ssid === null ? {isShadow: () => false} :
        {isShadow: () => true, getFieldValue: () => ssid})
});

const HOME = {'ota-wifi': 'on', 'ota-ssid': 'Home', 'ota-bluetooth': 'on'};
const advise = (values, one, board) => {
    const vm = fakeVm(values, board);
    const ota = otaSettings(vm);
    return otaAdvice(one, ota, bluetoothPacks(vm, ota.boardId));
};

describe('blocks in the way of programming without the cable', () => {
    test('joining another network than the one of the Board settings, and only then', () => {
        expect(advise(HOME, block('spotpears3box_network_join', 'School'))).toMatch(/another Wi-Fi network/);
        expect(advise(HOME, block('spotpears3box_network_join', 'Home'))).toBeNull();
        // worked out while the program runs
        expect(advise(HOME, block('spotpears3box_network_join', null))).toBeNull();
        expect(advise(Object.assign({}, HOME, {'ota-wifi': 'off'}), block('spotpears3box_network_join', 'School')))
            .toBeNull();
        // no board is connected, but this browser has a network for its boards
        expect(advise(Object.assign({}, HOME, {'ota-wifi': null}), block('spotpears3box_network_join', 'School')))
            .toMatch(/another Wi-Fi network/);
        expect(advise({'ota-wifi': null}, block('spotpears3box_network_join', 'School'))).toBeNull();
    });

    test('messages between boards that need a channel of their own', () => {
        expect(advise(HOME, block('makerblocks_wireless_openWirelessCommunication', null))).toMatch(/channel/);
        expect(advise({}, block('makerblocks_wireless_openWirelessCommunication', null))).toBeNull();
        // these share the radio with the editor's link
        expect(advise(HOME, block('spotpears3box_messages_send', null))).toBeNull();
    });

    test('an extension whose driver takes Bluetooth, unless the board is not programmed that way', () => {
        expect(advise({}, block('beacon_start', null))).toMatch(/uses Bluetooth itself/);
        expect(advise({'ota-bluetooth': 'off'}, block('beacon_start', null))).toBeNull();
        expect(advise({}, block('neopixel_show', null))).toBeNull();
    });

    test('a board with memory for one radio: Bluetooth takes programming over Wi-Fi away', () => {
        const over = by => Object.assign(block('makerblocks_messages_send', null), {getFieldValue: () => by});
        expect(advise(HOME, over('bluetooth'), C3)).toMatch(/restarts the board without Wi-Fi/);
        expect(advise(HOME, over('wifi'), C3)).toBeNull();
        expect(advise({}, over('bluetooth'), C3)).toBeNull();
        expect(advise(HOME, over('bluetooth'))).toBeNull();
        expect(advise(HOME, block('beacon_start', null), C3)).toMatch(/or the board stops/);
        expect(advise({}, block('beacon_start', null), C3)).toBeNull();
    });

    test('a toast when it happens, not when a project opens; the tooltip as long as it holds', () => {
        jest.useFakeTimers();
        const vm = fakeVm(HOME);
        const join = block('spotpears3box_network_join', 'School');
        const blocks = [join];
        let listener;
        const workspace = {
            getAllBlocks: () => blocks,
            addChangeListener: fn => {
                listener = fn;
            },
            removeChangeListener: jest.fn()
        };
        const announce = jest.fn();
        const stop = installOtaAdvice({Events: {UI: 'ui', FINISHED_LOADING: 'loaded'}}, workspace, vm, announce);
        jest.runAllTimers();
        expect(join.tooltip).toMatch(/^⚠ The editor programs/);
        expect(announce).not.toHaveBeenCalled();
        blocks.push(block('spotpears3box_network_join', 'Office', 'second'));
        listener({type: 'create'});
        jest.runAllTimers();
        listener({type: 'move'});
        jest.runAllTimers();
        expect(announce).toHaveBeenCalledTimes(1);
        join.getInputTargetBlock = () => ({isShadow: () => true, getFieldValue: () => 'Home'});
        listener({type: 'change'});
        jest.runAllTimers();
        expect(join.tooltip).toBe('own');
        stop();
        expect(vm.listenerCount('BOARD_SETTINGS_CHANGED')).toBe(0);
        jest.useRealTimers();
    });
});
