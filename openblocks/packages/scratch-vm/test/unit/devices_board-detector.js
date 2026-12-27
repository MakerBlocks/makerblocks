/**
 * devices/board-detector.js: identifying a board while none is selected, and opening its port for an install without
 * identifying it (docs/design-connect-flow.md decisions 40-46).
 */
const test = require('tap').test;
const {FakeSerialPort} = require('@makerblocks/device-link');
const VirtualMachine = require('../../src/virtual-machine');
const WebSerialLinkSocket = require('../../src/util/web-serial-link-socket');

global.window = global.window || global;

const vmWith = port => {
    const vm = new VirtualMachine();
    const asked = [];
    WebSerialLinkSocket.setPortProviderForTests(options => {
        asked.push(options);
        return Promise.resolve(port);
    });
    vm.runtime.getScratchLinkSocket = type => new WebSerialLinkSocket(type);
    return {vm, asked};
};
const next = (vm, event) => new Promise(resolve => vm.once(event, resolve));

test('without a board selected the detector says which one is on the port', async t => {
    const port = new FakeSerialPort({
        boardInfo: {
            board: 'spotpear-c3-minitv-144',
            machine: 'Spotpear C3-1.44 MiniTV (version 51c793e3bd)',
            version: '51c793e3bd',
            micropython: '1.24.1',
            api: '1.0.0',
            features: []
        },
        boardApi: {apiVersion: '1.0.0', modules: {}}
    });
    const {vm, asked} = vmWith(port);
    const id = vm.boardDetector();
    t.equal(id, 'boardDetector');
    t.equal(vm.boardDetector(), id, 'one detector');
    const verdict = next(vm, 'BOARD_COMPATIBILITY');
    vm.scanForPeripheral(id, false, {transport: 'serial'});
    const info = await verdict;
    t.equal(info.deviceId, id);
    t.equal(info.boardId, 'spotpear-c3-minitv-144');
    t.same(asked, [{transport: 'serial'}]);
    vm.disconnectPeripheral(id);
    t.equal(vm.runtime.capabilities.compatibility, null, 'nothing of it stays');
    t.end();
});

test('a micro:bit has only its banner to say what it is', async t => {
    const {vm} = vmWith(new FakeSerialPort({flat: true, machine: 'micro:bit with nRF52833', release: '2.1.2'}));
    const id = vm.boardDetector();
    const verdict = next(vm, 'BOARD_COMPATIBILITY');
    vm.scanForPeripheral(id, false, {});
    const info = await verdict;
    t.match(info, {state: 'unknown-build', machine: 'micro:bit with nRF52833', boardApi: null});
    vm.disconnectPeripheral(id);
    t.end();
});

test('{identify: false} opens the port and leaves the board alone', async t => {
    const port = new FakeSerialPort({});
    const {vm} = vmWith(port);
    const id = vm.boardDetector();
    let verdicts = 0;
    vm.on('BOARD_COMPATIBILITY', () => verdicts++);
    vm.scanForPeripheral(id, false, {identify: false});
    await new Promise(resolve => setTimeout(resolve, 200));
    t.equal(port.board.mode, 'friendly');
    t.equal(verdicts, 0);
    t.ok(port.readable, 'the port is open');
    vm.disconnectPeripheral(id);
    WebSerialLinkSocket.setPortProviderForTests(null);
    t.end();
});
