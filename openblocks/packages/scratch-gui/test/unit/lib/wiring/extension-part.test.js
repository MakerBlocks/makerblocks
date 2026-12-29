import {bundledPartsFor, getBundledBoard, getBundledPack, loadBundledIndex} from '@makerblocks/boards';
import listing from '../../../../../makerblocks-boards/parts/listing.json';

import {closestParts, evidenceOf} from '../../../../src/lib/wiring/closest-parts';
import {diagramToSave} from '../../../../src/lib/wiring/diagram';
import {PLAIN_BLOCK, partOfExtension, placeForExtension} from '../../../../src/lib/wiring/extension-part';
import {buildLibrary} from '../../../../src/lib/wiring/library';
import {linkToParts, linksOf, unusedParts} from '../../../../src/lib/wiring/part-sync';
import {buildPartsIndex} from '../../../../src/lib/wiring/parts-search';

const PACK = 'makecode-pxt-thing';
const {manifest} = getBundledBoard('esp32-s3-devkitc-1');
const {catalogue, collections} = buildLibrary(bundledPartsFor(manifest), loadBundledIndex(), [], {}, 'en');
const index = buildPartsIndex({catalogue, collections, listing});

/** What an extension of this name and code brings. */
const record = (name, driver = '', blocks = {categories: []}) => ({
    id: PACK, pack: {id: PACK, name, description: ''}, blocks, driver, url: 'https://github.com/someone/pxt-thing'
});
const closest = (name, driver, isSimulated = () => true) =>
    closestParts(evidenceOf(record(name, driver), listing), index, isSimulated);

describe('the parts closest to an extension', () => {
    test('the chip it names comes first', () => {
        expect(closest('VL53L0X ranging')[0]).toMatchObject({reason: 'chip', detail: 'VL53L0X'});
    });

    test('else a part with the I2C address in its code, with that address as the reason', () => {
        const [first] = closest('Ranger', 'ADDR = 0x29\ni2c.writeto(0x29, b"")');
        expect(first).toMatchObject({reason: 'address', detail: '0x29'});
        expect(catalogue[first.part]).toBeDefined();
    });

    test('else the same kind of part', () => {
        const found = closest('Ultrasonic distance');
        expect(found[0].reason).toBe('kind');
        expect(found.map(({part}) => part)).toContain('hc-sr04');
    });

    test('three at most, only what the simulator has, and nothing for a name that says nothing', () => {
        expect(closest('Servo motor distance light temperature').length).toBeLessThanOrEqual(3);
        expect(closest('Ultrasonic distance', '', part => part === 'hc-sr04')).toHaveLength(1);
        expect(closest('Ultrasonic distance', '', () => false)).toEqual([]);
        expect(closest('Zorblax')).toEqual([]);
    });
});

describe('the part of an extension on the diagram', () => {
    const board = {
        version: 1, parts: [{id: 'board', part: 'esp32-s3-devkitc-1', name: 'Board', x: 0, y: 0}], wires: []
    };
    const place = (diagram, part, more = {}) => placeForExtension(diagram, {catalogue, manifest},
        Object.assign({name: 'Thing', pack: PACK, part, usesI2c: true}, more));

    test('a plain block takes its name and gets power and the bus of the board', () => {
        const {diagram, id} = place(board, PLAIN_BLOCK);
        expect(partOfExtension(diagram, PACK)).toMatchObject({id, part: PLAIN_BLOCK, name: 'Thing', extension: PACK});
        const pins = diagram.wires.flatMap(({from, to}) => [from, to]).filter(end => end.startsWith(`${id}:`));
        expect(pins.map(end => end.split(':')[1]).sort()).toEqual(['GND', 'SCL', 'SDA', 'VCC']);
        // kept in the project
        expect(partOfExtension(diagramToSave(diagram), PACK).extension).toBe(PACK);
    });

    test('an extension without I2C leaves the bus of a plain block open', () => {
        const {diagram} = place(board, PLAIN_BLOCK, {usesI2c: false});
        expect(diagram.wires).toHaveLength(2);
    });

    test('another choice takes the place of the first; the same one changes nothing', () => {
        const first = place(board, PLAIN_BLOCK);
        const moved = Object.assign({}, first.diagram, {parts: first.diagram.parts.map(part => (
            part.id === first.id ? Object.assign({}, part, {x: 70, y: 30}) : part))});
        const second = place(moved, 'hc-sr04');
        expect(second.diagram.parts.filter(part => part.extension === PACK)).toHaveLength(1);
        expect(partOfExtension(second.diagram, PACK)).toMatchObject({part: 'hc-sr04', x: 70, y: 30});
        expect(second.diagram.wires.some(({from, to}) => `${from} ${to}`.includes(`${first.id}:`))).toBe(false);
        expect(place(second.diagram, 'hc-sr04').diagram).toBe(second.diagram);
    });

    test("the setup blocks of the part's own pack leave it alone", () => {
        const [id, part] = Object.entries(catalogue).find(([, each]) => each.pack === 'pxt-pca8574-pcf8574');
        const pack = getBundledPack(part.pack);
        const links = linksOf([{id: pack.id, blocks: pack.blocks}], manifest.deviceId);
        const {diagram} = place(board, id);
        const context = {catalogue, manifest, enabledI2c: {}, graveyard: new Map()};
        const setup = {id: 's1', link: links[0], active: true, values: {N: '1', ADDRESS: '0x20', ENGINE: '1'}};
        expect(linkToParts(diagram, context, [setup], [setup])).toBe(diagram);
        expect(unusedParts(diagram, links, []).size).toBe(0);
    });
});
