import {bundledPartsFor, getBundledBoard, getBundledPack} from '@makerblocks/boards';

import {
    addressOf, addressText, applyValues, blockChangesForDiagram, busOfPins, busPins, diagramForBlocks, greyedBlocks,
    greyedNote, greyReasons, linkToParts, linksOf, unusedParts, valuesOfPart, revisionChanges
} from '../../../../src/lib/wiring/part-sync';
import {addPart, addWire, configurePart, removePart} from '../../../../src/lib/wiring/diagram';

const c3 = getBundledBoard('spotpear-c3-minitv-144');
const DEVICE = c3.manifest.deviceId;
const expanderPack = getBundledPack('pxt-pca8574-pcf8574');
const links = linksOf([{id: expanderPack.id, blocks: expanderPack.blocks}], DEVICE);
const [link] = links;
const catalogue = bundledPartsFor(c3.manifest);
const board = {version: 1, parts: [{id: 'board', part: c3.id, name: 'C3', x: 0, y: 0}], wires: []};
const context = (more = {}) => Object.assign({catalogue, manifest: c3.manifest, enabledI2c: {}, graveyard: new Map()},
    more);
const setup = (id, values, active = true) => ({
    id, link, active, values: Object.assign({N: '1', ADDRESS: '0x20', ENGINE: '1'}, values)
});
const wiresOf = (diagram, instance) => diagram.wires
    .filter(w => w.from.startsWith(`${instance}:`) || w.to.startsWith(`${instance}:`))
    .map(w => [w.from, w.to].sort().join(' '))
    .sort();

describe('the links of the packs', () => {
    test("the expander pack's setup block, its arguments and the blocks that name an expander", () => {
        expect(links).toHaveLength(1);
        expect(link.pack).toBe('pxt-pca8574-pcf8574');
        expect(link.setupType).toBe(`${DEVICE}_ioExpander_setup`);
        expect(link.args).toEqual({
            N: {kind: 'field', field: null},
            ADDRESS: {kind: 'shadow', field: 'addresses'},
            ENGINE: {kind: 'field', field: null}
        });
        // every block with N, and the hats with N
        expect(link.uses[`${DEVICE}_ioExpander_writePin`]).toEqual({kind: 'field', field: null});
        expect(link.uses.event_ioExpander_inputChanges).toEqual({kind: 'field', field: null});
        expect(link.uses[`${DEVICE}_ioExpander_setup`]).toBeUndefined();
        // the address reporter names no expander
        expect(link.uses[`${DEVICE}_ioExpander_address`]).toBeUndefined();
    });

    test('addresses as menus write them', () => {
        expect(addressText(0x39)).toBe('0x39');
        expect(addressText(0x3a)).toBe('0x3A');
        expect(addressOf('0x3A')).toBe(0x3a);
        expect(addressOf('57')).toBe(57);
        expect(addressOf('x')).toBeNull();
        expect(addressOf(null)).toBeNull();
    });

    test("an I2C bus's pins: the enable block's, else the board's own bus 1", () => {
        expect(busPins(context(), '1')).toEqual({sda: '2', scl: '5'});
        expect(busPins(context(), '2')).toBeNull();
        expect(busPins(context({enabledI2c: {2: {sda: '4', scl: '3'}}}), '2')).toEqual({sda: '4', scl: '3'});
        expect(busOfPins(context(), {sda: '2', scl: '5'})).toBe('1');
        expect(busOfPins(context({enabledI2c: {2: {sda: '4', scl: '3'}}}), {sda: '4', scl: '3'})).toBe('2');
        expect(busOfPins(context(), {sda: '4', scl: '3'})).toBeNull();
    });
});

describe('the diagram follows the setup blocks', () => {
    test('a new setup block places its part, named by its number, powered and on its bus, with its address', () => {
        const next = diagramForBlocks(board, context(), new Map(), [setup('s1', {N: '2', ADDRESS: '0x39'})]);
        const placed = next.parts.find(p => p.block === 's1');
        expect(placed.part).toBe('pcf8574-module');
        expect(placed.name).toBe('I/O expander module (PCF8574, PCA8574) 2');
        expect(placed.config).toEqual({
            expander: 2, chip: 'PCF8574A, PCA8574A', a2: false, a1: false, a0: true
        });
        expect(wiresOf(next, placed.id)).toEqual([
            `board:3V3 ${placed.id}:VCC`,
            `board:GND ${placed.id}:GND`,
            `board:IO6 ${placed.id}:SDA`,
            `board:IO7 ${placed.id}:SCL`
        ].map(pair => pair.split(' ').sort()
            .join(' '))
            .sort());
        expect(valuesOfPart(next, context(), placed, link)).toEqual({N: '2', ADDRESS: '0x39', ENGINE: '1'});
    });

    test('a changed address moves the jumpers; a changed bus moves the wires; nothing else changes', () => {
        const placedOnce = diagramForBlocks(board, context(), new Map(), [setup('s1')]);
        const before = new Map([['s1', setup('s1').values]]);
        const readdressed = diagramForBlocks(placedOnce, context(), before, [setup('s1', {ADDRESS: '0x26'})]);
        const part = readdressed.parts.find(p => p.block === 's1');
        expect(part.config).toMatchObject({chip: 'PCF8574, PCA8574', a2: true, a1: true, a0: false});
        // the same values again: the same diagram
        expect(diagramForBlocks(readdressed, context(), new Map([['s1', setup('s1', {ADDRESS: '0x26'}).values]]),
            [setup('s1', {ADDRESS: '0x26'})])).toBe(readdressed);
        const bus2 = context({enabledI2c: {2: {sda: '4', scl: '3'}}});
        const moved = diagramForBlocks(readdressed, bus2, new Map([['s1', setup('s1', {ADDRESS: '0x26'}).values]]),
            [setup('s1', {ADDRESS: '0x26', ENGINE: '2'})]);
        expect(wiresOf(moved, part.id)).toEqual(expect.arrayContaining([
            [`${part.id}:SDA`, 'board:IO20'].sort().join(' '),
            [`${part.id}:SCL`, 'board:IO21'].sort().join(' ')
        ]));
        expect(wiresOf(moved, part.id).some(w => w.includes('board:IO6'))).toBe(false);
        // a bus the program does not set up: the wires stay
        expect(diagramForBlocks(readdressed, context(), new Map([['s1', setup('s1', {ADDRESS: '0x26'}).values]]),
            [setup('s1', {ADDRESS: '0x26', ENGINE: '3'})])).toBe(readdressed);
    });

    test('a removed setup block removes its part; the block coming back (undo) brings the same part back', () => {
        const graveyard = new Map();
        const placed = diagramForBlocks(board, context({graveyard}), new Map(), [setup('s1')]);
        const part = placed.parts.find(p => p.block === 's1');
        const removed = diagramForBlocks(placed, context({graveyard}), new Map([['s1', setup('s1').values]]), []);
        expect(removed.parts.some(p => p.id === part.id)).toBe(false);
        expect(wiresOf(removed, part.id)).toEqual([]);
        const back = diagramForBlocks(removed, context({graveyard}), new Map(), [setup('s1')]);
        expect(back.parts.find(p => p.block === 's1')).toEqual(part);
        expect(wiresOf(back, part.id)).toEqual(wiresOf(placed, part.id));
        expect(graveyard.size).toBe(0);
    });

    test('a setup block takes a part of its kind and number that no block has, rather than placing one', () => {
        const loaded = Object.assign({}, board, {
            parts: board.parts.concat(
                {id: 'exp-1', part: 'pcf8574-module', name: 'Expander 1', x: 40, y: 0, config: {expander: 1}},
                {id: 'exp-2', part: 'pcf8574-module', name: 'Expander 2', x: 60, y: 0, config: {expander: 2}})
        });
        const linked = linkToParts(loaded, context(), [setup('s2', {N: '2'})], [setup('s2', {N: '2'})]);
        expect(linked.parts.find(p => p.id === 'exp-2').block).toBe('s2');
        expect(linked.parts.find(p => p.id === 'exp-1').block).toBeUndefined();
        // nothing of that number: nothing linked
        expect(linkToParts(loaded, context(), [setup('s3', {N: '3'})], [setup('s3', {N: '3'})])).toBe(loaded);
        // a new block in the program does the same, and its address goes to the part's jumpers
        const next = diagramForBlocks(loaded, context(), new Map(), [setup('s1', {ADDRESS: '0x39'})]);
        expect(next.parts).toHaveLength(3);
        expect(next.parts.find(p => p.id === 'exp-1')).toMatchObject({
            block: 's1', config: {expander: 1, chip: 'PCF8574A, PCA8574A', a0: true}
        });
    });

    test('a reporter dropped on the address (null) leaves the jumpers alone', () => {
        const placed = diagramForBlocks(board, context(), new Map(), [setup('s1', {ADDRESS: null})]);
        expect(placed.parts.find(p => p.block === 's1').config).toEqual({expander: 1});
    });
});

describe('the setup blocks follow the diagram', () => {
    const placed = diagramForBlocks(board, context(), new Map(), [setup('s1')]);
    const part = placed.parts.find(p => p.block === 's1');

    test("the part's jumpers and number change the block's address and number", () => {
        let changed = configurePart(placed, part.id, 'a0', true);
        changed = configurePart(changed, part.id, 'expander', 3);
        expect(blockChangesForDiagram(placed, changed, context(), links, [setup('s1')])).toEqual([
            {type: 'set', block: 's1', values: {N: '3', ADDRESS: '0x21'}}
        ]);
    });

    test('the part removed removes its block; the part back (undo) brings the block back', () => {
        const without = removePart(placed, part.id, catalogue);
        expect(blockChangesForDiagram(placed, without, context(), links, [setup('s1')])).toEqual([
            {type: 'remove', block: 's1'}
        ]);
        expect(blockChangesForDiagram(without, placed, context(), links, [])).toEqual([
            {type: 'restore', block: 's1', instance: part.id}
        ]);
    });

    test('a part of a pack placed on the diagram gets a setup block; a copy gets the next free number', () => {
        const added = Object.assign({}, placed, {
            parts: placed.parts.concat({id: 'pcf8574-module-9',
                part: 'pcf8574-module',
                name: 'X',
                x: 30,
                y: 0,
                config: {expander: 1}})
        });
        const [change] = blockChangesForDiagram(placed, added, context(), links, [setup('s1')]);
        expect(change).toMatchObject({type: 'create', instance: 'pcf8574-module-9', config: {expander: 2}});
        expect(change.values).toMatchObject({N: '2', ADDRESS: '0x20'});
    });
});

describe('greyed out', () => {
    const placed = diagramForBlocks(board, context(), new Map(), [setup('s1', {N: '1'})]);
    const part = placed.parts.find(p => p.block === 's1');
    const use = (id, key, refs = []) => ({id, type: `${DEVICE}_ioExpander_writePin`, key, refs});
    const plain = (id, refs) => ({id, type: `${DEVICE}_pin_setDigitalOutput`, key: null, refs});
    const partOf = ref => ref.slice(1, ref.indexOf(':'));

    test('nothing while the setup block runs and its part is there', () => {
        expect([...greyedBlocks(placed, links, [setup('s1')], [use('b1', '1')], partOf)]).toEqual([]);
        expect([...unusedParts(placed, links, [setup('s1')])]).toEqual([]);
    });

    test('a setup block not under a hat, the blocks that name its part and the part itself', () => {
        const floating = [setup('s1', {}, false)];
        expect([...greyedBlocks(placed, links, floating, [use('b1', '1'), plain('b2', [`@${part.id}:P3`])],
            partOf)].sort()).toEqual(['b1', 'b2', 's1']);
        expect([...unusedParts(placed, links, floating)]).toEqual([part.id]);
    });

    test('a block that names an expander no setup block sets up; a key worked out while running is left alone', () => {
        expect([...greyedBlocks(placed, links, [setup('s1')], [use('b1', '2'), use('b2', null)], partOf)])
            .toEqual(['b1']);
    });

    test('says why each block is greyed out', () => {
        const floating = [setup('s1', {}, false)];
        const reasons = greyReasons(placed, links, floating, [use('b1', '1'), plain('b2', [`@${part.id}:P3`])],
            partOf);
        expect(Object.fromEntries(reasons)).toEqual({
            s1: {why: 'loose'},
            b1: {why: 'notSetUp'},
            b2: {why: 'partUnused', part: part.id}
        });
        const empty = Object.assign({}, placed, {parts: placed.parts.filter(p => p.id !== part.id)});
        expect(Object.fromEntries(greyReasons(empty, links, [setup('s1')], [], partOf))).toEqual({
            s1: {why: 'noPart'}
        });
    });

    test('a greyed block says why in its tooltip, in the app\'s language', () => {
        const say = text => `«${text}»`;
        expect(greyedNote({why: 'loose'}, placed, say)).toBe(
            '«Greyed out: this setup block is not in a script, so it never runs.»\n' +
            '«A greyed-out block does nothing: a value reads as 0 and a condition as false.»');
        expect(greyedNote({why: 'partUnused', part: part.id}, placed, say).split('\n')[0]).toBe(
            `«Greyed out: it uses a pin of ${part.name}, which nothing sets up.»`);
        expect(greyedNote({why: 'notSetUp'}, placed, say).split('\n')[0]).toBe(
            '«Greyed out: no setup block in a script sets up what this block uses.»');
        expect(greyedNote({why: 'noPart'}, placed, say).split('\n')[0]).toBe(
            '«Greyed out: this setup block\'s part is not on the Wiring tab.»');
    });

    test('a part with no setup block at all (a project from before) is unused', () => {
        const unlinked = Object.assign({}, placed, {
            parts: placed.parts.map(p => (p.id === part.id ? Object.assign({}, p, {block: 'gone'}) : p))
        });
        expect([...unusedParts(unlinked, links, [])]).toEqual([part.id]);
    });
});

describe('the other packs with a setup block', () => {
    const packIds = ['drv-bme280', 'drv-sht3x', 'drv-ssd1306', 'drv-vl53l0x', 'c3-header-bmp280-aht20',
        'c3-header-neopixel', 'c3-header-servo', 'c3-header-buzzer', 'c3-header-ds18b20', 'drv-dht'];
    const all = linksOf(packIds.map(id => ({id, blocks: getBundledPack(id).blocks})), DEVICE);
    const linkOf = pack => all.find(l => l.pack === pack);
    const sensor = linkOf('drv-bme280');
    const pixels = linkOf('c3-header-neopixel');
    const busPads = id => {
        const placed = diagramForBlocks(board, context(), new Map(), [{id,
            link,
            active: true,
            values: {N: '1', ADDRESS: '0x20', ENGINE: '1'}}]);
        const part = placed.parts.find(p => p.block === id).id;
        return busWires(placed, part);
    };
    const busWires = (diagram, part) => wiresOf(diagram, part).filter(w => /:(SDA|SCL)\b/.test(w))
        .map(w => w.replace(part, 'X').split(' ')
            .sort()
            .join(' '))
        .sort();

    test('each names its setup block, its part and its key: the I2C bus, or the device number', () => {
        expect(all.map(l => [l.pack, l.link.part, l.link.key || null])).toEqual([
            ['drv-bme280', 'bme280', 'ENGINE'],
            ['drv-sht3x', 'sht3x', 'ENGINE'],
            ['drv-ssd1306', 'ssd1306', 'ENGINE'],
            ['drv-vl53l0x', 'vl53l0x', 'ENGINE'],
            ['c3-header-bmp280-aht20', 'bmp280-aht20', 'ENGINE'],
            ['c3-header-neopixel', 'neopixel', 'N'],
            ['c3-header-servo', 'servo', 'N'],
            ['c3-header-buzzer', 'buzzer', 'N'],
            ['c3-header-ds18b20', 'ds18b20', 'N'],
            ['drv-dht', 'dht', 'N']
        ]);
        expect(sensor.setupType).toBe(`${DEVICE}_bme280_setup`);
        expect(sensor.uses[`${DEVICE}_bme280_temperature`]).toEqual({kind: 'field', field: null});
        // drawing on the board's screen again names no OLED
        expect(Object.hasOwn(linkOf('drv-ssd1306').uses, `${DEVICE}_ssd1306_useBoard`)).toBe(false);
        expect(pixels.setupType).toBe(`${DEVICE}_pixels_init`);
        expect(pixels.uses[`${DEVICE}_pixels_show`]).toEqual({kind: 'field', field: null});
        // the rainbow colour reporter names no strip
        expect(Object.hasOwn(pixels.uses, `${DEVICE}_pixels_wheel`)).toBe(false);
    });

    test('a sensor set up on I2C 1 is placed powered and on the pins of bus 1, as the expander is', () => {
        const next = diagramForBlocks(board, context(), new Map(), [{id: 'b1',
            link: sensor,
            active: true,
            values: {ENGINE: '1'}}]);
        const placed = next.parts.find(p => p.block === 'b1');
        expect(placed.part).toBe('bme280');
        expect(busWires(next, placed.id)).toEqual(busPads('e1'));
        expect(wiresOf(next, placed.id).some(w => w.includes('board:GND'))).toBe(true);
        expect(valuesOfPart(next, context(), placed, sensor)).toEqual({ENGINE: '1'});
    });

    test('a sensor on the diagram that is not wired yet is taken by the setup block, then wired', () => {
        const loaded = Object.assign({}, board, {
            parts: board.parts.concat({id: 'bme-1', part: 'bme280', name: 'BME280', x: 40, y: 0})
        });
        const next = diagramForBlocks(loaded, context(), new Map(), [{id: 'b1',
            link: sensor,
            active: true,
            values: {ENGINE: '1'}}]);
        expect(next.parts).toHaveLength(2);
        expect(next.parts.find(p => p.id === 'bme-1').block).toBe('b1');
        expect(wiresOf(next, 'bme-1')).toHaveLength(4);
        // fed already (from a breadboard, say): its supply is left as it is
        const fed = Object.assign({}, loaded, {wires: [{id: 'w1', from: 'bme-1:VCC', to: 'bb-1:a1'}]});
        const taken = diagramForBlocks(fed, context(), new Map(), [{id: 'b1',
            link: sensor,
            active: true,
            values: {ENGINE: '1'}}]);
        expect(wiresOf(taken, 'bme-1').filter(w => w.includes('bme-1:VCC'))).toEqual(['bb-1:a1 bme-1:VCC']);
        expect(valuesOfPart(next, context(), next.parts.find(p => p.id === 'bme-1'), sensor)).toEqual({ENGINE: '1'});
    });

    test('a strip set up places its part, numbered, on its pin; the blocks of a strip not set up are greyed',
        () => {
            const init = {id: 'n1', link: pixels, active: true, values: {N: '1', PIN: '2', COUNT: '12'}};
            const next = diagramForBlocks(board, context(), new Map(), [init]);
            const placed = next.parts.find(p => p.block === 'n1');
            expect(placed).toMatchObject({part: 'neopixel', name: 'NeoPixel 1', config: {strip: 1}});
            expect(valuesOfPart(next, context(), placed, pixels)).toEqual({N: '1', PIN: '2'});
            const show = {id: 'show', type: `${DEVICE}_pixels_show`, key: '1', refs: []};
            const other = {id: 'other', type: `${DEVICE}_pixels_show`, key: '2', refs: []};
            expect(greyedBlocks(next, all, [init], [show, other], () => null)).toEqual(new Set(['other']));
            const loose = Object.assign({}, init, {active: false});
            expect(greyedBlocks(next, all, [loose], [show], () => null)).toEqual(new Set(['n1', 'show']));
            expect(greyedBlocks(next, all, [], [show], () => null)).toEqual(new Set(['show']));
        });

    test("a pin argument that holds the strip's own pin is not overwritten when the strip is rewired", () => {
        const init = {id: 'n1', link: pixels, active: true, values: {N: '1', PIN: '2', COUNT: '12'}};
        const placed = diagramForBlocks(board, context(), new Map(), [init]);
        const part = placed.parts.find(p => p.block === 'n1').id;
        const rewired = applyValues(placed, context(), part, pixels, {N: '1', PIN: '5'}, {N: '1', PIN: '2'});
        expect(blockChangesForDiagram(placed, rewired, context(), all, [init]))
            .toEqual([{type: 'set', block: 'n1', values: {PIN: '5'}}]);
        const named = Object.assign({}, init, {values: {N: '1', PIN: `@${part}:DIN`, COUNT: '12'}});
        expect(blockChangesForDiagram(placed, rewired, context(), all, [named])).toEqual([]);
    });

    test('a DHT: its model and number go to the part, and the part says them back', () => {
        const dht = linkOf('drv-dht');
        const dhtSetup = {id: 'd1', link: dht, active: true, values: {MODEL: 'DHT11', N: '2', PIN: '2'}};
        const next = diagramForBlocks(board, context(), new Map(), [dhtSetup]);
        const placed = next.parts.find(p => p.block === 'd1');
        expect(placed).toMatchObject({part: 'dht', name: 'DHT11 / DHT22 2', config: {dht: 2, model: 'DHT11'}});
        expect(valuesOfPart(next, context(), placed, dht)).toEqual({MODEL: 'DHT11', N: '2', PIN: '2'});
    });
});

describe('a part with a pin that chooses how it works: the I2S microphone', () => {
    test('its block places it wired, L/R to ground too; a wire to another pin changes the block', () => {
        const s3 = getBundledBoard('esp32-s3-devkitc-1');
        const pack = getBundledPack('drv-inmp441');
        const [mic] = linksOf([{id: pack.id, blocks: pack.blocks}], s3.manifest.deviceId);
        const empty = {version: 1, parts: [{id: 'board', part: s3.id, name: 'S3', x: 0, y: 0}], wires: []};
        const on = {catalogue: bundledPartsFor(s3.manifest), manifest: s3.manifest, enabledI2c: {}, graveyard: new Map()};
        const block = {id: 'm1', link: mic, active: true, values: {SD: '6', SCK: '5', WS: '4'}};
        const next = diagramForBlocks(empty, on, new Map(), [block]);
        const {id, part} = next.parts.find(p => p.block === 'm1');
        expect(part).toBe('inmp441');
        const wires = wiresOf(next, id);
        expect(wires).toHaveLength(6);
        ['3V3 VDD', 'GND GND', 'GND LR', 'IO6 SD', 'IO5 SCK', 'IO4 WS'].forEach(pair => {
            const [pad, pin] = pair.split(' ');
            expect(wires).toContain(`board:${pad} ${id}:${pin}`);
        });
        const moved = Object.assign({}, next, {wires: next.wires.map(w => JSON.parse(
            JSON.stringify(w).replace('board:IO6', 'board:IO7')))});
        expect(blockChangesForDiagram(next, moved, on, [mic], [block]))
            .toEqual([{type: 'set', block: 'm1', values: {SD: '7'}}]);
    });

    test("an I2S speaker's block places the amplifier, wired; a data wire moved by hand reaches the block", () => {
        const xiao = getBundledBoard('xiao-esp32s3');
        const pack = getBundledPack('drv-i2s-speaker');
        const [speaker] = linksOf([{id: pack.id, blocks: pack.blocks}], xiao.manifest.deviceId);
        const empty = {version: 1, parts: [{id: 'board', part: xiao.id, name: 'XIAO', x: 0, y: 0}], wires: []};
        const on = {catalogue: bundledPartsFor(xiao.manifest), manifest: xiao.manifest, enabledI2c: {}, graveyard: new Map()};
        const block = {id: 'a1', link: speaker, active: true, values: {N: '1', DIN: '9', BCLK: '7', LRC: '8'}};
        const next = diagramForBlocks(empty, on, new Map(), [block]);
        const {id, part} = next.parts.find(p => p.block === 'a1');
        expect(part).toBe('max98357a');
        expect(wiresOf(next, id)).toEqual([
            `board:3V3 ${id}:VIN`, `board:D10 ${id}:DIN`, `board:D8 ${id}:BCLK`, `board:D9 ${id}:LRC`, `board:GND ${id}:GND`
        ].sort());
        const moved = Object.assign({}, next, {wires: next.wires.map(w => JSON.parse(
            JSON.stringify(w).replace('board:D10', 'board:D3')))});
        expect(blockChangesForDiagram(next, moved, on, [speaker], [block]))
            .toEqual([{type: 'set', block: 'a1', values: {DIN: '4'}}]);
    });
});

describe('one block for two parts: the microphones with an analog output', () => {
    const s3 = getBundledBoard('esp32-s3-devkitc-1');
    const pack = getBundledPack('drv-analog-mic');
    const [mic] = linksOf([{id: pack.id, blocks: pack.blocks}], s3.manifest.deviceId);
    const empty = {version: 1, parts: [{id: 'board', part: s3.id, name: 'S3', x: 0, y: 0}], wires: []};
    const on = {catalogue: bundledPartsFor(s3.manifest), manifest: s3.manifest, enabledI2c: {}, graveyard: new Map()};

    test('the setup block places the MAX9814, wired; its GAIN and AR pins stay open', () => {
        const block = {id: 'm1', link: mic, active: true, values: {N: '1', PIN: '4'}};
        const next = diagramForBlocks(empty, on, new Map(), [block]);
        const {id, part} = next.parts.find(p => p.block === 'm1');
        expect(part).toBe('max9814');
        expect(wiresOf(next, id)).toEqual([`board:3V3 ${id}:VDD`, `board:GND ${id}:GND`, `board:IO4 ${id}:AO`].sort());
    });

    test('a sound sensor already on the diagram is taken instead of a new part', () => {
        const {diagram, id} = addPart(empty, on.catalogue, 'sound-sensor');
        const wired = addWire(diagram, 'board:IO2', `${id}:AO`, '#fff').diagram;
        const block = {id: 'm1', link: mic, active: true, values: {N: '1', PIN: '2'}};
        const next = diagramForBlocks(wired, on, new Map(), [block]);
        expect(next.parts).toHaveLength(2);
        expect(next.parts.find(p => p.id === id)).toMatchObject({part: 'sound-sensor', block: 'm1'});
        expect(wiresOf(next, id)).toContain(`board:IO2 ${id}:AO`);
    });
});

describe('a colour screen: its settings are in the block and on the part', () => {
    const s3 = getBundledBoard('esp32-s3-devkitc-1');
    const pack = getBundledPack('drv-st7789');
    const [screen] = linksOf([{id: pack.id, blocks: pack.blocks}], s3.manifest.deviceId);
    const empty = {version: 1, parts: [{id: 'board', part: s3.id, name: 'S3', x: 0, y: 0}], wires: []};
    const on = {
        catalogue: bundledPartsFor(s3.manifest),
        manifest: s3.manifest,
        enabledI2c: {},
        graveyard: new Map(),
        enabledSpi: {1: {sck: '12', mosi: '11'}}
    };
    const VALUES = {
        N: '1', PANEL: '2.25"', COLOURS: '–', SPI: '1', CS: '7', DC: '4', RST: '3', BL: '1', LIT: '–'
    };
    const block = values => ({id: 'b1', link: screen, active: true, values: Object.assign({}, VALUES, values)});

    test('the setup block places it wired; without a pin RST goes to the supply', () => {
        const next = diagramForBlocks(empty, on, new Map(), [block()]);
        const placed = next.parts.find(p => p.block === 'b1');
        expect(placed).toMatchObject({part: 'st7789', config: {number: 1, panel: '2.25"', colours: '–', lit: '–'}});
        const ends = wiresOf(next, placed.id);
        expect(ends).toEqual(['IO12 SCL', 'IO11 SDA', 'IO7 CS', 'IO4 DC', 'IO3 RST', 'IO1 BL', '3V3 VCC', 'GND GND']
            .map(wire => wire.split(' ')).map(([pad, pin]) => `board:${pad} ${placed.id}:${pin}`)
            .sort());
        expect(valuesOfPart(next, on, placed, screen)).toEqual(VALUES);
        const fixed = diagramForBlocks(next, on, new Map([['b1', VALUES]]), [block({RST: 'None'})]);
        expect(wiresOf(fixed, placed.id)).toContain(`board:3V3 ${placed.id}:RST`);
    });

    test('the other level for the backlight, chosen on the part, goes to the block', () => {
        const next = diagramForBlocks(empty, on, new Map(), [block()]);
        const {id} = next.parts.find(p => p.block === 'b1');
        const changed = configurePart(next, id, 'lit', 'HIGH');
        expect(blockChangesForDiagram(next, changed, on, [screen], [block()]))
            .toEqual([{type: 'set', block: 'b1', values: {LIT: 'HIGH'}}]);
    });
});

describe('another board as a part: the Bluetooth adapter', () => {
    const devkit = getBundledBoard('esp32-s3-devkitc-1');
    const pack = getBundledPack('bluetooth-sound');
    const [adapter] = linksOf([{id: pack.id, blocks: pack.blocks}], devkit.manifest.deviceId);
    const empty = {version: 1, parts: [{id: 'board', part: devkit.id, name: 'Board', x: 0, y: 0}], wires: []};
    const on = {
        catalogue: bundledPartsFor(devkit.manifest), manifest: devkit.manifest, enabledI2c: {}, graveyard: new Map()
    };
    const block = {
        id: 'a1', link: adapter, active: true, values: {N: '1', TX: '5', RX: '4', LRC: '6', BCLK: '7', DIN: '15'}
    };

    test('its setup block places it with six wires, none of them for power; a wire moved by hand reaches the block', () => {
        const next = diagramForBlocks(empty, on, new Map(), [block]);
        const {id, part} = next.parts.find(p => p.block === 'a1');
        expect(part).toBe('bluetooth-adapter');
        expect(wiresOf(next, id)).toEqual([
            `${id}:IO32 board:IO4`, `${id}:IO33 board:IO5`, `${id}:IO25 board:IO6`, `${id}:IO26 board:IO7`,
            `${id}:IO27 board:IO15`, `${id}:GND board:GND`
        ].sort());
        const moved = Object.assign({}, next, {wires: next.wires.map(w => JSON.parse(
            JSON.stringify(w).replace('"board:IO15"', '"board:IO16"')))});
        expect(blockChangesForDiagram(next, moved, on, [adapter], [block]))
            .toEqual([{type: 'set', block: 'a1', values: {DIN: '16'}}]);
    });
});

describe('the distance sensor and the colour sensor', () => {
    const s3 = getBundledBoard('esp32-s3-devkitc-1');
    const linkOf = id => linksOf([{id, blocks: getBundledPack(id).blocks}], s3.manifest.deviceId)[0];
    const on = {catalogue: bundledPartsFor(s3.manifest), manifest: s3.manifest, enabledI2c: {}, graveyard: new Map()};
    const dev = {id: 'board', part: s3.id, name: 'S3', x: 0, y: 0};
    const sonar = linkOf('drv-hcsr04');

    test('a distance sensor block places the 3.3 V sensor, wired; its number and pins follow each other', () => {
        const block = {id: 's2', link: sonar, active: true, values: {N: '2', TRIG: '1', ECHO: '4'}};
        const next = diagramForBlocks({version: 1, parts: [dev], wires: []}, on, new Map(), [block]);
        const {id, part, config} = next.parts.find(p => p.block === 's2');
        expect(part).toBe('hc-sr04');
        expect(config).toEqual({sensor: 2});
        expect(wiresOf(next, id).sort()).toEqual([
            `board:3V3 ${id}:VCC`, `board:GND ${id}:GND`, `board:IO1 ${id}:TRIG`, `board:IO4 ${id}:ECHO`
        ].sort());
        const moved = Object.assign({}, next, {wires: next.wires.map(w => JSON.parse(
            JSON.stringify(w).replace('board:IO4', 'board:IO7')))});
        expect(blockChangesForDiagram(next, moved, on, [sonar], [block]))
            .toEqual([{type: 'set', block: 's2', values: {ECHO: '7'}}]);
    });

    test('the 5 V sensor placed on the diagram gets the same block, and keeps its divider while it is not touched', () => {
        const classic = {id: 'far', part: 'hc-sr04-5v', name: 'Far', x: 0, y: 0};
        const wires = [['board:5V', 'far:VCC'], ['board:GND', 'far:GND'], ['board:IO1', 'far:TRIG'], ['far:ECHO', 'r:A'],
            ['r:B', 'board:IO4']].map(([from, to], i) => ({id: `w${i}`, from, to}));
        const empty = {version: 1, parts: [dev], wires: []};
        const wired = {version: 1, parts: [dev, classic, {id: 'r', part: 'resistor', name: 'R', x: 9, y: 9}], wires};
        const created = blockChangesForDiagram(empty, wired, on, [sonar], []).filter(c => c.type === 'create');
        expect(created).toMatchObject([{instance: 'far', values: {N: '1', TRIG: '1'}}]);
        const linked = Object.assign({}, wired, {
            parts: wired.parts.map(p => (p.id === 'far' ? Object.assign({}, p, {block: 's1'}) : p))
        });
        const values = {N: '1', TRIG: '1', ECHO: '4'};
        const block = {id: 's1', link: sonar, active: true, values: Object.assign({}, values, {TRIG: '2'})};
        const next = diagramForBlocks(linked, on, new Map([['s1', values]]), [block]);
        expect(wiresOf(next, 'far')).toContain('board:IO2 far:TRIG');
        expect(next.wires.filter(w => `${w.from} ${w.to}`.includes('far:ECHO'))).toHaveLength(1);
    });

    test('a colour sensor, VL53L0X or distance grid block places its sensor on the board\'s I2C bus', () => {
        for (const [pack, sensor] of [['drv-tcs34725', 'tcs34725'], ['drv-vl53l0x', 'vl53l0x'],
            ['drv-vl53l5cx', 'vl53l5cx']]) {
            const next = diagramForBlocks({version: 1, parts: [dev], wires: []}, on, new Map(),
                [{id: 'c1', link: linkOf(pack), active: true, values: {ENGINE: '1'}}]);
            const {id, part} = next.parts.find(p => p.block === 'c1');
            expect(part).toBe(sensor);
            expect(wiresOf(next, id).sort()).toEqual([
                `board:3V3 ${id}:VIN`, `board:GND ${id}:GND`, `board:IO8 ${id}:SDA`, `board:IO9 ${id}:SCL`
            ].sort());
        }
    });
});

describe('an SPI part: the e-Paper Driver HAT', () => {
    const s3 = getBundledBoard('esp32-s3-devkitc-1');
    const pack = getBundledPack('drv-epaper');
    const [hat] = linksOf([{id: pack.id, blocks: pack.blocks}], s3.manifest.deviceId);
    const HAT = 'waveshare-epaper-driver-hat';
    const parts = bundledPartsFor(s3.manifest);
    const empty = {version: 1, parts: [{id: 'board', part: s3.id, name: 'S3', x: 0, y: 0}], wires: []};
    const on = (enabledSpi = {}, more = {}) => Object.assign({
        catalogue: parts, manifest: s3.manifest, enabledI2c: {}, enabledSpi, graveyard: new Map()
    }, more);
    const VALUES = {N: '1', HAT, PANEL: '2.9" V2', SPI: '1', CS: '7', DC: '4', RST: '3', BUSY: '1', PWR: 'None'};
    const block = (values = {}, id = 'e1') => ({
        id, link: hat, active: true, values: Object.assign({}, VALUES, values)
    });
    const SPI1 = {1: {sck: '12', mosi: '11'}};
    const wired = (diagram, id) => Object.fromEntries(diagram.wires
        .map(w => [w.from, w.to].sort((a, b) => a.startsWith('board:') - b.startsWith('board:')))
        .filter(([part]) => part.startsWith(`${id}:`))
        .map(([part, pad]) => [part.split(':')[1], pad.split(':')[1]]));
    const idOf = (diagram, blockId = 'e1') => diagram.parts.find(p => p.block === blockId).id;

    test('a new setup block places the HAT, wired to the SPI bus, its pins and the supply, PWR too', () => {
        const next = diagramForBlocks(empty, on(SPI1), new Map(), [block()]);
        const placed = next.parts.find(p => p.block === 'e1');
        expect(placed).toMatchObject({part: HAT, config: {number: 1, panel: '2.9" V2'}});
        const pads = wired(next, placed.id);
        expect(pads).toEqual({
            CLK: 'IO12',
            DIN: 'IO11',
            CS: 'IO7',
            DC: 'IO4',
            RST: 'IO3',
            BUSY: 'IO1',
            PWR: pads.VCC,
            VCC: pads.VCC,
            GND: pads.GND
        });
        expect(parts[s3.id].pins[pads.VCC].volts).toBe(3.3);
        expect(valuesOfPart(next, on(SPI1), placed, hat)).toEqual(VALUES);
    });

    test('PWR moves between a pin and the supply with the block, and the block with the wire', () => {
        const placed = diagramForBlocks(empty, on(SPI1), new Map(), [block()]);
        const id = idOf(placed);
        const moved = diagramForBlocks(placed, on(SPI1), new Map([['e1', VALUES]]), [block({PWR: '6'})]);
        expect(wired(moved, id).PWR).toBe('IO6');
        expect(blockChangesForDiagram(placed, moved, on(SPI1), [hat], [block()]))
            .toEqual([{type: 'set', block: 'e1', values: {PWR: '6'}}]);
        expect(blockChangesForDiagram(moved, placed, on(SPI1), [hat], [block({PWR: '6'})]))
            .toEqual([{type: 'set', block: 'e1', values: {PWR: 'None'}}]);
    });

    test('the enable block added or changed later: the wires follow it, those of another bus do not', () => {
        const placed = diagramForBlocks(empty, on(), new Map(), [block()]);
        const id = idOf(placed);
        expect(wired(placed, id).CLK).toBeUndefined();
        const before = new Map([['e1', VALUES]]);
        const later = diagramForBlocks(placed, on(SPI1, {movedBuses: {i2c: [], spi: ['1']}}), before, [block()]);
        expect(wired(later, id)).toMatchObject({CLK: 'IO12', DIN: 'IO11'});
        const other = on(Object.assign({2: {sck: '5', mosi: '6'}}, SPI1), {movedBuses: {i2c: [], spi: ['2']}});
        expect(diagramForBlocks(later, other, before, [block()])).toBe(later);
    });

    test("wires to other pins change the bus's enable block, or ask for one; a wire to a pin without SPI does not", () => {
        const placed = diagramForBlocks(empty, on(SPI1), new Map(), [block()]);
        const id = idOf(placed);
        const rewire = (diagram, pin, pad) => Object.assign({}, diagram, {
            wires: diagram.wires.filter(w => w.from !== `${id}:${pin}` && w.to !== `${id}:${pin}`)
                .concat({id: `new-${pin}`, from: `board:${pad}`, to: `${id}:${pin}`})
        });
        const changed = rewire(placed, 'CLK', 'IO13');
        const enable = {type: 'enable', protocol: 'spi', number: '1', pins: {sck: '13', mosi: '11'}};
        expect(blockChangesForDiagram(placed, changed, on(SPI1), [hat], [block()])).toEqual([enable]);
        // no enable block yet: the same change, which makes one
        const loose = diagramForBlocks(empty, on(), new Map(), [block()]);
        const half = rewire(loose, 'CLK', 'IO13');
        expect(blockChangesForDiagram(loose, half, on(), [hat], [block()])).toEqual([]);
        expect(blockChangesForDiagram(half, rewire(half, 'DIN', 'IO11'), on(), [hat], [block()])).toEqual([enable]);
        // the wires of a bus that is there: the block takes its number
        const two = on(Object.assign({2: {sck: '13', mosi: '11'}}, SPI1));
        expect(blockChangesForDiagram(placed, changed, two, [hat], [block()]))
            .toEqual([{type: 'set', block: 'e1', values: {SPI: '2'}}]);
        // a second HAT on the same bus keeps it: this one gets a bus of its own
        const second = block({N: '2'}, 'e2');
        expect(blockChangesForDiagram(placed, changed, on(SPI1), [hat], [block(), second])).toEqual([
            Object.assign({}, enable, {number: '2'}), {type: 'set', block: 'e1', values: {SPI: '2'}}
        ]);
        expect(blockChangesForDiagram(placed, rewire(placed, 'CLK', '3V3'), on(SPI1), [hat], [block()])).toEqual([]);
        expect(blockChangesForDiagram(placed, rewire(placed, 'CLK', 'IO11'), on(SPI1), [hat], [block()])).toEqual([]);
    });

    test('the older HAT, which has no PWR, gets the same setup block when it is placed', () => {
        const old = `${HAT}-rev2-2`;
        const next = Object.assign({}, empty, {
            parts: empty.parts.concat({id: 'hat-1', part: old, name: 'HAT', x: 40, y: 0, config: {panel: '4.2" V2'}})
        });
        expect(blockChangesForDiagram(empty, next, on(), [hat], [])).toEqual([{
            type: 'create', instance: 'hat-1', link: hat, values: {N: '1', HAT: old, PANEL: '4.2" V2', PWR: 'None'}
        }]);
        expect(linkToParts(next, on(), [block()], [block()]).parts[1].block).toBe('e1');
        expect(unusedParts(next, [hat], [])).toEqual(new Set(['hat-1']));
    });

    test('the revision chosen in the block swaps the HAT: its place, settings and wires stay, PWR comes and goes', () => {
        const old = `${HAT}-rev2-2`;
        const pwr = {PWR: '6'};
        const placed = diagramForBlocks(empty, on(SPI1), new Map(), [block(pwr)]);
        const id = idOf(placed);
        const was = placed.parts.find(p => p.id === id);
        const before = new Map([['e1', Object.assign({}, VALUES, pwr)]]);
        const setups = [block({HAT: old, PWR: '6'})];
        const older = diagramForBlocks(placed, on(SPI1), before, setups);
        const now = older.parts.find(p => p.id === id);
        expect(now).toEqual(Object.assign({}, was, {part: old, name: `${parts[old].name} 1`}));
        const {PWR, ...rest} = wired(placed, id);
        expect(PWR).toBe('IO6');
        expect(wired(older, id)).toEqual(rest);
        // The older HAT has no PWR: neither has its block, once, when the revision changes.
        expect(revisionChanges(older, on(SPI1), before, setups))
            .toEqual([{type: 'set', block: 'e1', values: {PWR: 'None'}}]);
        expect(revisionChanges(older, on(SPI1), new Map([['e1', setups[0].values]]), setups)).toEqual([]);
        // And back: PWR to the supply.
        const newer = diagramForBlocks(older, on(SPI1), new Map([['e1', Object.assign({}, VALUES, {HAT: old})]]),
            [block()]);
        expect(newer.parts.find(p => p.id === id)).toEqual(was);
        expect(wired(newer, id)).toEqual(Object.assign({}, rest, {PWR: rest.VCC}));
    });

    test('a block for the older HAT places that one; two HATs of different revisions get two numbers', () => {
        const old = `${HAT}-rev2-2`;
        const first = diagramForBlocks(empty, on(SPI1), new Map(), [block({HAT: old})]);
        expect(first.parts[1]).toMatchObject({part: old, block: 'e1'});
        const second = Object.assign({}, first, {
            parts: first.parts.concat({id: 'hat-9', part: HAT, name: 'HAT', x: 40, y: 40, config: {}})
        });
        expect(blockChangesForDiagram(first, second, on(SPI1), [hat], [block({HAT: old})]))
            .toMatchObject([{type: 'create', instance: 'hat-9', values: {N: '2', HAT}, config: {number: 2}}]);
    });
});
