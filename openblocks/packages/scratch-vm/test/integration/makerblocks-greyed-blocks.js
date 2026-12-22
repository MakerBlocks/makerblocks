// MakerBlocks: greyed-out blocks (a setup block not in use, a block naming a part nothing sets up; the GUI's
// lib/wiring/part-sync.js) do nothing when the program runs in the editor, as they do in the uploaded program.
const path = require('path');
const test = require('tap').test;
const makeTestStorage = require('../fixtures/make-test-storage');
const readFileToBuffer = require('../fixtures/readProjectFile').readFileToBuffer;
const VirtualMachine = require('../../src/index');

const project = readFileToBuffer(path.resolve(__dirname, '../fixtures/default.sb3'));

// The inputs whose shadow is not the block in them: `change x by` has the sum over its number 0.
const SHADOWS = {DX: 'n0'};

/**
 * Adds a block to a container.
 * @param {object} blocks - the target's blocks
 * @param {Array} spec - `[id, opcode, parent, next, inputs, fields]`; inputs: name -> block id
 */
const add = (blocks, [id, opcode, parent, next, inputs = {}, fields = {}]) => {
    const shadow = opcode === 'math_number';
    blocks.createBlock({
        id,
        opcode,
        parent,
        next,
        shadow,
        topLevel: parent === null,
        fields,
        inputs: Object.fromEntries(Object.entries(inputs).map(([name, block]) => [name, {
            name,
            block,
            shadow: SHADOWS[name] || (block.startsWith('n') ? block : null)
        }]))
    });
};

const number = (id, parent, value) => [id, 'math_number', parent, null, {}, {NUM: {name: 'NUM', value: `${value}`}}];

/**
 * Builds on the sprite:
 *   when flag clicked                     hat
 *   change x by (3 + 4)                   cx   (the sum is `sum`)
 *   if <(1) < (2)> then change y by 10    if1  (the condition is `lt`, the inner block `cy`)
 *   turn right 5 degrees                  cs
 * @param {object} target - the sprite
 */
const build = target => [
    ['hat', 'event_whenflagclicked', null, 'cx'],
    ['cx', 'motion_changexby', 'hat', 'if1', {DX: 'sum'}],
    number('n0', 'cx', 0),
    ['sum', 'operator_add', 'cx', null, {NUM1: 'n3', NUM2: 'n4'}],
    number('n3', 'sum', 3),
    number('n4', 'sum', 4),
    ['if1', 'control_if', 'cx', 'cs', {CONDITION: 'lt', SUBSTACK: 'cy'}],
    ['lt', 'operator_lt', 'if1', null, {OPERAND1: 'n1', OPERAND2: 'n2'}],
    number('n1', 'lt', 1),
    number('n2', 'lt', 2),
    ['cy', 'motion_changeyby', 'if1', null, {DY: 'n10'}],
    number('n10', 'cy', 10),
    ['cs', 'motion_turnright', 'if1', null, {DEGREES: 'n5'}],
    number('n5', 'cs', 5)
].forEach(spec => add(target.blocks, spec));

/**
 * Puts the sprite back where it started, runs the script to its end and says where the sprite went.
 * @param {VirtualMachine} vm - the VM
 * @param {object} target - the sprite
 * @returns {{x: number, y: number, turn: number}} what changed
 */
const run = (vm, target) => {
    target.setXY(0, 0);
    target.setDirection(90);
    vm.runtime.currentStepTime = 1000 / 60;
    vm.runtime.toggleScript('hat', {target});
    for (let i = 0; i < 10 && vm.runtime.threads.length; i++) vm.runtime._step();
    return {x: target.x, y: target.y, turn: target.direction - 90};
};

test('greyed blocks do nothing while the program runs in the editor', t => {
    const vm = new VirtualMachine();
    vm.attachStorage(makeTestStorage());
    vm.loadProject(project).then(() => {
        const target = vm.runtime.targets.find(x => !x.isStage);
        build(target);

        t.same(run(vm, target), {x: 7, y: 10, turn: 5}, 'nothing greyed: everything runs');

        vm.setGreyedBlocks(target.id, {sum: 'value', lt: 'boolean', cs: 'statement'});
        t.same(run(vm, target), {x: 0, y: 0, turn: 0},
            'a greyed value is 0, a greyed condition false, a greyed statement is skipped');

        vm.setGreyedBlocks(target.id, {cx: 'statement'});
        t.same(run(vm, target), {x: 0, y: 10, turn: 5}, 'only the greyed statement is skipped');

        vm.setGreyedBlocks(target.id, {});
        t.same(run(vm, target), {x: 7, y: 10, turn: 5}, 'ungreyed, the blocks run again');

        vm.setGreyedBlocks(target.id, {sum: 'value'});
        vm.setGreyedBlocks('another-sprite', {cs: 'statement'});
        t.same(run(vm, target), {x: 0, y: 10, turn: 0},
            'a sprite keeps its greyed blocks when another sprite says which of its own are');

        vm.quit();
        t.end();
    });
});
