/**
 * OpenBlock / MakerBlocks: loading a project while a board is connected. A project for the same board keeps the
 * connection (the board goes on running; a reconnect would reset it), one for another board or for no board
 * disconnects it as before.
 */
const path = require('path');
const {test} = require('tap');

const VirtualMachine = require('../../src/virtual-machine');
const makeTestStorage = require('../fixtures/make-test-storage');
const readFileToBuffer = require('../fixtures/readProjectFile').readFileToBuffer;

const defaultProject = path.resolve(__dirname, '../fixtures/default.sb3');

/**
 * A stand-in for the serial link of a connected board.
 * @returns {object} the link: `connected`, and how often it was disconnected
 */
const connectedLink = () => {
    const link = {
        connected: true,
        disconnects: 0,
        isConnected: () => link.connected,
        disconnect: () => {
            link.disconnects += 1;
            link.connected = false;
        }
    };
    return link;
};

/**
 * A VM with the default project and the C3 loaded and connected.
 * @returns {Promise<{vm: VirtualMachine, link: object, peripheral: object}>} the VM, the link and the peripheral
 */
const connectedC3 = async () => {
    const vm = new VirtualMachine();
    vm.attachStorage(makeTestStorage());
    await vm.loadProject(readFileToBuffer(defaultProject));
    await vm.extensionManager.loadDeviceURL('makerblocks');
    const peripheral = vm.runtime.peripheralExtensions.makerblocks;
    const link = connectedLink();
    peripheral._serialport = link;
    return {vm, link, peripheral};
};

test('a project for the connected board keeps the connection', async t => {
    const {vm, link, peripheral} = await connectedC3();
    const saved = vm.toJSON();
    t.equal(JSON.parse(saved).device.deviceId, 'makerblocks');
    const added = [];
    vm.on('DEVICE_EXTENSION_ADDED', info => added.push(info.deviceId));
    await vm.loadProject(saved);
    t.equal(link.disconnects, 0, 'the link was not closed');
    t.equal(vm.runtime.peripheralExtensions.makerblocks, peripheral, 'the device took over the connected peripheral');
    t.equal(vm.getPeripheralIsConnected('makerblocks'), true);
    t.same(added, ['makerblocks'], 'the device is loaded again: its categories and toolbox come from the project');
    t.end();
});

test('a project for another board disconnects the connected one', async t => {
    const {vm, link} = await connectedC3();
    const project = JSON.parse(vm.toJSON());
    project.device = Object.assign({}, project.device, {deviceId: 'spotpears3box', type: 'spotpears3box'});
    await vm.loadProject(JSON.stringify(project));
    t.equal(link.disconnects, 1);
    t.equal(vm.runtime.getDevice().deviceId, 'spotpears3box');
    t.end();
});

test('a project without a board disconnects it', async t => {
    const {vm, link} = await connectedC3();
    await vm.loadProject(readFileToBuffer(defaultProject));
    t.equal(link.disconnects, 1);
    t.equal(vm.runtime.getDevice().deviceId, null);
    t.end();
});

test('a project for the board when it is not connected gets a fresh peripheral', async t => {
    const {vm, link, peripheral} = await connectedC3();
    link.connected = false;
    await vm.loadProject(vm.toJSON());
    t.not(vm.runtime.peripheralExtensions.makerblocks, peripheral);
    t.end();
});
