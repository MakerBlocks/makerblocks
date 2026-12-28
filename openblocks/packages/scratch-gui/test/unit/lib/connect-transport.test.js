/**
 * OpenBlock / MakerBlocks: by USB cable, Bluetooth or Wi-Fi (docs/design-connect-flow.md decisions 35-46).
 */
import {
    CONNECT_BY, bluetoothReach, lastWay, needsCable, rememberWay, setUsesBluetoothBridge, transportFor,
    usesBluetoothBridge, wayOf, waysToConnect
} from '../../../src/lib/connect-transport';

const BOX = {id: 'spotpear-s3-lcd-128-box', features: ['wifi', 'ble', 'ble-direct', 'wifi-direct']};
const C3 = {id: 'spotpear-c3-minitv-144', features: ['wifi', 'ble', 'wifi-direct']};
const MICROBIT = {id: 'bbc-microbit', features: ['ble']};
const DESKTOP = {serial: {}, bluetooth: {}};

beforeEach(() => window.localStorage.clear());

describe('waysToConnect', () => {
    const missing = (manifest, options) => Object.fromEntries(
        waysToConnect(manifest, Object.assign({nav: DESKTOP, bridge: false}, options))
            .map(way => [way.kind, way.missing]));
    test('a card for each way, always in the same order', () => {
        expect(waysToConnect(MICROBIT, {nav: DESKTOP, bridge: false}).map(way => way.kind))
            .toEqual(['bluetooth', 'wifi', 'cable']);
    });
    test('what the board cannot do', () => {
        expect(missing(BOX)).toEqual({bluetooth: null, wifi: null, cable: null});
        expect(missing(C3)).toEqual({bluetooth: 'bridge', wifi: null, cable: null});
        expect(missing(MICROBIT)).toEqual({bluetooth: 'board', wifi: 'board', cable: null});
        expect(missing(C3, {bridge: true}).bluetooth).toBeNull();
    });
    test('without a board every way is open: the board that answers says what it is', () => {
        expect(missing(null)).toEqual({bluetooth: null, wifi: null, cable: null});
    });
    test('what the browser cannot do comes first', () => {
        expect(missing(MICROBIT, {nav: {serial: {}}}).bluetooth).toBe('browser');
        expect(missing(null, {nav: {bluetooth: {}}}).cable).toBe('browser');
        expect(missing(BOX, {nav: {usb: {}, bluetooth: {}}}).cable).toBeNull();
    });
    test('the bridge setting is read from the browser when not given', () => {
        const bluetooth = () => waysToConnect(C3, {nav: DESKTOP})[0].missing;
        expect(bluetooth()).toBe('bridge');
        setUsesBluetoothBridge(true);
        expect(usesBluetoothBridge()).toBe(true);
        expect(bluetooth()).toBeNull();
        setUsesBluetoothBridge(false);
        expect(window.localStorage.getItem('makerblocks.connect.bleBridge')).toBeNull();
    });
});

describe('bluetoothReach', () => {
    test('the board itself, a bridge, or either', () => {
        expect(bluetoothReach(BOX, false)).toBe('direct');
        expect(bluetoothReach(null, false)).toBe('direct');
        expect(bluetoothReach(BOX, true)).toBe('both');
        expect(bluetoothReach(C3, true)).toBe('bridge');
    });
});

describe('wayOf', () => {
    test('the card a connection belongs to', () => {
        expect(wayOf({transport: 'wifi', bluetooth: null, wifi: {name: 'makerblocks-1a2b'}})).toBe('wifi');
        expect(wayOf({transport: 'ble', bluetooth: {via: 'direct'}, wifi: null})).toBe('bluetooth');
        expect(wayOf({transport: 'serial', bluetooth: null, wifi: null})).toBe('cable');
        expect(wayOf(null)).toBe('cable');
    });
});

describe('transportFor', () => {
    test('Bluetooth is the BLE polyfill; the cable is Web Serial, or WebUSB where there is none', () => {
        expect(transportFor(CONNECT_BY.bluetooth, DESKTOP)).toBe('ble');
        expect(transportFor(CONNECT_BY.cable, DESKTOP)).toBe('serial');
        expect(transportFor(CONNECT_BY.cable, {usb: {}, bluetooth: {}})).toBe('usb');
        expect(transportFor(CONNECT_BY.wifi, DESKTOP)).toBe('wifi');
    });
    test('no answer leaves the choice to device-link', () => {
        expect(transportFor(null, DESKTOP)).toBeNull();
    });
});

describe('the way used last', () => {
    test('is kept per board, and for no board in particular', () => {
        expect(lastWay(BOX.id)).toBeNull();
        rememberWay(BOX.id, CONNECT_BY.bluetooth);
        expect(lastWay(BOX.id)).toBe('bluetooth');
        expect(lastWay(C3.id)).toBeNull();
        expect(lastWay(null)).toBe('bluetooth');
    });
    test('a stored value the panel does not know is ignored', () => {
        window.localStorage.setItem(`makerblocks.connect.${BOX.id}.last`, 'carrier-pigeon');
        expect(lastWay(BOX.id)).toBeNull();
    });
});

describe('needsCable', () => {
    const direct = {transport: 'ble', bluetooth: {via: 'direct', name: 'MakerBlocks-BOX-3F2A'}, wifi: null};
    const wifi = {transport: 'wifi', bluetooth: null, wifi: {name: 'makerblocks-1a2b', host: null}};
    test('a board reached over its own radio, unless its firmware can take the new one', () => {
        const features = ['wifi', 'ota'];
        [direct, wifi].forEach(connection => {
            expect(needsCable({connection, features})).toBe(true);
            expect(needsCable({connection, features, modules: {makerblocks_net: false}})).toBe(true);
            expect(needsCable({connection, features, modules: {makerblocks_net: true}})).toBe(false);
            // room for one firmware only
            expect(needsCable({connection, features: ['wifi'], modules: {makerblocks_net: true}})).toBe(true);
        });
    });
    test('not the cable itself, nor a bridge that drives the reset lines', () => {
        const bridge = {transport: 'ble', bluetooth: {via: 'bridge', name: 'MakerBlocks-Bridge-1C07'}, wifi: null};
        expect(needsCable({connection: bridge})).toBe(false);
        expect(needsCable({connection: {transport: 'serial', bluetooth: null, wifi: null}})).toBe(false);
        expect(needsCable(null)).toBe(false);
    });
});
