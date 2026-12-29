/**
 * OpenBlock / MakerBlocks: a module of the simulator seen from one of its sides (docs/design-simulation.md): where its
 * points come to lie in a flat drawing. x goes to the right and y down, in millimetres.
 */
import {MODULES, around, facing, placeOf, turned, within} from '@makerblocks/simulator';

import {ratioOf} from './drives';

/** For each side: what is to the right, what is down, and what comes towards the person. */
const LOOKS = {
    above: [[1, 0, 0], [0, 0, 1], [0, 1, 0]],
    front: [[1, 0, 0], [0, -1, 0], [0, 0, 1]],
    left: [[0, 0, -1], [0, -1, 0], [1, 0, 0]],
    right: [[0, 0, 1], [0, -1, 0], [-1, 0, 0]]
};

/** The turns a servo's arm is measured at, in degrees. */
const SWEEP = [-90, -60, -30, 0, 30, 60, 90];

/**
 * @param {object} module - a module of @makerblocks/simulator
 * @returns {string} the side its flat drawing shows
 */
const sideOf = module => module.seen || 'above';

/**
 * @param {string} side - the side the person looks at
 * @param {Array<number>} point - in the module
 * @returns {Array<number>} right, down, and how near it is
 */
const seenFrom = (side, point) => LOOKS[side].map(axis => axis.reduce((sum, n, i) => sum + (n * point[i]), 0));

/** The size of a box around a body. */
const boxSize = ({box, cone, cylinder, pyramid, ramp, sphere, tube}) => {
    const straight = box || pyramid || ramp;
    if (straight) return straight;
    if (sphere) return [sphere, sphere, sphere];
    if (tube) return [tube[0], tube[2], tube[0]];
    const [width, height] = cylinder || [Math.max(cone[0], cone[1]), cone[2]];
    return [width, height, width];
};

/**
 * A module as it is when it sits turned in another one: everything in it is given in the directions of that one.
 * @param {object} module - a module of @makerblocks/simulator
 * @param {?Array<number>} turn - how it is turned, a quaternion; without it the module itself is returned
 * @returns {object} what of a module is seen in a flat drawing
 */
const turnedModule = (module, turn) => {
    if (!turn || turn[3] === 1) return module;
    const outer = {at: [0, 0, 0], turn};
    const poseOf = (at, own) => within(outer, {at, turn: own});
    const ownTurn = spot => spot.turned || facing(spot.axis || [0, 1, 0]);
    return Object.assign({}, module, {
        shape: module.shape.map(body => {
            const {at, turn: own} = body.turned ? {at: body.at, turn: body.turned} : placeOf(body);
            const pose = poseOf(at, own);
            return Object.assign({}, body, {at: pose.at, turned: pose.turn});
        }),
        spots: Object.fromEntries(Object.entries(module.spots).map(([key, spot]) => {
            const pose = poseOf(spot.at, ownTurn(spot));
            const step = spot.step && turned(turn, spot.step);
            return [key, Object.assign({}, spot, {at: pose.at, turned: pose.turn, step})];
        })),
        modules: Object.fromEntries(Object.entries(module.modules).map(([key, inner]) => (
            [key, Object.assign({}, inner, poseOf(inner.at, inner.turn))])))
    });
};

/**
 * How the face of a spot (a button's cap, a screen) is seen.
 * @param {string} side - the side the person looks at
 * @param {object} spot - the spot
 * @returns {{isSeen: boolean, transform: string, ways: Array}} whether it faces the person, the SVG transform that puts
 * what is drawn with x to the right and y down around 0 in its place, and where these two go in the drawing
 */
const faceOf = (side, spot) => {
    const turn = spot.turned || facing(spot.axis || [0, 1, 0]);
    const [x, y] = seenFrom(side, spot.at);
    const [right, down] = [[1, 0, 0], [0, -1, 0]]
        .map(way => seenFrom(side, turned(turn, way)).map(n => Math.round(n * 1e4) / 1e4));
    const isSeen = seenFrom(side, turned(turn, [0, 0, 1]))[2] > 0.5;
    return {isSeen, ways: [right, down], transform: `matrix(${right[0]} ${right[1]} ${down[0]} ${down[1]} ${x} ${y})`};
};

/**
 * A body of a module, which stands along one of the module's axes.
 * @param {object} body - the body
 * @param {string} side - the side the person looks at
 * @returns {{x: number, y: number, width: number, height: number, isRound: boolean, near: number}} the middle and the
 * size of its drawing, and how near its face is
 */
const drawingOf = (body, side) => {
    const [x, y, middle] = seenFrom(side, body.at);
    const turn = body.turned || placeOf(body).turn;
    const size = boxSize(body);
    // how far its own three directions reach to the right, down and to the person
    const reach = [[1, 0, 0], [0, 1, 0], [0, 0, 1]]
        .map((way, i) => seenFrom(side, turned(turn, way)).map(n => Math.abs(n) * size[i]));
    const [width, height, depth] = [0, 1, 2]
        .map(i => Math.round((reach[0][i] + reach[1][i] + reach[2][i]) * 1e6) / 1e6);
    const isLying = reach[1][2] < size[1] * 0.7;
    const isRound = Boolean(body.sphere) || (!(body.box || body.pyramid || body.ramp) && !isLying);
    return {x, y, width, height, isRound, near: middle + (depth / 2)};
};

const turnOf = ([ox, oy], [ax, ay], [bx, by]) => ((ax - ox) * (by - oy)) - ((ay - oy) * (bx - ox));

/** The corners around a set of points, in order (Andrew's monotone chain). */
const around2d = points => {
    const sorted = points.slice().sort((a, b) => a[0] - b[0] || a[1] - b[1]);
    const half = list => list.reduce((chain, point) => {
        while (chain.length > 1 && turnOf(chain[chain.length - 2], chain[chain.length - 1], point) <= 0) chain.pop();
        chain.push(point);
        return chain;
    }, []).slice(0, -1);
    return half(sorted).concat(half(sorted.reverse()));
};

const CORNERS = [-0.5, 0.5].flatMap(x => [-0.5, 0.5].flatMap(y => [-0.5, 0.5].map(z => [x, y, z])));
const RIMS = Array.from({length: 48}, (_, i) => {
    const angle = Math.floor(i / 2) * Math.PI / 12;
    return [Math.cos(angle) / 2, (i % 2) - 0.5, Math.sin(angle) / 2];
});

/**
 * What turns with a spindle, as it is drawn: the furthest first.
 * @param {object} spot - the spindle, with an `arm`
 * @param {number} turn - how far it is turned, counter-clockwise for someone it points at, in degrees
 * @param {string} side - the side the person looks at
 * @returns {Array<{color: string, points: Array<Array<number>>, near: number}>} the outline of each body
 */
const armOutlines = (spot, turn, side) => {
    const spindle = {at: spot.at, turn: spot.turned || facing(spot.axis || [0, 1, 0])};
    const pose = within(spindle, {at: [0, 0, 0], turn: around([0, 0, 1], turn)});
    return spot.arm.map(body => {
        const middle = within(pose, placeOf(body));
        const [x, y, near] = seenFrom(side, middle.at);
        if (body.sphere) {
            const rim = RIMS.filter((_, i) => i % 2).map(([c, , s]) => [x + (c * body.sphere), y + (s * body.sphere)]);
            return {color: body.color, points: rim, near};
        }
        const size = boxSize(body);
        const points = (body.box ? CORNERS : RIMS).map(corner => {
            const [right, down] = seenFrom(side, turned(middle.turn, corner.map((n, i) => n * size[i])));
            return [x + right, y + down];
        });
        return {color: body.color, points: around2d(points), near};
    }).sort((a, b) => a.near - b.near);
};

/** The modules in a module that its flat drawing has: what turns with one of them has a drawing of its own. */
const drawnInside = module => Object.values(module.modules).filter(({on}) => !on);

/**
 * How near a module comes to the person.
 * @param {object} module - the module
 * @param {string} side - the side the person looks at
 * @returns {number} in its own millimetres
 */
const nearest = (module, side) => Math.max(
    ...module.shape.map(body => drawingOf(body, side).near),
    ...Object.values(module.spots).map(spot => seenFrom(side, spot.at)[2]),
    ...drawnInside(module)
        .map(({at, turn, use}) => seenFrom(side, at)[2] + nearest(turnedModule(MODULES[use], turn), side))
);

/** Every point a module's drawing has to have room for. */
const pointsOf = (module, side) => module.shape.flatMap(body => {
    const {x, y, width, height} = drawingOf(body, side);
    return [[x - (width / 2), y - (height / 2)], [x + (width / 2), y + (height / 2)]];
}).concat(
    Object.values(module.spots).filter(({arm}) => arm)
        .flatMap(spot => SWEEP.flatMap(turn => armOutlines(spot, turn * ratioOf(spot), side)
            .flatMap(({points}) => points))),
    drawnInside(module).flatMap(({at, turn, use}) => {
        const [x, y] = seenFrom(side, at);
        return pointsOf(turnedModule(MODULES[use], turn), side).map(([right, down]) => [x + right, y + down]);
    })
);

/**
 * The room a module's drawing takes from one of its sides.
 * @param {object} module - the module
 * @param {string} side - the side the person looks at
 * @returns {{left: number, right: number, top: number, bottom: number}} in millimetres
 */
const roomOf = (module, side) => {
    const points = pointsOf(module, side);
    const [xs, ys] = [0, 1].map(i => points.map(point => point[i]));
    return {left: Math.min(...xs), right: Math.max(...xs), top: Math.min(...ys), bottom: Math.max(...ys)};
};

export {armOutlines, drawingOf, faceOf, nearest, roomOf, seenFrom, sideOf, turnedModule};
