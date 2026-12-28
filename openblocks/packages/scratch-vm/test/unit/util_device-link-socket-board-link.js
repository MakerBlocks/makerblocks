/**
 * WebSerialLinkSocket and VirtualMachine: a Bluetooth board that asks for its code, and what the connected board says
 * about how it is reached without its cable.
 */
const test = require('tap').test;
const EventEmitter = require('events');
const deviceLink = require('@makerblocks/device-link');
const VirtualMachine = require('../../src/virtual-machine');
const CommonPeripheral = require('../../src/devices/common/common-peripheral');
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

test('a scan hands the Bluetooth codes to the link, the saved ones and the one just typed', t => {
    const opened = [];
    const runtime = Object.assign(new EventEmitter(), {
        registerPeripheralExtension: () => {},
        setRealtimeBaudrate: () => {},
        getScratchLinkSocket: () => {
            const socket = {open: options => opened.push(options)};
            ['setOnOpen', 'setOnClose', 'setOnError', 'setHandleMessage', 'sendMessage'].forEach(name => {
                socket[name] = () => {};
            });
            return socket;
        }
    });
    const peripheral = new CommonPeripheral(runtime, 'spotpears3box', 'spotpears3box', [], {baudRate: 115200}, {});
    const bluetooth = {codes: {'MakerBlocks-BOX128-1A2B': 'K7MR4X'}, code: 'P3WT9A'};
    peripheral.scan([], false, {transport: 'ble', bluetooth});
    t.same(opened[0].bluetooth, bluetooth);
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

const wifiTestSocket = answer => {
    const socket = new WebSerialLinkSocket('WSERIALPORT');
    const ran = [];
    const said = [];
    socket.setHandleMessage(message => said.push(message));
    socket._ensureSession = () => Promise.resolve();
    socket._session = {port: {}, isOpen: true};
    socket._repl = {
        exec: code => {
            ran.push(code);
            return Promise.resolve({stdout: /_wifi_test/.test(code) ?
                `something the program printed\r\n${JSON.stringify(answer)}\r\n` :
                JSON.stringify({name: 'makerblocks-1a2b', wifi: true, address: '192.168.1.57'})});
        },
        exitRaw: () => Promise.resolve()
    };
    return {socket, ran, said};
};
const ask = async ({socket, said}, network) => {
    socket.sendMessage({jsonrpc: '2.0', id: 7, method: 'testWifi', params: network});
    for (let i = 0; i < 50 && !said.some(({id}) => id === 7); i++) await new Promise(resolve => setImmediate(resolve));
    return said.find(({id}) => id === 7);
};

test('a Wi-Fi test: the board joins the network, and then says where it is', async t => {
    const rig = wifiTestSocket({result: 'joined', address: '192.168.1.57'});
    const {result} = await ask(rig, {ssid: 'It\'s home', password: 'p\\w'});
    t.same(result, {result: 'joined', address: '192.168.1.57'});
    t.ok(rig.ran[0].includes("_wifi_test('It\\'s home', 'p\\\\w')"), 'quoted for Python');
    t.same(rig.said.find(({method}) => method === 'boardLink').params.address, '192.168.1.57');
    await rig.socket._testWifi({ssid: 'Home', password: null});
    t.ok(rig.ran.some(code => code.includes("_wifi_test('Home', None)")), 'the password the board has');
});

test('a Wi-Fi test that fails changes nothing, and is not run over Wi-Fi itself', async t => {
    const rig = wifiTestSocket({result: 'password'});
    t.same((await ask(rig, {ssid: 'Home', password: 'secret'})).result, {result: 'password'});
    t.notOk(rig.said.some(({method}) => method === 'boardLink'));
    const wireless = wifiTestSocket({result: 'joined'});
    wireless.socket._connection = {transport: 'wifi', wifi: {name: 'makerblocks-1a2b'}};
    const refused = await ask(wireless, {ssid: 'Home', password: 'secret'});
    t.match(refused.error.message, /over Wi-Fi/);
    t.same(wireless.ran, []);
    t.notMatch(JSON.stringify(refused), /secret/);
});

const storeSocket = (refuse = {}) => {
    const rig = wifiTestSocket();
    const {_repl: repl} = rig.socket;
    const {exec} = repl;
    repl.exec = code => {
        const wrong = Object.keys(refuse).find(part => code.includes(part));
        if (!wrong) return exec(code);
        rig.ran.push(code);
        return Promise.reject(Object.assign(new Error(refuse[wrong]), {name: 'ReplError'}));
    };
    repl.enterRaw = () => Promise.resolve();
    repl.exitRaw = () => Promise.resolve(rig.ran.push('exit raw'));
    repl.softReset = () => Promise.resolve(rig.ran.push('restart'));
    repl.restart = () => Promise.resolve(rig.ran.push('restart the chip'));
    const send = async settings => {
        rig.socket.sendMessage({jsonrpc: '2.0', id: 8, method: 'storeSettings', params: {settings}});
        for (let i = 0; i < 50 && !rig.said.some(({id}) => id === 8); i++) {
            await new Promise(resolve => setImmediate(resolve));
        }
        return rig.said.find(({id}) => id === 8);
    };
    return Object.assign(rig, {send});
};
const setting = (id, python, shown = 'on') => ({id, label: id, module: 'makerblocks_net', python, shown});

test('the Board settings are written at once: the board says how it is reached with them, then restarts', async t => {
    const rig = storeSocket();
    const {result} = await rig.send([setting('ota-code', 'use_code(True)'), setting('ota-ssid', 'save(ssid="Home")')]);
    t.same(result, {stored: true});
    t.same(rig.ran.map(code => (/info\(\)/.test(code) ? 'info' : code)).filter(code => !/_one_radio/.test(code)),
        ['use_code(True)', 'save(ssid="Home")', 'info', 'exit raw', 'restart']);
    t.equal(rig.said.find(({method}) => method === 'boardLink').params.address, '', 'the one of the last network');
});

test('a setting the board refuses: which one and why, and the board still restarts', async t => {
    const old = storeSocket({use_code: 'ImportError: no module named \'use_code\''});
    const secret = setting('ota-password', 'save(password="secret")', '••••••');
    t.match((await old.send([setting('ota-code', 'use_code(True)'), secret])).result,
        {stored: false, setting: 'ota-code', kind: 'firmware'});
    t.notOk(old.ran.includes(secret.python), 'nothing after it');
    t.equal(old.ran.pop(), 'restart');
    const full = storeSocket({save: 'OSError: 28'});
    t.match((await full.send([secret])).result, {stored: false, setting: 'ota-password', kind: 'error'});
    const fine = storeSocket();
    await fine.send([secret]);
    t.notMatch(JSON.stringify(fine.said), /secret/);
});

const call = async (rig, method) => {
    const id = rig.said.length + 100;
    rig.socket.sendMessage({jsonrpc: '2.0', id, method});
    for (let i = 0; i < 50 && !rig.said.some(message => message.id === id); i++) {
        await new Promise(resolve => setImmediate(resolve));
    }
    return rig.said.find(message => message.id === id);
};
const scanSocket = (answer, oneRadio = false) => {
    const rig = storeSocket();
    rig.socket._repl.exec = code => {
        rig.ran.push(code);
        if (/_one_radio/.test(code)) return Promise.resolve({stdout: oneRadio ? 'True\r\n' : 'False\r\n'});
        return Promise.resolve({stdout: `printed by the program\r\n${JSON.stringify(answer)}\r\n`});
    };
    return rig;
};
const hex = text => Buffer.from(text).toString('hex');

test('the networks the board sees: each once, by its strongest signal, without the hidden ones', async t => {
    const rig = scanSocket({result: 'found',
        networks: [
            [hex('Home'), -70, 3], [hex('Home'), -50, 3], [hex('カフェ'), -60, 0], [hex('Open too'), -61, 9],
            ['', -40, 3], ['0000', -40, 3], ['ff', -40, 3]
        ]});
    t.same((await call(rig, 'scanWifi')).result, {result: 'found',
        networks: [
            {ssid: 'Home', rssi: -50, secured: true},
            {ssid: 'カフェ', rssi: -60, secured: false},
            {ssid: 'Open too', rssi: -61, secured: false}
        ]});
    const busy = scanSocket({result: 'busy', detail: 'memory for one'});
    t.same((await call(busy, 'scanWifi')).result, {result: 'busy', detail: 'memory for one'});
});

test('networks are looked for over the cable only', async t => {
    for (const connection of [{wifi: {}}, {bluetooth: {}}]) {
        const rig = scanSocket({});
        rig.socket._connection = connection;
        t.match((await call(rig, 'scanWifi')).error.message, /USB cable/);
        t.same(rig.ran, []);
    }
});

test('the program starts again once after looking; a board with one radio restarts as a whole', async t => {
    const rig = scanSocket({result: 'found', networks: []});
    await call(rig, 'resumeProgram');
    t.same(rig.ran, [], 'nothing stopped it');
    await call(rig, 'scanWifi');
    await call(rig, 'resumeProgram');
    t.equal(rig.ran.pop(), 'restart');
    const {length} = rig.ran;
    await call(rig, 'resumeProgram');
    t.equal(rig.ran.length, length, 'it runs');
    const small = scanSocket({result: 'found', networks: []}, true);
    await call(small, 'scanWifi');
    await call(small, 'resumeProgram');
    t.equal(small.ran.pop(), 'restart the chip');
});

test('a refused install reaches the editor with what the board has and what the firmware needs', t => {
    class FakeRuntime extends EventEmitter {
        static get PERIPHERAL_UPLOAD_ERROR () {
            return 'PERIPHERAL_UPLOAD_ERROR';
        }
    }
    const runtime = new FakeRuntime();
    const socket = {open: () => {}};
    ['setOnOpen', 'setOnClose', 'setOnError', 'setHandleMessage', 'sendMessage'].forEach(name => {
        socket[name] = () => {};
    });
    runtime.getScratchLinkSocket = () => socket;
    const port = new SerialPort(runtime, 'spotpears3box', {});
    const refused = {
        message: 'wrong chip', kind: 'chip', url: null, touched: false, board: 'ESP32-C3', firmware: 'ESP32-S3'
    };
    let heard = null;
    runtime.on('PERIPHERAL_UPLOAD_ERROR', data => {
        heard = data;
    });
    port.didReceiveCall('uploadError', refused);
    t.same(heard, refused);
    t.end();
});
