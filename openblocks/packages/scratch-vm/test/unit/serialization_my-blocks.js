/**
 * MakerBlocks: My Blocks saved to an .sb3 of their own and brought into a sprite from one
 * (docs/design-my-blocks-archive.md).
 */
const path = require('path');
const crypto = require('crypto');
const JSZip = require('jszip');
const {test} = require('tap');

const makeTestStorage = require('../fixtures/make-test-storage');
const readFileToBuffer = require('../fixtures/readProjectFile').readFileToBuffer;
const Runtime = require('../../src/engine/runtime');
const Variable = require('../../src/engine/variable');
const VirtualMachine = require('../../src/virtual-machine');
const {signatureParts} = require('../../src/serialization/my-blocks');
const {exportMyBlocks, myBlocksProject} = require('../../src/serialization/my-blocks-export');
const {numberedSignature} = require('../../src/serialization/my-blocks-import');

const defaultProject = path.resolve(__dirname, '../fixtures/default.sb3');

const newVM = async (deviceId = null) => {
    const vm = new VirtualMachine();
    vm.attachStorage(makeTestStorage());
    await vm.loadProject(readFileToBuffer(defaultProject));
    if (deviceId) {
        const loaded = new Promise(resolve => vm.runtime.once(Runtime.DEVICE_EXTENSION_ADDED, resolve));
        await vm.extensionManager.loadDeviceURL(deviceId);
        await loaded;
    }
    return vm;
};

const shadow = (id, opcode, field, value) => ({id, opcode, shadow: true, fields: {[field]: {name: field, value}}});
const plug = (name, id) => ({[name]: {name, block: id, shadow: id}});
const call = (id, proccode, argumentIds, inputs = {}) => ({
    id,
    opcode: 'procedures_call',
    inputs,
    mutation: {
        tagName: 'mutation', children: [], proccode, argumentids: JSON.stringify(argumentIds), warp: 'false'
    }
});

/**
 * Define a My Block in a sprite.
 * @param {object} target - the sprite
 * @param {string} proccode - its signature
 * @param {Array.<Array.<string>>} args - `[id, name]` per argument
 * @param {Array.<object>} body - its blocks: those with `shadow` or `plugged` are plugged in, the others follow each
 * other
 * @returns {string} the definition's id
 */
const define = (target, proccode, args, body) => {
    const id = `def-${proccode}`;
    const add = block => target.blocks.createBlock(Object.assign({
        next: null, parent: id, inputs: {}, fields: {}, shadow: false, topLevel: false
    }, block));
    const stack = body.filter(block => !block.shadow && !block.plugged);
    add({
        id,
        opcode: 'procedures_definition',
        parent: null,
        topLevel: true,
        x: 1000,
        y: 500,
        next: stack.length ? stack[0].id : null,
        inputs: plug('custom_block', `proto-${proccode}`)
    });
    add({
        id: `proto-${proccode}`,
        opcode: 'procedures_prototype',
        mutation: {
            tagName: 'mutation',
            children: [],
            proccode,
            argumentids: JSON.stringify(args.map(([argumentId]) => argumentId)),
            argumentnames: JSON.stringify(args.map(([, name]) => name)),
            argumentdefaults: JSON.stringify(args.map(() => '')),
            warp: 'true'
        }
    });
    stack.forEach((block, i) => add(Object.assign({next: stack[i + 1] ? stack[i + 1].id : null}, block)));
    body.filter(block => !stack.includes(block)).forEach(block => {
        const parent = body.find(other => Object.values(other.inputs || {}).some(input => input.block === block.id));
        add(Object.assign({}, block, {parent: parent.id}));
    });
    return id;
};

const setVariable = (id, name) => ({
    id,
    opcode: 'data_setvariableto',
    fields: {VARIABLE: {name: 'VARIABLE', id: name, value: name, variableType: ''}},
    inputs: plug('VALUE', `${id}-value`)
});

/**
 * A project with My Blocks: `walk %s steps` uses `turn %b`, two variables, a list, a message and a costume; `alone`
 * uses nothing; the stage has a `walk %s steps` of its own.
 * @param {?string} deviceId - the board
 * @returns {Promise<VirtualMachine>} the VM
 */
const projectWithBlocks = async (deviceId = null) => {
    const vm = await newVM(deviceId);
    const stage = vm.runtime.getTargetForStage();
    const sprite = vm.editingTarget;
    stage.createVariable('speed', 'speed', Variable.SCALAR_TYPE);
    stage.createVariable('go', 'go', Variable.BROADCAST_MESSAGE_TYPE);
    stage.createVariable('unused', 'unused', Variable.SCALAR_TYPE);
    sprite.createVariable('path', 'path', Variable.LIST_TYPE);
    stage.variables.speed.value = 7;
    sprite.variables.path.value = ['a', 'b'];
    define(sprite, 'walk %s steps', [['a1', 'count']], [
        setVariable('w1', 'speed'),
        shadow('w1-value', 'text', 'TEXT', '1'),
        {
            id: 'w2',
            opcode: 'data_addtolist',
            fields: {LIST: {name: 'LIST', id: 'path', value: 'path', variableType: 'list'}},
            inputs: plug('ITEM', 'w2-item')
        },
        shadow('w2-item', 'text', 'TEXT', 'x'),
        {id: 'w3', opcode: 'event_broadcast', inputs: plug('BROADCAST_INPUT', 'w3-menu')},
        {
            id: 'w3-menu',
            opcode: 'event_broadcast_menu',
            shadow: true,
            fields: {BROADCAST_OPTION: {
                name: 'BROADCAST_OPTION', id: 'go', value: 'go', variableType: 'broadcast_msg'
            }}
        },
        {id: 'w4', opcode: 'looks_switchcostumeto', inputs: plug('COSTUME', 'w4-menu')},
        shadow('w4-menu', 'looks_costume', 'COSTUME', 'walking'),
        call('w5', 'turn %b', ['b1'])
    ]);
    define(sprite, 'turn %b', [['b1', 'left?']], [call('t1', 'turn %b', ['b1'])]);
    define(sprite, 'alone', [], []);
    define(stage, 'walk %s steps', [['s1', 'n']], []);
    sprite.createComment('def-walk %s steps_comment', 'def-walk %s steps', 'how it walks', 1300, 500, 200, 100, false);
    sprite.createComment('free', null, 'not about a block', 0, 0, 200, 100, false);
    return vm;
};

const idOf = (vm, proccode, isStage = false) => vm.listMyBlocks()
    .find(entry => entry.proccode === proccode && entry.isStage === isStage).id;
const entryOf = (archive, proccode, isStage = false) => archive.entries
    .find(entry => entry.proccode === proccode && entry.isStage === isStage);
const fileOf = async (vm, proccodes) => {
    const ids = proccodes.map(proccode => idOf(vm, proccode));
    return (await exportMyBlocks(vm.runtime, ids, 'uint8array')).buffer;
};

test('a signature is drawn in pieces, and numbered after its first words', t => {
    t.same(signatureParts('jump %s times %b', ['count', 'high?']), [
        {type: 'label', text: 'jump'},
        {type: 'value', text: 'count'},
        {type: 'label', text: 'times'},
        {type: 'boolean', text: 'high?'}
    ]);
    t.same(signatureParts('100\\% %n', ['x']), [{type: 'label', text: '100%'}, {type: 'value', text: 'x'}]);
    t.equal(numberedSignature('jump %s times', new Set()), 'jump 2 %s times');
    t.equal(numberedSignature('jump', new Set(['jump', 'jump 2'])), 'jump 3');
    t.equal(numberedSignature('%s and %s', new Set()), '%s and %s 2');
    t.end();
});

test('the project\'s My Blocks and what they use', async t => {
    const vm = await projectWithBlocks();
    const entries = vm.listMyBlocks();
    t.same(entries.map(entry => [entry.sprite, entry.proccode]).sort(), [
        ['Sprite1', 'alone'], ['Sprite1', 'turn %b'], ['Sprite1', 'walk %s steps'], ['Stage', 'walk %s steps']
    ]);
    const walk = entries.find(entry => entry.proccode === 'walk %s steps' && !entry.isStage);
    t.same(walk.calls, [idOf(vm, 'turn %b')]);
    t.same([walk.variables, walk.lists, walk.messages, walk.costumes, walk.sounds],
        [['speed'], ['path'], ['go'], ['walking'], []]);
    t.same(entries.find(entry => entry.proccode === 'turn %b').calls, [], 'a block that calls itself uses no other');
});

test('the file holds the chosen My Blocks and what they need, and nothing else', async t => {
    const vm = await projectWithBlocks();
    const project = myBlocksProject(vm.runtime, [idOf(vm, 'walk %s steps')]);
    t.same(project.targets.map(target => target.name), ['Stage', 'Sprite1']);
    const [stage, sprite] = project.targets;
    t.same(Object.values(stage.blocks), []);
    t.same(Object.values(stage.variables), [['speed', 7]], 'with their values');
    t.same(Object.values(stage.broadcasts), ['go']);
    t.same(Object.values(sprite.lists), [['path', ['a', 'b']]]);
    t.same(Object.values(sprite.blocks).filter(block => block.opcode === 'procedures_prototype')
        .map(block => block.mutation.proccode)
        .sort(), ['turn %b', 'walk %s steps']);
    t.same(Object.values(sprite.comments).map(comment => comment.text), ['how it walks']);
    t.same([sprite.costumes.length, sprite.sounds.length, stage.costumes.length], [1, 0, 1]);
    const definition = sprite.blocks['def-walk %s steps'];
    t.same([definition.x, definition.y], [40, 40], 'in sight when the file is opened');
    t.same(Object.values(sprite.comments).map(({x, y}) => [x, y]), [[340, 40]], 'its comment beside it');
    t.equal(vm.runtime.getTargetForStage().variables.unused.name, 'unused', 'the project itself is untouched');
    t.equal(vm.editingTarget.blocks.getBlock('def-walk %s steps').x, 1000);
});

test('the file opens as a project', async t => {
    const vm = await projectWithBlocks();
    const file = await fileOf(vm, ['walk %s steps']);
    const zip = await JSZip.loadAsync(file);
    const svg = await zip.file('cd21514d0531fdffb22204e0ec5ed84a.svg').async('nodebuffer');
    t.equal(crypto.createHash('md5').update(svg)
        .digest('hex'), 'cd21514d0531fdffb22204e0ec5ed84a');
    const other = await newVM();
    await other.loadProject(file);
    t.same(other.listMyBlocks().map(entry => entry.proccode)
        .sort(), ['turn %b', 'walk %s steps']);
    t.same(other.editingTarget.lookupVariableByNameAndType('path', 'list').value, ['a', 'b']);
});

test('importing: the chosen My Blocks, those they use, their variables and comments', async t => {
    const vm = await projectWithBlocks();
    const file = await fileOf(vm, ['walk %s steps', 'alone']);
    const other = await newVM();
    other.runtime.getTargetForStage().createVariable('mine', 'speed', Variable.SCALAR_TYPE);
    const archive = await other.readMyBlocks(file);
    t.same(archive.entries.map(entry => [entry.sprite, entry.fits, entry.blocked]),
        archive.entries.map(() => ['Sprite1', true, false]));

    const choices = {[entryOf(archive, 'walk %s steps').id]: 'add'};
    const plan = other.planMyBlocks(archive, choices);
    t.same(Array.from(plan.imported.values(), item => item.proccode).sort(), ['turn %b', 'walk %s steps']);
    t.same(plan.neededBy.get(entryOf(archive, 'turn %b').id), ['walk %s steps']);

    const {definitions, variables, boards} = await other.prepareMyBlocks(archive, choices);
    t.equal(definitions.length, 2);
    t.same(boards, []);
    t.same(variables.map(({name, type, value, isLocal}) => [name, type, value, isLocal]).sort(), [
        ['go', 'broadcast_msg', 'go', false],
        ['path', 'list', ['a', 'b'], true]
    ], 'the variable the project has is not made again');
    const walk = definitions.map(({xml}) => xml).find(xml => xml.includes('walk %s steps'));
    t.match(walk, /id="mine"/, 'it is used');
    const [added] = definitions.flatMap(({id, comments}) => comments.map(comment => [id, comment]));
    t.match(added[1], {blockId: added[0], text: 'how it walks', width: 200, height: 100, minimized: false});
    t.equal(added[1].id, `${added[0]}_comment`);
    t.equal(added[1].x - Number(walk.match(/ x="(-?\d+)"/)[1]), 300, 'beside its block');
    t.notMatch(walk, /id="(w1|speed|path|go)"/, 'no id of the file is left');
    t.same(definitions.map(({replaces}) => replaces), [null, null]);
    t.equal(other.listMyBlocks().length, 0, 'the editor adds them');
});

test('importing a signature that is here: keep, replace, rename', async t => {
    const vm = await projectWithBlocks();
    const file = await fileOf(vm, ['walk %s steps']);
    const other = await newVM();
    define(other.editingTarget, 'turn %b', [['mineB', 'right?']], []);
    const archive = await other.readMyBlocks(file);
    const walk = entryOf(archive, 'walk %s steps').id;
    const turn = entryOf(archive, 'turn %b').id;
    t.ok(other.planMyBlocks(archive, {}).here.has('turn %b'));

    const kept = await other.prepareMyBlocks(archive, {[walk]: 'add'});
    t.equal(kept.definitions.length, 1);
    t.match(kept.definitions[0].xml, 'argumentids="[&quot;mineB&quot;]"', 'the call names my block\'s argument');

    const replaced = await other.prepareMyBlocks(archive, {[walk]: 'add', [turn]: 'replace'});
    const replacement = replaced.definitions.find(({replaces}) => replaces);
    t.equal(replacement.replaces, 'def-turn %b');
    t.match(replacement.xml, 'argumentids="[&quot;mineB&quot;]"', 'the calls in the project still fit');
    t.notMatch(replaced.definitions.map(({xml}) => xml).join(), '&quot;b1&quot;');

    const renamed = await other.prepareMyBlocks(archive, {[walk]: 'add', [turn]: 'rename'});
    const all = renamed.definitions.map(({xml}) => xml).join();
    t.match(all, 'proccode="turn 2 %b"');
    t.notMatch(all, 'proccode="turn %b"', 'the calls follow the new name');
});

test('two sprites of a file with the same signature: the second gets a number', async t => {
    const vm = await projectWithBlocks();
    const file = (await exportMyBlocks(vm.runtime, [idOf(vm, 'walk %s steps'), idOf(vm, 'walk %s steps', true)],
        'uint8array')).buffer;
    const other = await newVM();
    const archive = await other.readMyBlocks(file);
    const choices = Object.fromEntries(archive.entries.map(entry => [entry.id, 'add']));
    const names = Array.from(other.planMyBlocks(archive, choices).imported.values(), item => item.proccode);
    t.same(names.sort(), ['turn %b', 'walk %s steps', 'walk 2 %s steps']);
});

test('a variable for all sprites whose name another sprite has becomes the sprite\'s own', async t => {
    const vm = await projectWithBlocks();
    const file = await fileOf(vm, ['walk %s steps']);
    const other = await newVM();
    const {sprite} = other.editingTarget;
    const second = sprite.createClone();
    second.isOriginal = true;
    other.runtime.addTarget(second);
    second.createVariable('theirs', 'speed', Variable.SCALAR_TYPE);
    const archive = await other.readMyBlocks(file);
    const {variables} = await other.prepareMyBlocks(archive, {[entryOf(archive, 'walk %s steps').id]: 'add'});
    t.equal(variables.find(({name}) => name === 'speed').isLocal, true);
});

test('Scratch extensions are loaded with the blocks that need them', async t => {
    const vm = await newVM();
    await vm.extensionManager.loadExtensionURL('pen');
    define(vm.editingTarget, 'draw', [], [{id: 'p1', opcode: 'pen_clear'}]);
    const file = await fileOf(vm, ['draw']);
    t.same(JSON.parse(await (await JSZip.loadAsync(file)).file('project.json')
        .async('string')).extensions, ['pen']);
    const other = await newVM();
    const archive = await other.readMyBlocks(file);
    t.same(archive.entries[0].needs.map(({kind, id}) => [kind, id]), [['extension', 'pen']]);
    t.equal(archive.entries[0].fits, true);
    t.notOk(other.extensionManager.isExtensionLoaded('pen'), 'looking at a file loads nothing');
    await other.prepareMyBlocks(archive, {[archive.entries[0].id]: 'add'});
    t.ok(other.extensionManager.isExtensionLoaded('pen'));
});

const boardProject = async () => {
    const vm = await newVM('makerblocks');
    define(vm.editingTarget, 'lamp', [], [
        {
            id: 'pin',
            opcode: 'makerblocks_pin_setDigitalOutput',
            inputs: Object.assign(plug('PIN', 'pinMenu'), plug('LEVEL', 'levelMenu'))
        },
        shadow('pinMenu', 'makerblocks_pin_menu_pins', 'pins', '2'),
        shadow('levelMenu', 'makerblocks_pin_menu_level', 'level', '1')
    ]);
    define(vm.editingTarget, 'shout', [], [
        {id: 'radio', opcode: 'makerblocks_wireless_sendWirelessMessage', inputs: plug('TEXT', 'radioText')},
        shadow('radioText', 'text', 'TEXT', 'hi')
    ]);
    define(vm.editingTarget, 'both', [], [call('c1', 'lamp', []), call('c2', 'shout', [])]);
    return vm;
};

test('blocks of the same board come in as they are', async t => {
    const file = await fileOf(await boardProject(), ['both']);
    const other = await newVM('makerblocks');
    const archive = await other.readMyBlocks(file);
    t.ok(archive.entries.every(entry => entry.fits && !entry.needs.length));
});

test('blocks of another board: the ones this board has move over, the others say which board they need', async t => {
    const file = await fileOf(await boardProject(), ['both']);
    const other = await newVM('spotpears3box');
    const archive = await other.readMyBlocks(file);
    const lamp = entryOf(archive, 'lamp');
    t.same([lamp.fits, lamp.needs], [true, []]);
    t.same(lamp.pins, ['IO6'], 'the pin that has to be chosen again');
    const shout = entryOf(archive, 'shout');
    t.same([shout.fits, shout.blocked], [false, false]);
    t.same(shout.needs.map(({kind, id, held}) => [kind, id, held]), [['board', 'makerblocks', true]]);
    t.equal(entryOf(archive, 'both').fits, false, 'nor does a block that uses it');

    const {definitions, boards} = await other.prepareMyBlocks(archive, {[entryOf(archive, 'both').id]: 'add'});
    const xml = definitions.map(definition => definition.xml).join();
    t.match(xml, 'type="spotpears3box_pin_setDigitalOutput"');
    t.match(xml, 'type="spotpears3box_pin_menu_pins"');
    t.match(xml, 'type="makerblocks_wireless_sendWirelessMessage"');
    t.same(boards, ['makerblocks']);
});

test('blocks of a board in a project without one', async t => {
    const file = await fileOf(await boardProject(), ['lamp']);
    const archive = await (await newVM()).readMyBlocks(file);
    t.same([archive.entries[0].fits, archive.entries[0].blocked], [false, false]);
});

const withPack = async (deviceId = 'makerblocks') => {
    const {getBundledPack} = require('@makerblocks/boards');
    const vm = await newVM(deviceId);
    const {pack, blocks, driver} = getBundledPack('arrays');
    vm.addBlockPack(pack, blocks, {driver, source: 'bundled'});
    const category = blocks.categories[0].id;
    define(vm.editingTarget, 'grid', [], [{
        id: 'g', opcode: `${deviceId}_${category}_set2`, fields: {}
    }]);
    return {vm, record: {pack, blocks, driver}, category};
};

test('a block pack comes with the blocks that need it', async t => {
    const {vm, record, category} = await withPack();
    const file = await fileOf(vm, ['grid']);
    t.same(JSON.parse(await (await JSZip.loadAsync(file)).file('project.json')
        .async('string')).makerblocks.packs.map(({id}) => id), ['arrays']);

    const other = await newVM('bbcmicrobit');
    const asked = [];
    other.runtime.packResolver = ({id}) => {
        asked.push(id);
        return Promise.resolve(record);
    };
    const archive = await other.readMyBlocks(file);
    t.same(archive.entries[0].needs.map(({kind, id, state}) => [kind, id, state]), [['pack', 'arrays', 'available']]);
    t.equal(archive.entries[0].fits, true);
    t.notOk(other.runtime.packs.has('arrays'));
    const {definitions} = await other.prepareMyBlocks(archive, {[archive.entries[0].id]: 'add'});
    t.ok(other.runtime.packs.has('arrays'));
    t.notOk(other.runtime.packs.get('arrays').placeholder);
    t.match(definitions[0].xml, `type="bbcmicrobit_${category}_set2"`, 'as a block of this board');
});

test('a pack this browser does not have: its blocks come in as placeholders', async t => {
    const {vm} = await withPack();
    const file = await fileOf(vm, ['grid']);
    const other = await newVM('makerblocks');
    other.runtime.packResolver = () => Promise.resolve(null);
    const archive = await other.readMyBlocks(file);
    t.same([archive.entries[0].needs[0].state, archive.entries[0].fits, archive.entries[0].blocked],
        ['missing', false, false]);
    await other.prepareMyBlocks(archive, {[archive.entries[0].id]: 'add'});
    t.ok(other.runtime.packs.get('arrays').placeholder);
});

test('pack blocks without their board cannot be held', async t => {
    const {vm} = await withPack();
    const file = await fileOf(vm, ['grid']);
    const archive = await (await newVM()).readMyBlocks(file);
    t.equal(archive.entries[0].blocked, true);
    t.equal(archive.entries[0].needs[0].held, false);
});

test('blocks of a board this editor does not know cannot be held', async t => {
    const vm = await boardProject();
    const zip = await JSZip.loadAsync(await fileOf(vm, ['lamp']));
    const text = await zip.file('project.json').async('string');
    zip.file('project.json', text.replace(/makerblocks_pin/g, 'otherboard_pin')
        .replace('"deviceId":"makerblocks"', '"deviceId":"otherboard"'));
    const archive = await (await newVM('makerblocks')).readMyBlocks(await zip.generateAsync({type: 'arraybuffer'}));
    t.equal(archive.entries[0].blocked, true);
    t.match(archive.entries[0].needs[0], {kind: 'unknown', id: 'otherboard', isBoard: true});
});

test('a sprite file is read too', async t => {
    const vm = await boardProject();
    const file = await vm.exportSprite(vm.editingTarget.id, 'arraybuffer');
    const archive = await (await newVM('makerblocks')).readMyBlocks(file);
    t.same(archive.entries.map(entry => entry.proccode).sort(), ['both', 'lamp', 'shout']);
});

test('files that cannot be used say why', async t => {
    const vm = await newVM();
    await t.rejects(vm.readMyBlocks(new TextEncoder().encode('no project').buffer), {code: 'not-a-project'});
    await t.rejects(vm.readMyBlocks(readFileToBuffer(path.resolve(__dirname, '../fixtures/default.sb2'))),
        {code: 'scratch-2'});
});
