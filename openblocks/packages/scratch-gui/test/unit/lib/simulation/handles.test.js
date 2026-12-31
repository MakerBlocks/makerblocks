import {
    EMPTY_ASSEMBLY, MODULES, NO_TURN, addPiece, around, posesOf, raiseItem, roomOfGroup, shapeModule, shapeUse,
    standItem, thingModule, turned
} from '@makerblocks/simulator';

import {handlesOf, holdHandle} from '../../../../src/lib/simulation/handles';

const moduleOf = use => MODULES[use] || shapeModule(use) || thingModule(use);
const settle = (assembly, id) => standItem(assembly, id, moduleOf);

const size = {width: 800, height: 600};
const minus = (a, b) => a.map((n, i) => n - b[i]);
const dot = (a, b) => a.reduce((sum, n, i) => sum + (n * b[i]), 0);
const cross = (a, b) => [(a[1] * b[2]) - (a[2] * b[1]), (a[2] * b[0]) - (a[0] * b[2]), (a[0] * b[1]) - (a[1] * b[0])];
const unit = a => a.map(n => n / Math.hypot(...a));

/** A camera at `eye` that looks at `target`; `LENS` pixels wide is what is as far away as it is wide. */
const LENS = 800;
const viewFrom = (eye, target = [0, 0, 0]) => {
    const way = unit(minus(target, eye));
    const right = unit(cross(way, [0, 1, 0]));
    const up = cross(right, way);
    return {
        eye,
        size,
        project: at => {
            const seen = minus(at, eye);
            const away = dot(seen, way);
            return {x: 400 + (dot(seen, right) / away * LENS), y: 300 - (dot(seen, up) / away * LENS)};
        },
        ray: (x, y) => ({
            from: eye,
            way: unit(way.map((n, i) => n + (right[i] * (x - 400) / LENS) + (up[i] * (300 - y) / LENS)))
        })
    };
};
const FRONT = viewFrom([80, 200, 300]);

const worldOf = (...pieces) => pieces.reduce(
    (assembly, [use, place]) => addPiece(assembly, use, place).assembly, EMPTY_ASSEMBLY);
const free = (x = 0, y = 0, z = 0) => ({at: [x, y, z], turn: NO_TURN});
const box = worldOf([shapeUse('block'), free()]);
const itemOf = (assembly, id) => assembly.items.find(item => item.id === id);

/** Drag a handle from where it is to where a place of the world is seen. */
const drag = (assembly, id, name, to, {view = FRONT, isShift = false} = {}) => {
    const handle = handlesOf(assembly, id, moduleOf, view).find(other => other.name === name);
    const hold = holdHandle(name, {assembly, id, moduleOf, view, settle}, handle);
    return hold(typeof to === 'function' ? to(handle) : view.project(to), isShift);
};
/** A canvas point `degrees` further around a middle, seen from straight above, at a distance in pixels. */
const ABOVE = viewFrom([0, 400, 0.01]);
const onRing = (degrees, pixels) => ({x: 400 + (pixels * Math.sin(degrees * Math.PI / 180)),
    y: 300 + (pixels * Math.cos(degrees * Math.PI / 180))});

describe('the handles of the 3D world', () => {
    const names = (assembly, id, view = FRONT) => handlesOf(assembly, id, moduleOf, view).map(({name}) => name);

    test('what stands free is lifted and turned around three axes; only a thing of the world grows', () => {
        const turns = ['turn:y', 'lift', 'turn:z', 'turn:x'];
        expect(names(worldOf(['beam-5', free()]), 'beam-5+1')).toEqual(turns);
        expect(names(box, 'block+1')).toEqual(expect.arrayContaining([...turns, 'size:0,1,0', 'size:1,0,1', 'size:0,0,1']));
        // seen from the other side, left and right are as they are seen
        expect(names(box, 'block+1', viewFrom([-80, 200, 300])).slice(0, 4)).toEqual(['turn:y', 'lift', 'turn:x', 'turn:z']);
        // a tile only turns
        expect(names(worldOf([shapeUse('tile-wave'), free()]), 'tile+1')).toEqual(['turn:y']);
        // a cup grows as a whole, a lamp not at all, and a mat stays flat
        expect(names(worldOf(['cup.200', free()]), 'cup+1').filter(name => name.startsWith('size'))).toHaveLength(4);
        expect(names(worldOf([shapeUse('bulb'), free()]), 'bulb+1')).toEqual(turns);
        expect(names(worldOf([shapeUse('mat', [200, 1, 100]), free()]), 'mat+1')).not.toContain('lift');
        expect(names(box, 'gone')).toEqual([]);
    });

    test('what is joined turns around its joint; a plug does not', () => {
        const on = {to: 'beam-5+1', spot: 'top.1', by: 'bottom.1', roll: 0};
        expect(names(worldOf(['beam-5', free()], ['beam-3', on]), 'beam-3+1')).toEqual(['turn:joint']);
    });

    test('they stay on the canvas, beside what covers it, and not on each other', () => {
        const wall = worldOf([shapeUse('wall', [2000, 400, 10]), free()]);
        const handles = handlesOf(wall, 'wall+1', moduleOf, FRONT, {left: 220});
        expect(handles.length).toBeGreaterThan(3);
        handles.forEach(({x, y}) => {
            expect(x).toBeGreaterThanOrEqual(220);
            expect(x).toBeLessThanOrEqual(800);
            expect(y).toBeGreaterThanOrEqual(0);
            expect(y).toBeLessThanOrEqual(600);
        });
        const small = handlesOf(box, 'block+1', moduleOf, viewFrom([800, 2000, 3000]));
        small.forEach((a, i) => small.slice(i + 1).forEach(b => {
            expect(Math.hypot(a.x - b.x, a.y - b.y)).toBeGreaterThanOrEqual(15);
        }));
    });
});

describe('a drag of a handle', () => {
    test('turning: steps of 45 and 15 degrees over the rings, 1 degree beyond them', () => {
        const turn = (degrees, pixels, options) => {
            // from the handle straight below, or from there on over the ring
            const hold = holdHandle('turn:y', {assembly: box, id: 'block+1', moduleOf, view: ABOVE, settle}, onRing(0, 60));
            const {assembly, guide} = hold(onRing(degrees, pixels), Boolean(options));
            const {turn: now} = itemOf(assembly, 'block+1').place;
            expect(now.map(n => Math.round(n * 1e6))).toEqual(around([0, 1, 0], guide.by).map(n => Math.round(n * 1e6)));
            return guide.by;
        };
        expect(turn(50, 30)).toBe(45);
        expect(turn(50, 65)).toBe(45);
        expect(turn(55, 65)).toBe(60);
        expect(turn(50, 200)).toBe(50);
        expect(turn(50, 200, true)).toBe(45);
    });

    test('turning goes on over half a turn, and the thing stays around its middle, standing', () => {
        const hold = holdHandle('turn:y', {assembly: box, id: 'block+1', moduleOf, view: ABOVE, settle}, onRing(0, 150));
        let last;
        for (let degrees = 0; degrees <= 200; degrees += 20) last = hold(onRing(degrees, 150), false);
        expect(last.guide.by).toBe(200);
        const post = worldOf([shapeUse('pole', [10, 100, 10]), free(0, 0, 0)]);
        const front = viewFrom([0, 50, 400], [0, 50, 0]);
        // a quarter turn to the left as seen from the front
        const lying = drag(post, 'pole+1', 'turn:z', () => ({x: 400, y: 100}), {view: front});
        expect(Math.abs(lying.guide.by)).toBe(90);
        const {least, most} = roomOfGroup(lying.assembly, 'pole+1', moduleOf);
        expect(least.map(Math.round)).toEqual([-50, 0, -5]);
        expect(most.map(Math.round)).toEqual([50, 10, 5]);
    });

    test('a ring seen from its edge: the near side goes with the pointer', () => {
        const flat = viewFrom([0, 15, 400], [0, 15, 0]);
        const {guide} = drag(box, 'block+1', 'turn:y', ({x, y}) => ({x: x + 60, y}), {view: flat});
        expect(guide.by).toBe(30);
        expect(guide.radius).toBe(0);
        // the front goes to the right: counter-clockwise from above
        expect(turned(around([0, 1, 0], guide.by), [0, 0, 1])[0]).toBeGreaterThan(0);
    });

    test('a joint is turned to whole steps of its own, within its limits', () => {
        const hinge = Object.entries(MODULES.hinge.spots).find(([, {kind}]) => kind === 'swivel');
        const [least, most] = hinge[1].turn;
        const joined = worldOf(['hinge', free()],
            ['beam-3', {to: 'hinge+1', spot: hinge[0], by: 'bottom.1', roll: 10}]);
        const start = handlesOf(joined, 'beam-3+1', moduleOf, FRONT).find(({name}) => name === 'turn:joint');
        const hold = holdHandle('turn:joint', {assembly: joined, id: 'beam-3+1', moduleOf, view: FRONT, settle}, start);
        for (let i = 0; i < 40; i++) {
            const result = hold({x: start.x + (i * 9), y: start.y - (i * 7)}, true);
            if (!result) continue;
            const {roll} = itemOf(result.assembly, 'beam-3+1').place;
            expect(roll).toBeGreaterThanOrEqual(least);
            expect(roll).toBeLessThanOrEqual(most);
            expect(roll % 45 === 0 || roll === least || roll === most).toBe(true);
        }
    });

    test('lifting: millimetres above the table, tens with Shift, and down again', () => {
        const start = handlesOf(box, 'block+1', moduleOf, FRONT).find(({name}) => name === 'lift');
        const hold = holdHandle('lift', {assembly: box, id: 'block+1', moduleOf, view: FRONT, settle}, start);
        const height = assembly => roomOfGroup(assembly, 'block+1', moduleOf).least[1];
        const up = hold({x: start.x, y: start.y - 60}, false);
        expect(up.guide.shown).toBeGreaterThan(10);
        expect(up.guide.shown).toBeCloseTo(Math.round(up.guide.shown), 6);
        expect(height(up.assembly)).toBeCloseTo(up.guide.shown, 6);
        expect(itemOf(up.assembly, 'block+1').raised).toBe(true);
        expect(Math.round(hold({x: start.x, y: start.y - 60}, true).guide.shown) % 10).toBe(0);
        const down = hold({x: start.x, y: start.y + 90}, false);
        expect(height(down.assembly)).toBeCloseTo(0, 6);
        expect(itemOf(down.assembly, 'block+1')).not.toHaveProperty('raised');
        // seen from straight above too
        const above = drag(box, 'block+1', 'lift', ({x, y}) => ({x, y: y - 50}), {view: ABOVE});
        expect(height(above.assembly)).toBeGreaterThan(5);
    });

    test('a corner takes two sides along, an edge one, the top the height; the other side stays', () => {
        const room = result => {
            const {least, most} = roomOfGroup(result.assembly, 'block+1', moduleOf);
            return [least, most].map(at => at.map(n => Math.round(n)));
        };
        const corner = drag(box, 'block+1', 'size:1,0,1', [35, 0, 25]);
        expect(room(corner)).toEqual([[-15, 0, -15], [35, 30, 25]]);
        expect(corner.guide.shown).toEqual([50, 30, 40]);
        expect(room(drag(box, 'block+1', 'size:-1,0,0', [-35, 0, 0]))).toEqual([[-35, 0, -15], [15, 30, 15]]);
        expect(room(drag(box, 'block+1', 'size:0,1,0', [0, 75, 0]))).toEqual([[-15, 0, -15], [15, 75, 15]]);
        // with Shift the sides keep their proportion
        expect(itemOf(drag(box, 'block+1', 'size:1,0,1', [45, 0, 45], {isShift: true}).assembly, 'block+1').use)
            .toBe('block.60x30x60');
        // not smaller than its kind can be
        expect(itemOf(drag(box, 'block+1', 'size:1,0,0', [-90, 0, 0]).assembly, 'block+1').use).toBe('block.5x30x30');
    });

    test('a turned thing grows along its own sides', () => {
        const quarter = {at: [0, 0, 0], turn: around([0, 1, 0], 90)};
        const bar = worldOf([shapeUse('bar', [100, 20, 20]), quarter]);
        // its width now lies along z
        const {assembly} = drag(bar, 'bar+1', 'size:1,0,0', [0, 0, -90]);
        expect(itemOf(assembly, 'bar+1').use).toBe('bar.140x20x20');
        const {least, most} = roomOfGroup(assembly, 'bar+1', moduleOf);
        expect([least[2], most[2]].map(Math.round)).toEqual([-90, 50]);
    });

    test('round things keep round, and a cup grows as a whole', () => {
        const can = worldOf([shapeUse('cylinder', [40, 60, 40]), free()]);
        expect(itemOf(drag(can, 'cylinder+1', 'size:1,0,1', [40, 0, 40]).assembly, 'cylinder+1').use)
            .toBe('cylinder.60x60x60'.replace(/x60$/, 'x60'));
        const cup = worldOf(['cup.100', free()]);
        const {size: before} = moduleOf('cup.100');
        const far = [before[0], 0, before[2]];
        const {assembly, guide} = drag(cup, 'cup+1', 'size:1,0,1', far);
        expect(itemOf(assembly, 'cup+1').use).toBe('cup.150');
        expect(guide.shown).toEqual([150]);
    });

    test('what is joined to it goes along', () => {
        const built = worldOf(['beam-5', free()], ['ball', {to: 'beam-5+1', spot: 'top.5', by: 'bottom', roll: 0}]);
        const up = raiseItem(built, 'beam-5+1', 50, moduleOf);
        const {assembly} = drag(up, 'beam-5+1', 'turn:y', () => ({x: 700, y: 300}), {isShift: true});
        const [before, after] = [up, assembly].map(of => posesOf(of, moduleOf).get('ball+1').at);
        expect(after[1]).toBeCloseTo(before[1], 6);
        expect(Math.hypot(after[0] - before[0], after[2] - before[2])).toBeGreaterThan(5);
    });
});
