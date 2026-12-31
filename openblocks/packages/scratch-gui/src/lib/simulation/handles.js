/**
 * OpenBlock / MakerBlocks: the handles around the selected thing of the 3D world (docs/design-simulation.md): where
 * they are on the canvas, and what a drag of one does. Pure geometry; world-handles.jsx of the tab draws them.
 *
 * A `view` is the camera: `project(at)` gives the canvas point {x, y} of a place in the world, `ray(x, y)` the line
 * {from, way} into the world under a canvas point, `eye` its place, `size` the canvas {width, height}.
 */
import {
    add, after, allowedRoll, around, changeItem, cross, dot, facing, isTile, jointOf, measuresOf, moveItem,
    posesOf, raiseItem, readShapeUse, readThingUse, roomOfGroup, scale, shapeUse, thingUse, turned, undo, unit, within
} from '@makerblocks/simulator';

const UP = [0, 1, 0];
const AXES = {x: [1, 0, 0], y: UP, z: [0, 0, 1]};
/** Pixels between a thing and the handles that are beside it, and those that stay free at the edge of the canvas. */
const BESIDE = 30;
const MARGIN = 20;
/** Pixels: nearer to each other than this, only one of two handles is there. */
const CROWDED = 15;
/** Pixels from the middle to the outer ring at least, and how much further than the thing it is. */
const RING = 72;
const AROUND = 1.25;
/** Where the inner ring ends, as a share of the way to the outer one. */
const INNER = 0.62;
/** Degrees of one step: over the inner ring, over the outer one, and beyond them. */
const STEPS = [45, 15, 1];
/** Seen flatter than this, a ring is a line: then the way of the pointer counts, in degrees for each pixel. */
const FLAT = 0.15;
const BY_PIXEL = 0.5;
/** Millimetres of one step of the height, and of one with Shift. */
const LIFT = [1, 10];

const minus = (a, b) => add(a, scale(b, -1));
const far = (a, b) => Math.hypot(...minus(a, b));
const round = (n, step) => Math.round(n / step) * step;

/** The point of a line that is nearest to a ray, in lengths of `way` from `at`; null when they are nearly parallel. */
const alongLine = (at, way, ray) => {
    const slant = dot(way, ray.way);
    const least = 1 - (slant * slant);
    if (least < 0.02) return null;
    const between = minus(ray.from, at);
    return (dot(between, way) - (dot(between, ray.way) * slant)) / least;
};

/** Where a ray meets a plane; null when it does not, or only far away. */
const onPlane = (at, normal, ray) => {
    const slant = dot(ray.way, normal);
    if (Math.abs(slant) < 0.02) return null;
    const away = dot(minus(at, ray.from), normal) / slant;
    return away > 0 ? add(ray.from, scale(ray.way, away)) : null;
};

/** Millimetres that a pixel is at a place. */
const pixelAt = (at, view) => {
    const side = cross(minus(view.eye, at), UP);
    const way = Math.hypot(...side) > 1e-6 ? unit(side) : AXES.x;
    const [a, b] = [at, add(at, way)].map(view.project);
    return 1 / Math.max(1e-6, Math.hypot(a.x - b.x, a.y - b.y));
};

const middleOf = (pose, [, height]) => within(pose, {at: [0, height / 2, 0], turn: pose.turn}).at;

/** The corners of a thing's box in the world. */
const cornersOf = (pose, [width, height, depth]) => [-0.5, 0.5].flatMap(x => [0, 1].flatMap(y => [-0.5, 0.5].map(z => (
    add(pose.at, turned(pose.turn, [x * width, y * height, z * depth]))
))));

/** Whether a thing can be made larger, and which measures of it: `null` where it grows as a whole. */
const growthOf = use => {
    const shape = readShapeUse(use);
    if (shape) {
        const measures = measuresOf(shape.kind);
        // a tile is as large as its neighbours: the panel changes them all
        if (!measures.length || isTile(shape.kind)) return null;
        return {measures: shape.kind === 'sphere' ? null : measures};
    }
    return readThingUse(use) ? {measures: null} : null;
};

/** The sides that a resize handle pulls: -1, 0 or 1 of width, height and depth. */
const pullsOf = growth => {
    const corners = [-1, 1].flatMap(x => [-1, 1].map(z => [x, 0, z]));
    if (!growth) return [];
    if (!growth.measures) return corners;
    return [
        ...(growth.measures.includes(1) ? [[0, 1, 0]] : []), ...corners, [-1, 0, 0], [1, 0, 0], [0, 0, -1], [0, 0, 1]
    ];
};

const spotOf = ([x, y, z], [width, height, depth]) => [x * width / 2, y * height, z * depth / 2];

/** What the handles need to know about the selected thing; null when it is not there. */
const thingOf = (assembly, id, moduleOf) => {
    const item = assembly.items.find(other => other.id === id);
    const module = item && moduleOf(item.use);
    if (!module) return null;
    const poses = posesOf(assembly, moduleOf);
    const {place} = item;
    const host = 'to' in place ? assembly.items.find(other => other.id === place.to) : null;
    const joint = host && jointOf(moduleOf(host.use), place.spot);
    return {
        item,
        module,
        pose: poses.get(id),
        isJoined: 'to' in place,
        // a plug sits one way only
        joint: joint && joint.spot.kind !== 'connector' ? joint : null,
        turnsOn: joint ? within(poses.get(host.id), {at: joint.at, turn: facing(joint.axis)}) : null
    };
};

/**
 * Where the handles of a thing are.
 * @param {object} assembly - `Assembly` of @makerblocks/simulator
 * @param {string} id - the selected item
 * @param {function(string): ?object} moduleOf - the module of an id
 * @param {object} view - the camera
 * @param {{left: number}} [covered] - pixels at the left of the canvas that something else covers
 * @returns {Array<{name: string, kind: string, side: ?string, x: number, y: number}>} canvas points; kinds are 'lift',
 *   'turn' and 'size', and `side` says on which side of the thing the first two are
 */
const handlesOf = (assembly, id, moduleOf, view, {left: covered = 0} = {}) => {
    const thing = thingOf(assembly, id, moduleOf);
    if (!thing) return [];
    const {item, module, pose, isJoined, joint, turnsOn} = thing;
    const middle = middleOf(pose, module.size);
    const seen = cornersOf(pose, module.size).map(view.project);
    const [xs, ys] = ['x', 'y'].map(way => seen.map(point => point[way]));
    const [left, right, top, bottom] = [Math.min(...xs), Math.max(...xs), Math.min(...ys), Math.max(...ys)];
    const {width, height} = view.size;
    // a thing that is not on the canvas has none
    if (right < covered || left > width || bottom < 0 || top > height) return [];
    const inside = (x, y) => ({
        x: Math.min(width - MARGIN, Math.max(covered + MARGIN, x)),
        y: Math.min(height - MARGIN, Math.max(MARGIN, y))
    });
    const [across, down] = [(left + right) / 2, (top + bottom) / 2];
    const places = {
        top: inside(across, top - BESIDE),
        bottom: inside(across, bottom + BESIDE),
        left: inside(left - BESIDE, down),
        right: inside(right + BESIDE, down)
    };
    Object.entries(places).forEach(([side, place]) => Object.assign(place, {side}));
    const handle = (name, place) => Object.assign({name, kind: name.split(':')[0]}, place);
    if (isJoined) {
        if (!joint) return [];
        const axis = turned(turnsOn.turn, AXES.z);
        return [handle('turn:joint', Math.abs(axis[1]) > 0.7 ? places.bottom : places.right)];
    }
    // a mat, a tile or a goal only lies flat; so nothing of it is lifted or tipped
    const handles = [handle('turn:y', places.bottom)];
    if (!module.isZone) {
        // the end of each level axis that is turned to the camera: the one further to the right gets the right side
        const look = minus(view.eye, middle);
        const ends = ['x', 'z'].map(name => {
            const way = scale(AXES[name], dot(look, AXES[name]) < 0 ? -1 : 1);
            return {name, x: view.project(add(middle, way)).x};
        }).sort((a, b) => a.x - b.x);
        handles.push(handle('lift', places.top), handle(`turn:${ends[0].name}`, places.left),
            handle(`turn:${ends[1].name}`, places.right));
    }
    const isFree = place => handles.every(other => Math.hypot(other.x - place.x, other.y - place.y) >= CROWDED);
    pullsOf(growthOf(item.use)).forEach(pull => {
        const {x, y} = view.project(add(pose.at, turned(pose.turn, spotOf(pull, module.size))));
        const place = {x, y};
        const isInside = place.x > covered && place.x < width && place.y > 0 && place.y < height;
        if (isInside && isFree(place)) handles.push(handle(`size:${pull.join()}`, place));
    });
    return handles;
};

/** How a thing is after a turn around its middle. */
const turnedAround = (middle, pose, [, height], axis, degrees) => {
    const turn = after(around(axis, degrees), pose.turn);
    return {at: minus(middle, turned(turn, [0, height / 2, 0])), turn};
};

/** A drag of a turn handle. */
const holdTurn = ({assembly, id, moduleOf, view, settle}, thing, name, start) => {
    const {item, joint, module, pose, turnsOn} = thing;
    const isJoint = name === 'joint';
    const middle = isJoint ? turnsOn.at : middleOf(pose, module.size);
    const axis = isJoint ? turned(turnsOn.turn, AXES.z) : AXES[name];
    const away = minus(view.eye, middle);
    const isFlat = Math.abs(dot(unit(away), axis)) < FLAT;
    // the two level directions of the ring: the angle grows from the first to the second
    const first = unit(cross(axis, Math.abs(axis[1]) > 0.9 ? AXES.x : UP));
    const second = cross(axis, first);
    const reach = Math.max(...cornersOf(pose, module.size).map(corner => far(corner, middle)));
    const radius = Math.max(RING * pixelAt(middle, view), Math.min(reach * AROUND, 260 * pixelAt(middle, view)));
    const handAt = ({x, y}) => {
        const at = onPlane(middle, axis, view.ray(x, y));
        if (!at) return null;
        const hand = minus(at, middle);
        return {angle: Math.atan2(dot(hand, second), dot(hand, first)) * 180 / Math.PI, away: Math.hypot(...hand)};
    };
    const from = (isFlat ? null : handAt(start)) || {angle: 0};
    // where the near side of the ring goes on the canvas
    const near = [middle, add(middle, unit(cross(axis, away)))].map(view.project);
    const along = unit([near[1].x - near[0].x, near[1].y - near[0].y, 0]);
    let before = from.angle;
    let whole = 0;
    return (point, isShift) => {
        let step = STEPS[2];
        if (isFlat) {
            whole = (((point.x - start.x) * along[0]) + ((point.y - start.y) * along[1])) * BY_PIXEL;
        } else {
            const hand = handAt(point);
            if (!hand) return null;
            // over half a turn it goes on, and not back
            const more = hand.angle - before;
            whole += more - (Math.round(more / 360) * 360);
            before = hand.angle;
            if (hand.away < radius) step = STEPS[hand.away < radius * INNER ? 0 : 1];
        }
        if (isShift) step = STEPS[0];
        const guide = {
            kind: 'turn', middle, axis, first, second, radius: isFlat ? 0 : radius, from: from.angle, inner: INNER, step
        };
        if (isJoint) {
            const {place} = item;
            // a joint has a zero, and its steps count from there
            const roll = allowedRoll(joint, round(place.roll + whole, step));
            const next = moveItem(assembly, id, Object.assign({}, place, {roll}));
            const by = roll - place.roll;
            return {assembly: next, guide: Object.assign(guide, {by: by - (Math.round(by / 360) * 360), shown: roll})};
        }
        const by = round(whole, step);
        const next = settle(moveItem(assembly, id, turnedAround(middle, pose, module.size, axis, by)), id);
        return {assembly: next, guide: Object.assign(guide, {by, shown: by})};
    };
};

/** A drag of the handle above a thing. */
const holdLift = ({assembly, id, moduleOf, view, settle}, thing, start) => {
    const {pose, module} = thing;
    const middle = middleOf(pose, module.size);
    const height = roomOfGroup(assembly, id, moduleOf).least[1];
    // put down, it stands or lies on what is under it
    const down = settle(raiseItem(assembly, id, 0, moduleOf), id);
    const rest = roomOfGroup(down, id, moduleOf).least[1];
    const from = alongLine(middle, UP, view.ray(start.x, start.y));
    const pixel = pixelAt(middle, view);
    return (point, isShift) => {
        const to = from === null ? null : alongLine(middle, UP, view.ray(point.x, point.y));
        // seen from above, up on the canvas is up
        const way = to === null ? (start.y - point.y) * pixel : to - from;
        const now = round(height + way, LIFT[isShift ? 1 : 0]);
        const isDown = now <= rest + 0.5;
        const next = isDown ? down : raiseItem(assembly, id, now, moduleOf);
        const {least, most} = roomOfGroup(next, id, moduleOf);
        const [x, z] = [0, 2].map(i => (least[i] + most[i]) / 2);
        return {assembly: next, guide: {kind: 'lift', from: [x, 0, z], to: [x, least[1], z], shown: least[1]}};
    };
};

/** The `use` of a thing whose box was pulled to another size. */
const grown = (item, size, wanted, pull) => {
    const shape = readShapeUse(item.use);
    const {measures} = growthOf(item.use);
    if (measures) {
        const next = wanted.slice();
        // a round one has one width: what was pulled says it
        if (!measures.includes(2)) {
            const pulled = [0, 2].filter(i => pull[i]);
            if (pulled.length) next[0] = pulled.reduce((sum, i) => sum + wanted[i], 0) / pulled.length;
        }
        return shapeUse(shape.kind, next);
    }
    // all of it by the same share
    const longest = Math.max(...size);
    const share = (dot(wanted, size) / dot(size, size));
    if (shape) return shapeUse(shape.kind, [longest * share, longest * share, longest * share]);
    const {kind, longest: before} = readThingUse(item.use);
    return thingUse(kind, Math.max(1, before * share));
};

/** A drag of a corner, an edge or the top. */
const holdSize = ({assembly, id, moduleOf, view, settle}, thing, pull, start) => {
    const {item, module: {size}, pose} = thing;
    const back = undo(pose.turn);
    const corner = add(pose.at, turned(pose.turn, spotOf(pull, size)));
    const ways = pull.flatMap((side, i) => (side ? [turned(pose.turn, [0, 1, 2].map(n => (n === i ? side : 0)))] : []));
    const isWhole = !growthOf(item.use).measures;
    const level = turned(pose.turn, UP);
    const handAt = ({x, y}) => {
        const ray = view.ray(x, y);
        if (ways.length > 1) return onPlane(corner, level, ray);
        const along = alongLine(corner, ways[0], ray);
        return along === null ? null : add(corner, scale(ways[0], along));
    };
    const from = handAt(start);
    return (point, isShift) => {
        const to = from && handAt(point);
        if (!to) return null;
        let moved = turned(back, minus(to, from));
        if (isWhole || (isShift && ways.length > 1)) {
            // along the line through the opposite corner
            const line = [pull[0] * size[0], 0, pull[2] * size[2]];
            const share = dot(moved, line) / dot(line, line);
            moved = scale([pull[0] * size[0], size[1], pull[2] * size[2]], share);
            if (isWhole) moved[1] = size[1] * share;
        }
        const wanted = size.map((n, i) => Math.max(1, n + (moved[i] * (pull[i] || (isWhole ? 1 : 0)))));
        const use = grown(item, size, wanted, pull);
        const now = moduleOf(use).size;
        // the side opposite to the hand stays where it is
        const shift = [pull[0] * (now[0] - size[0]) / 2, 0, pull[2] * (now[2] - size[2]) / 2];
        const at = add(pose.at, turned(pose.turn, shift));
        const next = settle(moveItem(changeItem(assembly, id, {use}), id, {at, turn: pose.turn}), id);
        const placed = next.items.find(other => other.id === id).place;
        return {
            assembly: next,
            guide: {
                kind: 'size',
                at: add(placed.at, turned(placed.turn, [0, now[1], 0])),
                shown: isWhole ? [Math.max(...now)] : measuresOf(readShapeUse(use).kind).map(i => now[i])
            }
        };
    };
};

/**
 * Take hold of a handle.
 * @param {string} name - of the handle, as in `handlesOf`
 * @param {object} context - `assembly`, `id`, `moduleOf` and `view` as in `handlesOf`, and `settle(assembly, id)`,
 *   which puts what nobody lifted on what is under it
 * @param {{x: number, y: number}} start - where on the canvas
 * @returns {function({x: number, y: number}, boolean): ?{assembly: object, guide: object}} what comes of the pointer
 *   being at a point, with Shift or not: the assembly, and what to show about it; null where that says nothing
 */
const holdHandle = (name, context, start) => {
    const thing = thingOf(context.assembly, context.id, context.moduleOf);
    const [kind, way] = name.split(':');
    if (kind === 'turn') return holdTurn(context, thing, way, start);
    if (kind === 'lift') return holdLift(context, thing, start);
    return holdSize(context, thing, way.split(',').map(Number), start);
};

export {handlesOf, holdHandle};
