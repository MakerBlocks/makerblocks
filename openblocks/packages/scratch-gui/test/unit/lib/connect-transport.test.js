/**
 * OpenBlock / MakerBlocks: by USB cable or Bluetooth (docs/design-connect-flow.md decisions 35-39).
 */
import {
    CONNECT_BY, asksFirst, forgetChoice, needsCable, offersTransportChoice, rememberChoice, rememberedChoice,
    setUsesBluetoothBridge, transportFor, usesBluetoothBridge, waysToConnect
} from '../../../src/lib/connect-transport';

const BOX = {id: 'spotpear-s3-lcd-128-box', features: ['wifi', 'ble', 'ble-direct']};
const C3 = {id: 'spotpear-c3-lcd-142', features: ['wifi', 'ble']};
const DESKTOP = {serial: {}, bluetooth: {}};

beforeEach(() => window.localStorage.clear());

describe('asksFirst', () => {
    const choice = (ways, last = null, remember = false) => ({ways, last, remember});
    test('with Bluetooth among the ways, unless the answer is remembered', () => {
        expect(asksFirst(choice(['cable', 'bluetooth', 'wifi']), false)).toBe(true);
        expect(asksFirst(choice(['cable', 'bluetooth'], 'cable', true), false)).toBe(false);
        expect(asksFirst(null, true)).toBe(false);
    });
    test('by cable or Wi-Fi only once such a board was on Wi-Fi', () => {
        expect(asksFirst(choice(['cable', 'wifi']), false)).toBe(false);
        expect(asksFirst(choice(['cable', 'wifi']), true)).toBe(true);
        expect(asksFirst(choice(['cable', 'wifi'], 'wifi'), false)).toBe(true);
    });
});

describe('offersTransportChoice', () => {
    test('a board with Bluetooth of its own, in a browser with both routes', () => {
        expect(offersTransportChoice(BOX, {nav: DESKTOP, bridge: false})).toBe(true);
        expect(offersTransportChoice(BOX, {nav: {usb: {}, bluetooth: {}}, bridge: false})).toBe(true);
    });
    test('a board without it only when the person uses a bridge', () => {
        expect(offersTransportChoice(C3, {nav: DESKTOP, bridge: false})).toBe(false);
        expect(offersTransportChoice(C3, {nav: DESKTOP, bridge: true})).toBe(true);
    });
    test('nothing to ask when the browser has one route', () => {
        expect(offersTransportChoice(BOX, {nav: {serial: {}}, bridge: true})).toBe(false);
        expect(offersTransportChoice(BOX, {nav: {bluetooth: {}}, bridge: true})).toBe(false);
        expect(offersTransportChoice(null, {nav: DESKTOP, bridge: true})).toBe(false);
    });
    test('the bridge setting is read from the browser when not given', () => {
        expect(offersTransportChoice(C3, {nav: DESKTOP})).toBe(false);
        setUsesBluetoothBridge(true);
        expect(usesBluetoothBridge()).toBe(true);
        expect(offersTransportChoice(C3, {nav: DESKTOP})).toBe(true);
        setUsesBluetoothBridge(false);
        expect(window.localStorage.getItem('makerblocks.connect.bleBridge')).toBeNull();
    });
});

describe('transportFor', () => {
    test('Bluetooth is the BLE polyfill; the cable is Web Serial, or WebUSB where there is none', () => {
        expect(transportFor(CONNECT_BY.bluetooth, DESKTOP)).toBe('ble');
        expect(transportFor(CONNECT_BY.cable, DESKTOP)).toBe('serial');
        expect(transportFor(CONNECT_BY.cable, {usb: {}, bluetooth: {}})).toBe('usb');
    });
    test('no answer leaves the choice to device-link', () => {
        expect(transportFor(null, DESKTOP)).toBeNull();
    });
});

describe('the remembered answer', () => {
    test('is kept per board', () => {
        expect(rememberedChoice(BOX.id)).toEqual({last: null, remember: false});
        rememberChoice(BOX.id, CONNECT_BY.bluetooth, true);
        expect(rememberedChoice(BOX.id)).toEqual({last: 'bluetooth', remember: true});
        expect(rememberedChoice(C3.id)).toEqual({last: null, remember: false});
    });
    test('"Connect another way" asks again but keeps the last answer marked', () => {
        rememberChoice(BOX.id, CONNECT_BY.cable, true);
        forgetChoice(BOX.id);
        expect(rememberedChoice(BOX.id)).toEqual({last: 'cable', remember: false});
    });
    test('a stored value the dialog does not know is ignored', () => {
        window.localStorage.setItem(`makerblocks.connect.${BOX.id}.last`, 'carrier-pigeon');
        expect(rememberedChoice(BOX.id).last).toBeNull();
    });
});

describe('needsCable', () => {
    const box = {id: 'spotpear-s3-lcd-128-box', features: ['ota']};
    const direct = {transport: 'ble', bluetooth: {via: 'direct', name: 'MakerBlocks-BOX-3F2A'}, wifi: null};
    const wifi = {transport: 'wifi', bluetooth: null, wifi: {name: 'makerblocks-1a2b', host: null}};
    test('a board reached over its own radio, unless its firmware can take the new one', () => {
        [direct, wifi].forEach(connection => {
            expect(needsCable({connection}, box)).toBe(true);
            expect(needsCable({connection, modules: {makerblocks_net: false}}, box)).toBe(true);
            expect(needsCable({connection, modules: {makerblocks_net: true}}, box)).toBe(false);
            // room for one firmware only
            expect(needsCable({connection, modules: {makerblocks_net: true}}, {features: []})).toBe(true);
        });
    });
    test('not the cable itself, nor a bridge that drives the reset lines', () => {
        const bridge = {transport: 'ble', bluetooth: {via: 'bridge', name: 'MakerBlocks-Bridge-1C07'}, wifi: null};
        expect(needsCable({connection: bridge}, box)).toBe(false);
        expect(needsCable({connection: {transport: 'serial', bluetooth: null, wifi: null}}, box)).toBe(false);
        expect(needsCable(null, box)).toBe(false);
    });
});

describe('waysToConnect', () => {
    test('what the browser and the board have in common, the cable first', () => {
        const box = {id: 'box', features: ['ble-direct', 'wifi-direct']};
        expect(waysToConnect(box, {nav: DESKTOP, bridge: false})).toEqual(['cable', 'bluetooth', 'wifi']);
        // Firefox and Safari: neither USB nor Bluetooth
        expect(waysToConnect(box, {nav: {}, bridge: false})).toEqual(['wifi']);
        expect(waysToConnect(C3, {nav: DESKTOP, bridge: false})).toEqual(['cable']);
        expect(transportFor(CONNECT_BY.wifi, DESKTOP)).toBe('wifi');
    });
});
