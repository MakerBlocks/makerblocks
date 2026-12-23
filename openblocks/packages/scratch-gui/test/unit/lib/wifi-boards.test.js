import EventEmitter from 'events';

import {followBoards, forgetBoard, knownOnWifi, saveBoard, savedBluetoothCodes, savedBoards} from '../../../src/lib/wifi-boards';
import {whereIs} from '../../../src/components/connection-modal/wifi-boards.jsx';

beforeEach(() => window.localStorage.clear());

describe('the boards this browser can reach over Wi-Fi', () => {
    test('the last used first; what a board does not say stays', () => {
        saveBoard({name: 'makerblocks-1a2b', address: '192.168.1.57', code: '12345678', boardId: 'box'});
        saveBoard({name: 'robot', address: '', code: '1', boardId: null});
        saveBoard({name: 'makerblocks-1a2b', address: '', code: '12345678'});
        expect(savedBoards()).toEqual([
            {name: 'makerblocks-1a2b', address: '192.168.1.57', code: '12345678', boardId: 'box'},
            {name: 'robot', code: '1'}
        ]);
        forgetBoard({name: 'robot'});
        expect(savedBoards()).toHaveLength(1);
    });

    test('a broken list is an empty one', () => {
        window.localStorage.setItem('makerblocks.wifiBoards', '{"a":');
        expect(savedBoards()).toEqual([]);
        window.localStorage.setItem('makerblocks.wifiBoards', '[null, {}, {"address": "1.2.3.4"}]');
        expect(savedBoards()).toEqual([{address: '1.2.3.4'}]);
    });

    test('a connected board says how to reach it, or that its Wi-Fi is off: its name is kept either way', () => {
        const runtime = new EventEmitter();
        runtime.boards = {get: id => ({id: `board of ${id}`})};
        runtime.analysisRealDeviceId = id => id;
        const stop = followBoards({runtime});
        const link = {deviceId: 'spotpears3box', name: 'makerblocks-1a2b', address: '', code: '12345678', wifi: true};
        runtime.emit('BOARD_LINK', link);
        expect(savedBoards()).toEqual([
            {name: 'makerblocks-1a2b', code: '12345678', boardId: 'board of spotpears3box', wifi: true}
        ]);
        expect(knownOnWifi('board of spotpears3box')).toBe(true);
        expect(knownOnWifi('another board')).toBe(false);
        runtime.emit('BOARD_LINK', Object.assign({}, link, {wifi: false, code: ''}));
        expect(savedBoards()).toEqual([
            {name: 'makerblocks-1a2b', code: '12345678', boardId: 'board of spotpears3box', wifi: false}
        ]);
        expect(knownOnWifi('board of spotpears3box')).toBe(false);
        stop();
        expect(runtime.listenerCount('BOARD_LINK')).toBe(0);
    });

    test('the code of a board is kept by its Bluetooth name, for the connection over Bluetooth', () => {
        const runtime = new EventEmitter();
        const stop = followBoards({runtime});
        const say = (bluetoothName, code) =>
            runtime.emit('BOARD_LINK', {name: 'makerblocks-1a2b', wifi: false, bluetoothName, code});
        say('MakerBlocks-BOX128-1A2B', 'K7MR4X');
        say('', 'AAAAAA'); // a board that is not programmed over Bluetooth
        say('MakerBlocks-AIDOG-14CA', '');
        expect(savedBluetoothCodes()).toEqual({'MakerBlocks-BOX128-1A2B': 'K7MR4X'});
        say('MakerBlocks-BOX128-1A2B', 'CCCCCC');
        expect(savedBluetoothCodes()).toEqual({'MakerBlocks-BOX128-1A2B': 'CCCCCC'});
        stop();
        window.localStorage.setItem('makerblocks.bluetoothCodes', '[1');
        expect(savedBluetoothCodes()).toEqual({});
    });

    test('what a person types: a name, with or without .local, an address, or the whole link', () => {
        expect(whereIs(' makerblocks-1a2b ')).toEqual({name: 'makerblocks-1a2b', address: null});
        expect(whereIs('http://robot.local/')).toEqual({name: 'robot', address: null});
        expect(whereIs('192.168.4.1')).toEqual({name: null, address: '192.168.4.1'});
    });
});
