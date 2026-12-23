/**
 * WebSerialLinkSocket and VirtualMachine: a Bluetooth board that asks for its code, and what the connected board says
 * about how it is reached without its cable.
 */
const test = require('tap').test;
const EventEmitter = require('events');
const deviceLink = require('@makerblocks/device-link');
const VirtualMachine = require('../../src/virtual-machine');
const SerialPort = require('../../src/io/serialport');
const WebSerialLinkSocket = require('../../src/util/web-serial-link-socket');

test('a Bluetooth board that asks for its code is told apart from a failure', async t => {
    class CodePort extends deviceLink.FakeSerialPort {
        open () {
            const error = new Error('The board asks for its code');
            return Promise.reject(Object.assign(error, {
                name: 'BluetoothCodeError', reason: 'missing', deviceName: 'MakerBlocks-BOX128-1A2B'
            }));
        }
    }
    WebSerialLinkSocket.setPortProviderForTests(() => Promise.resolve(new CodePort({})));
    const socket = new WebSerialLinkSocket('WSERIALPORT');
    const said = [];
    socket.setOnOpen(() => {});
    socket.setOnClose(() => {});
    socket.setHandleMessage(message => said.push(message));
    const failed = new Promise(resolve => socket.setOnError(resolve));
    socket.open({transport: 'ble', bluetooth: {codes: {}}});
    await failed;
    t.same(said.map(({method, params}) => [method, params]),
        [['bluetoothCode', {reason: 'missing', name: 'MakerBlocks-BOX128-1A2B'}]], 'said before the error');
    WebSerialLinkSocket.setPortProviderForTests(null);
});

test('the serial port passes the codes on, and what the board asks for', t => {
    const runtime = new EventEmitter();
    const opened = [];
    const socket = {open: options => opened.push(options)};
    ['setOnOpen', 'setOnClose', 'setOnError', 'setHandleMessage', 'sendMessage'].forEach(name => {
        socket[name] = () => {};
    });
    runtime.getScratchLinkSocket = () => socket;
    const bluetooth = {codes: {'MakerBlocks-BOX128-1A2B': 'K7MR4X'}, code: null};
    const port = new SerialPort(runtime, 'spotpears3box', {transport: 'ble', bluetooth});
    t.same(opened[0].bluetooth, bluetooth);
    const heard = [];
    runtime.on('BLUETOOTH_CODE_NEEDED', problem => heard.push(problem));
    port.didReceiveCall('bluetoothCode', {reason: 'wrong', name: 'MakerBlocks-BOX128-1A2B'});
    t.same(heard, [{reason: 'wrong', name: 'MakerBlocks-BOX128-1A2B'}]);
    t.end();
});

test('the VM keeps what the connected board says about itself until it is gone', t => {
    const vm = new VirtualMachine();
    const heard = [];
    vm.on('BOARD_LINK', link => heard.push(link && link.name));
    t.equal(vm.runtime.boardLink, null);
    vm.runtime.emit('PERIPHERAL_DISCONNECTED');
    vm.runtime.emit('BOARD_LINK', {name: 'makerblocks-1a2b'});
    t.same(vm.runtime.boardLink, {name: 'makerblocks-1a2b'});
    vm.runtime.emit('PERIPHERAL_DISCONNECTED');
    t.equal(vm.runtime.boardLink, null);
    t.same(heard, ['makerblocks-1a2b', null]);
    t.end();
});

test('right after a firmware install the board is asked for its name, also when Wi-Fi is off on it', async t => {
    const socket = new WebSerialLinkSocket('WSERIALPORT');
    const said = [];
    const link = {name: 'makerblocks-1a2b', code: 'K7MR4X', wifi: false, bluetoothName: ''};
    socket.setHandleMessage(message => said.push(message));
    socket._link = {modules: ['makerblocks_net']};
    socket._session = {port: {}};
    socket._repl = {
        exec: code => Promise.resolve({stdout: /makerblocks_net.info/.test(code) ? JSON.stringify(link) : ''}),
        exitRaw: () => Promise.resolve()
    };
    // the check that follows a flash, once the board is back
    socket._probeBoard = () => Promise.resolve({machine: 'a board', source: 'micropython'});
    await socket._classifyBoard();
    t.same(said.filter(({method}) => method === 'boardLink').map(({params}) => params), [link]);
    t.equal(socket._compatibility.modules.makerblocks_net, true);
});
