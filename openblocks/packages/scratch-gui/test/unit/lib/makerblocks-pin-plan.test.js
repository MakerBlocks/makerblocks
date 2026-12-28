/**
 * OpenBlock / MakerBlocks pin plan (docs/design-engines-and-packs.md decision 5): reading a Blockly workspace into
 * plan blocks, the plan of the C3 board, the badge override and the upload reasons.
 */
import EventEmitter from 'events';
import {
    BADGE_FIELD, badgeDataUrl, badgeStateOf, bundledRules, codeWiring, getBundledBoard, getBundledPack,
    loadBundledParts
} from '@makerblocks/boards';
import {
    announceChosenPin,
    argumentAdvice,
    argumentText,
    colourPinDropdowns,
    computeWorkspacePlan,
    currentPinPlan,
    installPinPlan,
    pinPlanIssues,
    pinPlanReasons,
    pinPlanWarnings,
    planBlocksOf,
    refreshDropdownTexts,
    resetPinPlan,
    wiringForGenerator
} from '../../../src/lib/makerblocks-pin-plan';
import {updateBlockBadge} from '../../../src/lib/makerblocks-badges';
import {PIN_ADVICE_TOAST_EVENT} from '../../../src/lib/makerblocks-toast';

const c3 = getBundledBoard('spotpear-c3-minitv-144');
const DEVICE = c3.manifest.deviceId;
const op = (category, opcode) => `${DEVICE}_${category}_${opcode}`;

const field = (name, value) => ({name, getValue: () => value});
/**
 * A Blockly-like block: fields on the block itself, inputs holding a shadow (with a field) or a reporter.
 * @param {string} id - block id
 * @param {string} type - opcode
 * @param {object} fields - field name -> value
 * @param {object} inputs - input name -> {shadow: value} | {reporter: true}
 * @returns {object} the fake block
 */
const fakeBlock = (id, type, fields = {}, inputs = {}) => ({
    id,
    type,
    isShadow: () => false,
    getField: name => (Object.prototype.hasOwnProperty.call(fields, name) ? field(name, fields[name]) : null),
    getInput: name => {
        const spec = inputs[name];
        if (!spec) return null;
        const target = spec.reporter ?
            {isShadow: () => false, inputList: []} :
            {isShadow: () => true, inputList: [{fieldRow: [field('pins', spec.shadow)]}]};
        return {connection: {targetBlock: () => target}};
    },
    setTooltip (text) {
        this.tooltip = text;
    },
    tooltip: 'original'
});
const fakeWorkspace = blocks => {
    const listeners = [];
    return {
        blocks,
        getAllBlocks: () => blocks,
        addChangeListener: fn => listeners.push(fn),
        removeChangeListener: fn => listeners.splice(listeners.indexOf(fn), 1),
        fire: event => listeners.forEach(fn => fn(event))
    };
};
const fakeVm = (board, diagram = null, packs = []) => {
    const vm = new EventEmitter();
    vm.runtime = {
        capabilities: {board: () => board},
        packs: {forBoard: () => packs}
    };
    vm.wiringCode = () => codeWiring(diagram, loadBundledParts(), bundledRules());
    return vm;
};

afterEach(() => resetPinPlan());

describe('argumentText', () => {
    test('a field, a shadow in an input, a reporter in an input, no such argument', () => {
        const block = fakeBlock('b', op('pin', 'setDigitalOutput'), {LEVEL: '1'}, {PIN: {shadow: '2'}, X: {reporter: true}});
        expect(argumentText(block, 'LEVEL')).toBe('1');
        expect(argumentText(block, 'PIN')).toBe('2');
        expect(argumentText(block, 'X')).toBeNull();
        expect(argumentText(block, 'NOPE')).toBeNull();
    });
});

describe('computeWorkspacePlan', () => {
    test('reads the blocks the plan knows, flags conflicts, feeds the badge and the upload reasons', () => {
        const enable = fakeBlock('e', op('engines', 'enableI2c'), {N: '1', SDA: '2', SCL: '5'});
        const pinBlock = fakeBlock('p', op('pin', 'setDigitalOutput'), {}, {PIN: {shadow: '2'}, LEVEL: {shadow: '1'}});
        const other = fakeBlock('c', op('console', 'consolePrint'));
        const workspace = fakeWorkspace([enable, pinBlock, other]);
        const vm = fakeVm(c3);
        const plan = computeWorkspacePlan(workspace, vm);
        expect(plan).toBe(currentPinPlan());
        expect(plan.issues).toEqual({e: ['IO6 is also used by a Pins block'], p: ['IO6 is also used by I2C #1 SDA']});
        expect(pinPlanIssues('p')).toEqual(['IO6 is also used by I2C #1 SDA']);
        expect(pinPlanIssues('c')).toEqual([]);
        expect(pinPlanReasons()).toEqual(['IO6 is also used by a Pins block', 'IO6 is also used by I2C #1 SDA']);
        // The badge of a flagged block is ✗ whatever the capability report says.
        const badge = {value: badgeDataUrl('ok'),
            getValue () {
                return this.value;
            },
            setValue (v) {
                this.value = v;
            }};
        pinBlock.getField = name => (name === BADGE_FIELD ? badge : null);
        updateBlockBadge(pinBlock, {blocks: {[pinBlock.type]: {state: 'ok'}}});
        expect(badgeStateOf(badge.value)).toBe('missing');
        other.getField = name => (name === BADGE_FIELD ? badge : null);
        updateBlockBadge(other, {blocks: {[other.type]: {state: 'ok'}}});
        expect(badgeStateOf(badge.value)).toBe('ok');
    });

    test('no board: no plan, no reasons', () => {
        expect(computeWorkspacePlan(fakeWorkspace([]), fakeVm(null))).toBeNull();
        expect(pinPlanReasons()).toEqual([]);
        expect(planBlocksOf(fakeWorkspace([]), {})).toEqual([]);
    });
});

describe('a wired project', () => {
    const diagram = wires => ({
        version: 1,
        parts: [
            {id: 'board', part: 'spotpear-c3-minitv-144', name: 'Board', x: 0, y: 0},
            {id: 'servo-1', part: 'servo', name: 'Servo 1', x: 30, y: 0},
            {id: 'env-1', part: 'bmp280-aht20', name: 'BMP280 1', x: 30, y: 10}
        ],
        wires: wires.map(([from, to], i) => ({id: `w${i}`, from, to}))
    });
    const packs = [getBundledPack('c3-header-servo'), getBundledPack('c3-header-bmp280-aht20')];
    const servoSetup = fakeBlock('a', op('servo', 'setup'), {N: '1'}, {PIN: {shadow: '@servo-1:SIG'}});

    test('a block that names a part claims the pin the part is wired to; the generator gets the same', () => {
        const wired = diagram([['servo-1:SIG', 'board:IO6'], ['env-1:SDA', 'board:IO1'], ['env-1:SCL', 'board:IO20']]);
        const vm = fakeVm(c3, wired, packs);
        const workspace = fakeWorkspace([servoSetup]);
        const plan = computeWorkspacePlan(workspace, vm);
        expect(plan.issues.a).toEqual([]);
        expect(plan.claims).toContainEqual({pin: '2', blockId: 'a', owner: 'a Pins block', exclusive: false});
        expect(wiringForGenerator(workspace, vm)).toEqual({
            pins: {'@servo-1:SIG': '2'},
            engines: [{type: op('engines', 'enableI2c'), fields: {N: '1', SDA: '1', SCL: '4'}}],
            expanderPins: {}
        });
    });

    test('a part that is not wired stops the upload and is None for the generator', () => {
        const vm = fakeVm(c3, diagram([]), packs);
        const workspace = fakeWorkspace([servoSetup]);
        computeWorkspacePlan(workspace, vm);
        expect(pinPlanReasons()).toEqual(['Servo 1 is not wired to a pin of the board: connect it on the Wiring tab']);
        expect(wiringForGenerator(workspace, vm)).toEqual({pins: {'@servo-1:SIG': null}, engines: [], expanderPins: {}});
        expect(wiringForGenerator(workspace, fakeVm(null))).toBeNull();
    });

    test('a digital pin block on a pin of a placed I/O expander: the generator gets the pack\'s code for it', () => {
        const expander = {
            version: 1,
            parts: [
                {id: 'board', part: 'spotpear-c3-minitv-144', name: 'Board', x: 0, y: 0},
                {id: 'exp-1', part: 'pcf8574-module', name: 'Expander 1', x: 30, y: 0, config: {a1: true}}
            ],
            wires: [['exp-1:SDA', 'board:IO6'], ['exp-1:SCL', 'board:IO7'], ['exp-1:VCC', 'board:3V3'],
                ['exp-1:GND', 'board:GND']].map(([from, to], i) => ({id: `w${i}`, from, to}))
        };
        const vm = fakeVm(c3, expander, [getBundledPack('pxt-pca8574-pcf8574')]);
        const set = fakeBlock('s', op('pin', 'setDigitalOutput'), {}, {PIN: {shadow: '@exp-1:P5'}, LEVEL: {shadow: '1'}});
        const workspace = fakeWorkspace([set]);
        expect(computeWorkspacePlan(workspace, vm).issues.s).toEqual([]);
        const wiring = wiringForGenerator(workspace, vm);
        expect(wiring.expanderPins['@exp-1:P5']).toEqual({
            // eslint-disable-next-line no-template-curly-in-string -- the template the pack writes
            write: 'pcf8574.write_pin(1, 5, ${LEVEL})',
            read: 'pcf8574.read_pin(1, 5)',
            imports: ['import pcf8574'],
            setup: 'pcf8574.setup(1, 0x22, 1)'
        });
    });

    test('every dropdown filled when it opens is read again after the diagram changed', () => {
        // A block that holds a part shows the part's new name; one that holds a pin shows what is wired to it now
        // ("IO6 : SIG@Servo 1"); another version of the board names its pins differently.
        const calls = [];
        const dropdown = value => ({
            isOptionListDynamic: () => true,
            getValue: () => value,
            getOptions: useCache => calls.push(`options ${value} ${useCache}`),
            doValueUpdate_: v => calls.push(`update ${v}`),
            forceRerender: () => calls.push(`render ${value}`)
        });
        const fixed = {isOptionListDynamic: () => false, getValue: () => 'a'};
        const text = {getValue: () => 'text'};
        const block = {inputList: [{fieldRow: [dropdown('@servo-1:SIG'), dropdown('2'), fixed, text]}]};
        refreshDropdownTexts({getAllBlocks: () => [block]});
        expect(calls).toEqual([
            'options @servo-1:SIG false', 'update @servo-1:SIG', 'render @servo-1:SIG',
            'options 2 false', 'update 2', 'render 2'
        ]);
    });
});

describe('installPinPlan', () => {
    test('recomputes after a workspace change (debounced), sets tooltips, detaches cleanly', async () => {
        const enable = fakeBlock('e', op('engines', 'enableUart'), {N: '3', TX: '1', RX: '5'});
        const workspace = fakeWorkspace([enable]);
        const vm = fakeVm(c3);
        const plans = [];
        const detach = installPinPlan({Events: {UI: 'ui'}}, workspace, vm, plan => plans.push(plan));
        await new Promise(resolve => setTimeout(resolve, 5));
        expect(plans).toHaveLength(1);
        expect(enable.tooltip).toBe('✗ Cannot upload:\nthis board only has UART #1..2');
        enable.getField = name => (name === 'N' ? field('N', '1') : name === 'TX' ? field('TX', '1') : field('RX', '5'));
        workspace.fire({type: 'change'});
        workspace.fire({type: 'ui'});
        await new Promise(resolve => setTimeout(resolve, 5));
        expect(plans).toHaveLength(2);
        expect(enable.tooltip).toBe('original');
        detach();
        expect(currentPinPlan()).toBeNull();
    });
});

describe('what the board says about a pin', () => {
    const IO21 = 'IO21 ⚠ UART0 TX: the ROM bootloader prints its banner here at every reset';
    const badgeOf = block => {
        const badge = {value: badgeDataUrl('ok'),
            getValue () {
                return this.value;
            },
            setValue (v) {
                this.value = v;
            }};
        block.getField = name => (name === BADGE_FIELD ? badge : null);
        return badge;
    };

    test('a pin with a note: ⚠ badge, the note in the tooltip, the upload goes ahead', async () => {
        const write = fakeBlock('w', op('pin', 'setDigitalOutput'), {}, {PIN: {shadow: '3'}, LEVEL: {shadow: '1'}});
        const plain = fakeBlock('p', op('pin', 'setDigitalOutput'), {}, {PIN: {shadow: '1'}, LEVEL: {shadow: '1'}});
        const workspace = fakeWorkspace([write, plain]);
        const detach = installPinPlan({Events: {UI: 'ui'}}, workspace, fakeVm(c3), () => {});
        await new Promise(resolve => setTimeout(resolve, 5));
        expect(pinPlanWarnings('w')).toEqual([IO21]);
        expect(pinPlanWarnings('p')).toEqual([]);
        expect(pinPlanReasons()).toEqual([]);
        expect(write.tooltip).toBe(`⚠ Check the pins:\n${IO21}`);
        expect(plain.tooltip).toBe('original');
        const badge = badgeOf(write);
        updateBlockBadge(write, {blocks: {[write.type]: {state: 'ok'}}});
        expect(badgeStateOf(badge.value)).toBe('warning');
        // a block the board cannot run stays ✗
        updateBlockBadge(write, {blocks: {[write.type]: {state: 'missing'}}});
        expect(badgeStateOf(badge.value)).toBe('missing');
        detach();
        expect(pinPlanWarnings('w')).toEqual([]);
    });

    test('a block with a problem and a warning shows both in its tooltip', async () => {
        const enable = fakeBlock('e', op('engines', 'enableUart'), {N: '3', TX: '3', RX: '4'});
        const workspace = fakeWorkspace([enable]);
        const detach = installPinPlan({Events: {UI: 'ui'}}, workspace, fakeVm(c3), () => {});
        await new Promise(resolve => setTimeout(resolve, 5));
        expect(enable.tooltip).toBe('✗ Cannot upload:\nthis board only has UART #1..2\n\n⚠ Check the pins:\n' +
            `${IO21}\nIO20 ⚠ UART0 RX: the ROM bootloader listens here for a download request at boot`);
        detach();
    });

    describe('a wired project', () => {
        const wired = {
            version: 1,
            parts: [
                {id: 'board', part: 'spotpear-c3-minitv-144', name: 'Board', x: 0, y: 0},
                {id: 'servo-1', part: 'servo', name: 'Servo 1', x: 30, y: 0}
            ],
            wires: [['servo-1:SIG', 'board:IO21'], ['servo-1:GND', 'board:GND'], ['servo-1:V+', 'board:5V']]
                .map(([from, to], i) => ({id: `w${i}`, from, to}))
        };
        const vm = () => fakeVm(c3, wired, [getBundledPack('c3-header-servo')]);
        const meta = {pins: {PIN: ''}, engines: {}, provides: null, needs: null};

        test("argumentAdvice: a part names its pin's note; a board pin also what is wired to it", () => {
            const code = vm().wiringCode();
            expect(argumentAdvice(c3.manifest, code, meta, 'PIN', '@servo-1:SIG')).toEqual([
                {level: 'warning', text: IO21}
            ]);
            expect(argumentAdvice(c3.manifest, code, meta, 'PIN', '3').map(a => a.text)).toEqual([
                IO21,
                'IO21 is wired to Servo 1 on the Wiring tab: check this block is meant for it'
            ]);
            // a block of the servo's own pack is meant for it
            const own = Object.assign({}, meta, {pack: {id: 'c3-header-servo', parts: []}});
            expect(argumentAdvice(c3.manifest, code, own, 'PIN', '3').map(a => a.text)).toEqual([IO21]);
            expect(argumentAdvice(c3.manifest, code, meta, 'PIN', '1')).toEqual([]);
            expect(argumentAdvice(c3.manifest, code, meta, 'PIN', null)).toEqual([]);
            expect(argumentAdvice(c3.manifest, code, meta, 'PIN', 'None')).toEqual([]);
            // an enable block on a wired bus is what the bus needs: only the note
            const enable = {...meta, provides: {protocol: 'uart', number: 'N'}};
            expect(argumentAdvice(c3.manifest, code, enable, 'PIN', '3')).toEqual([{level: 'warning', text: IO21}]);
        });
    });

    test('colourPinDropdowns: orange for a pin with a note, red for an error, plain otherwise', () => {
        const classes = () => {
            const set = new Set();
            return {classList: {toggle: (name, on) => (on ? set.add(name) : set.delete(name)), set}};
        };
        const shadowOf = (value, root) => ({
            isShadow: () => true,
            getSvgRoot: () => root,
            inputList: [{fieldRow: [field('pins', value)]}]
        });
        const withShadow = (id, value, root) => {
            const block = fakeBlock(id, op('pin', 'setDigitalOutput'));
            const shadow = shadowOf(value, root);
            block.getInput = name => (name === 'PIN' ? {connection: {targetBlock: () => shadow}} : null);
            return block;
        };
        const risky = classes();
        const plain = classes();
        const blocks = [withShadow('a', '3', risky), withShadow('b', '1', plain)];
        colourPinDropdowns(fakeWorkspace(blocks), fakeVm(c3));
        expect([...risky.classList.set]).toEqual(['makerblocks-pin-warning']);
        expect([...plain.classList.set]).toEqual([]);
        // an error-level note
        const strict = Object.assign({}, c3, {manifest: JSON.parse(JSON.stringify(c3.manifest))});
        strict.manifest.pins.find(p => p.name === 'IO21').noteLevel = 'error';
        colourPinDropdowns(fakeWorkspace(blocks), fakeVm(strict));
        expect([...risky.classList.set]).toEqual(['makerblocks-pin-error']);
        // the pin changed to one with nothing to say
        colourPinDropdowns(fakeWorkspace([withShadow('a', '1', risky)]), fakeVm(c3));
        expect([...risky.classList.set]).toEqual([]);
    });

    test('announceChosenPin: a pin with a note says why, every time; other pins and fields say nothing', () => {
        const toasts = [];
        const listener = event => toasts.push(event.detail);
        window.addEventListener(PIN_ADVICE_TOAST_EVENT, listener);
        const parent = fakeBlock('w', op('pin', 'setDigitalOutput'));
        const shadow = {id: 's', isShadow: () => true, getParent: () => parent};
        parent.inputList = [
            {name: 'LEVEL', connection: {targetBlock: () => null}},
            {name: 'PIN', connection: {targetBlock: () => shadow}}
        ];
        const workspace = {getBlockById: id => ({s: shadow, w: parent})[id] || null};
        const vm = fakeVm(c3);
        vm.runtime.sayText = text => `«${text}»`;
        const choose = (value, old = '1', blockId = 's', name = 'pins') =>
            announceChosenPin(workspace, vm, {blockId, name, oldValue: old, newValue: value});
        expect(choose('3')).toBe(true);
        expect(choose('3')).toBe(true);
        expect(toasts).toEqual([
            {level: 'warning', texts: [`«${IO21}»`]},
            {level: 'warning', texts: [`«${IO21}»`]}
        ]);
        expect(choose('1', '3')).toBe(false);
        expect(choose('3', '3')).toBe(false);
        expect(choose('3', '1', 'gone')).toBe(false);
        // a field of the block itself that is no pin argument
        expect(choose('3', '1', 'w', 'LEVEL')).toBe(false);
        expect(toasts).toHaveLength(2);
        window.removeEventListener(PIN_ADVICE_TOAST_EVENT, listener);
    });
});
