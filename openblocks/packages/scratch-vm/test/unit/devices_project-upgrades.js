/**
 * OpenBlock / MakerBlocks: projects and sprites are upgraded version by version when loaded and stamped when saved
 * (docs/design-project-upgrades.md; the steps and the engine are tested in @makerblocks/boards). Here, through
 * `vm.loadProject` and `vm.addSprite`: a test board whose step 1 -> 2 renames a block, the stamp on save, a project
 * newer than the editor, a plain Scratch project, and a sprite round trip.
 */
const path = require('path');
const {test} = require('tap');
const JSZip = require('jszip');
const {EDITOR_FORMAT} = require('@makerblocks/boards');

const VirtualMachine = require('../../src/virtual-machine');
const makeTestStorage = require('../fixtures/make-test-storage');
const readFileToBuffer = require('../fixtures/readProjectFile').readFileToBuffer;

const defaultProject = path.resolve(__dirname, '../fixtures/default.sb3');

/** A board at blocks version 2 whose step 1 -> 2 renames `testboardu_led_lit` to `testboardu_led_on`. */
const BOARD = {
    manifest: {
        manifestVersion: 1,
        id: 'test-board-u',
        deviceId: 'testboardu',
        name: 'Test Board U',
        icon: 'icon.svg',
        programMode: ['upload'],
        connection: {transport: 'serial', baudRate: 9600, pnpIds: ['USB\\VID_1234&PID_0002']},
        firmware: {version: 'v1', images: [{name: 'app', addr: '0x10000', url: 'app.bin'}]},
        blocks: 'blocks.json',
        blocksVersion: 2,
        upgrades: 'upgrades.json',
        python: {module: 'testboard', imports: ['from testboard import *'], setup: ''}
    },
    blocks: {
        categories: [{
            id: 'led',
            name: 'LED',
            color1: '#111111',
            color2: '#222222',
            color3: '#333333',
            blocks: [{opcode: 'on', blockType: 'command', text: 'LED on', python: {code: 'led.on()\n'}}]
        }]
    },
    upgrades: {
        upgradesVersion: 1,
        steps: [{
            from: 1,
            to: 2,
            description: 'test step: "LED lit" is "LED on"',
            rules: [{rule: 'renameOpcode', from: 'testboardu_led_lit', to: 'testboardu_led_on'}]
        }]
    }
};

const newVM = () => {
    const vm = new VirtualMachine();
    vm.attachStorage(makeTestStorage());
    vm.addBoardFromManifest(BOARD.manifest, BOARD.blocks, 'https://boards.test/u/manifest.json', BOARD.upgrades);
    return vm;
};

/**
 * The project saved as an .sb3 (with its assets), its project.json passed through `edit` first.
 * @param {VirtualMachine} vm - the VM to save
 * @param {Function} [edit] - changes the parsed project.json in place
 * @returns {Promise<Uint8Array>} the .sb3 file
 */
const saveSb3 = async (vm, edit = () => {}) => {
    const zip = await JSZip.loadAsync(await (await vm.saveProjectSb3()).arrayBuffer());
    const json = JSON.parse(await zip.file('project.json').async('string'));
    edit(json);
    zip.file('project.json', JSON.stringify(json));
    return zip.generateAsync({type: 'uint8array'});
};

/**
 * A top-level block as project.json saves it.
 * @param {string} opcode - the block's opcode
 * @returns {object} the saved block
 */
const savedBlock = opcode => ({
    opcode,
    next: null,
    parent: null,
    topLevel: true,
    shadow: false,
    x: 0,
    y: 0,
    inputs: {},
    fields: {}
});

const blocksOf = (vm, name) => Object.values(vm.runtime.targets.find(t => t.getName() === name).blocks._blocks);

test('a project at an older blocks version loads upgraded and saves stamped', async t => {
    const vm = newVM();
    await vm.loadProject(readFileToBuffer(defaultProject));
    await vm.extensionManager.loadDeviceURL('testboardu');
    const old = await saveSb3(vm, json => {
        json.device.blocksVersion = 1;
        json.targets[1].blocks.lit = savedBlock('testboardu_led_lit');
    });

    const loaded = newVM();
    await loaded.loadProject(old);
    const report = loaded.lastProjectUpgrade;
    t.same(report.from, {format: EDITOR_FORMAT, blocksVersion: 1});
    t.same(report.applied.map(a => `${a.scope} ${a.from}->${a.to} ${a.changes}`), ['board 1->2 1']);
    t.equal(loaded.runtime.getDevice().deviceId, 'testboardu');
    const opcodes = blocksOf(loaded, 'Sprite1').map(b => b.opcode);
    t.ok(opcodes.includes('testboardu_led_on'), 'the step renamed the block');
    t.notOk(opcodes.includes('testboardu_led_lit'));

    const saved = JSON.parse(loaded.toJSON());
    t.equal(saved.makerblocks.format, EDITOR_FORMAT, 'saved with the editor format');
    t.equal(saved.device.blocksVersion, 2, 'saved with the board\'s blocks version');
    const again = newVM();
    await again.loadProject(await saveSb3(loaded));
    t.same(again.lastProjectUpgrade.applied, [], 'a stamped project upgrades no further');
    t.end();
});

test('a C3 project of blocks version 2: "read digital pin" in an if loads as "digital pin reads high"', async t => {
    const vm = newVM();
    await vm.loadProject(readFileToBuffer(defaultProject));
    await vm.extensionManager.loadDeviceURL('makerblocks');
    const old = await saveSb3(vm, json => {
        json.device.blocksVersion = 2;
        const inside = (opcode, parent, props) => ({...savedBlock(opcode), parent, topLevel: false, ...props});
        const pins = parent => inside('makerblocks_pin_menu_pins', parent, {shadow: true, fields: {pins: ['9', null]}});
        Object.assign(json.targets[1].blocks, {
            if: {...savedBlock('control_if'), inputs: {CONDITION: [2, 'read']}},
            read: inside('makerblocks_pin_readDigitalPin', 'if', {inputs: {PIN: [1, 'pin']}}),
            pin: pins('read'),
            say: {...savedBlock('looks_say'), inputs: {MESSAGE: [3, 'value', 'text']}},
            value: inside('makerblocks_pin_readDigitalPin', 'say', {inputs: {PIN: [1, 'pin2']}}),
            pin2: pins('value'),
            text: inside('text', 'say', {shadow: true, fields: {TEXT: ['', null]}})
        });
    });

    const loaded = newVM();
    await loaded.loadProject(old);
    t.same(loaded.lastProjectUpgrade.applied.map(a => `${a.scope} ${a.from}->${a.to} ${a.changes}`),
        ['board 2->3 1']);
    const blocks = loaded.runtime.targets.find(target => target.getName() === 'Sprite1').blocks;
    const condition = blocks.getBlock(blocks.getBlock('if').inputs.CONDITION.block);
    t.equal(condition.opcode, 'makerblocks_pin_digitalPinReads', 'the condition became "digital pin reads"');
    const level = blocks.getBlock(condition.inputs.LEVEL.shadow);
    t.same([level.opcode, level.fields.level.value], ['makerblocks_pin_menu_level', '1'], 'reads high');
    t.equal(blocks.getBlock('value').opcode, 'makerblocks_pin_readDigitalPin', 'a value stays a reporter');
    t.equal(JSON.parse(loaded.toJSON()).device.blocksVersion, 3, 'saved at the C3\'s blocks version');
    t.end();
});

test('a project newer than the editor loads as it is and is reported', async t => {
    const vm = newVM();
    await vm.loadProject(readFileToBuffer(defaultProject));
    await vm.extensionManager.loadDeviceURL('makerblocks');
    const newer = await saveSb3(vm, json => {
        json.makerblocks.format = EDITOR_FORMAT + 1;
    });
    const reported = [];
    const other = newVM();
    other.on('PROJECT_NEWER_THAN_EDITOR', report => reported.push(report));
    await other.loadProject(newer);
    t.equal(reported.length, 1);
    t.equal(reported[0].newer, true);
    t.same(reported[0].applied, []);
    t.end();
});

test('a plain Scratch project is saved without a MakerBlocks stamp', async t => {
    const vm = newVM();
    await vm.loadProject(readFileToBuffer(defaultProject));
    const saved = JSON.parse(vm.toJSON());
    t.notOk('makerblocks' in saved);
    t.notOk('device' in saved);
    t.same(vm.lastProjectUpgrade.applied.filter(a => a.scope === 'board'), [], 'no board steps ran');
    t.end();
});

test('a sprite is stamped on export and upgraded on import', async t => {
    const vm = newVM();
    await vm.loadProject(readFileToBuffer(defaultProject));
    await vm.extensionManager.loadDeviceURL('makerblocks');
    const c3Sprite = vm.runtime.targets.find(target => !target.isStage);
    t.same(JSON.parse(vm.toJSON(c3Sprite.id)).makerblocks,
        {format: EDITOR_FORMAT, deviceId: 'makerblocks', blocksVersion: 3}, 'the C3\'s blocks version');

    const other = newVM();
    await other.loadProject(readFileToBuffer(defaultProject));
    await other.extensionManager.loadDeviceURL('testboardu');
    const sprite = other.runtime.targets.find(target => !target.isStage);
    const exported = JSON.parse(other.toJSON(sprite.id));
    t.same(exported.makerblocks, {format: EDITOR_FORMAT, deviceId: 'testboardu', blocksVersion: 2});

    // an unstamped sprite with the block as it was before step 1 -> 2
    delete exported.makerblocks;
    exported.name = 'Old LED';
    exported.blocks = {lit: savedBlock('testboardu_led_lit')};
    // imported as a sprite3 file: the exported zip (its costume and sound assets) with the old sprite.json
    const zip = await JSZip.loadAsync(await other.exportSprite(sprite.id, 'uint8array'));
    zip.file('sprite.json', JSON.stringify(exported));
    await other.addSprite(await zip.generateAsync({type: 'uint8array'}));
    t.same(blocksOf(other, 'Old LED').map(b => b.opcode), ['testboardu_led_on'], 'the step renamed the block');
    t.end();
});
