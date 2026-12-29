/**
 * OpenBlock / MakerBlocks: the bodies of the simulator's modules as shapes of three.js (docs/design-simulation.md).
 */
import {
    BoxGeometry, BufferGeometry, CylinderGeometry, ExtrudeGeometry, Float32BufferAttribute, LatheGeometry, Path,
    PlaneGeometry, Shape, ShapeGeometry, SphereGeometry, Vector2
} from 'three';
import {RoundedBoxGeometry} from 'three/examples/jsm/geometries/RoundedBoxGeometry.js';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import {cornersOf, hullOf} from '@makerblocks/simulator';

/** Sides of what is round, by its width: a board has a hundred tiny things on it. */
const sidesOf = width => {
    if (width > 25) return 96;
    if (width > 3) return 40;
    return width > 1.2 ? 20 : 12;
};
/** Steps around a rounded edge. */
const BEND = 3;

/** A body with flat sides, every side with its own edges. */
const flatSided = body => {
    const {points, faces} = hullOf(cornersOf(body));
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(faces.flat().flatMap(i => points[i]), 3));
    geometry.computeVertexNormals();
    return geometry;
};

/** Lines turned around the y axis, each by itself, so that the edges between them are sharp. */
const turnedLines = (lines, width) => {
    const sides = lines.map(line => new LatheGeometry(line.map(at => new Vector2(...at)), sidesOf(width)));
    const geometry = mergeGeometries(sides);
    sides.forEach(side => side.dispose());
    return geometry;
};

const pipe = ([outer, inner, height]) => {
    const [r, hole, h] = [outer / 2, inner / 2, height / 2];
    const corners = [[hole, -h], [r, -h], [r, h], [hole, h], [hole, -h]];
    return turnedLines(corners.slice(1).map((to, i) => [corners[i], to]), outer);
};

const roundedCylinder = ([width, height], round) => {
    const [r, h] = [width / 2, height / 2];
    const edge = Math.min(round, r, h);
    const bend = Array.from({length: BEND + 1}, (_, i) => i * Math.PI / 2 / BEND)
        .map(a => [r - edge + (edge * Math.cos(a)), h - edge + (edge * Math.sin(a))]);
    return turnedLines([
        [[0, -h], [r - edge, -h]],
        bend.map(([x, y]) => [x, -y]).reverse(),
        [[r, edge - h], [r, h - edge]],
        bend,
        [[r - edge, h], [0, h]]
    ], width);
};

/** A rectangle with round corners as the outline of a shape or of a hole in it. */
const rectangle = (path, x, y, width, height, corner = 0) => {
    const [w, h] = [width / 2, height / 2];
    const r = Math.min(corner, w, h);
    path.moveTo(x - w + r, y - h);
    [[1, -1, -90], [1, 1, 0], [-1, 1, 90], [-1, -1, 180]].forEach(([right, up, from]) => {
        const [cx, cy] = [x + (right * (w - r)), y + (up * (h - r))];
        const start = from * Math.PI / 180;
        path.lineTo(cx + (r * Math.cos(start)), cy + (r * Math.sin(start)));
        if (r) path.absarc(cx, cy, r, start, start + (Math.PI / 2), false);
    });
    path.closePath();
    return path;
};

/**
 * A screen that a picture is drawn on, or the touch panel over it: it faces z.
 * @param {Array<number>} size - its width and height in millimetres
 * @param {number} [corner] - how round its corners are; half its width makes it a disc
 * @returns {BufferGeometry} its shape, with the picture from edge to edge
 */
const faceGeometry = ([width, height], corner = 0) => {
    if (!corner) return new PlaneGeometry(width, height);
    const geometry = new ShapeGeometry(rectangle(new Shape(), 0, 0, width, height, corner), 24);
    const {position, uv} = geometry.attributes;
    for (let i = 0; i < uv.count; i++) uv.setXY(i, (position.getX(i) / width) + 0.5, (position.getY(i) / height) + 0.5);
    return geometry;
};

const inPairs = list => Array.from({length: list.length / 2}, (_, i) => list.slice(i * 2, (i * 2) + 2));

/** A flat piece with holes, lying in its middle. */
const plate = ({plate: size, outline, height, corner, round = 0, holes = []}) => {
    const thick = size ? size[1] : height;
    // seen from above z goes down, in a shape y goes up
    const shape = size ? rectangle(new Shape(), 0, 0, size[0], size[2], corner) :
        new Shape(inPairs(outline).map(([x, z]) => new Vector2(x, -z)));
    shape.holes = holes.map(([x, z, width, depth, bend]) => (depth ?
        rectangle(new Path(), x, -z, width, depth, bend) :
        new Path().absarc(x, -z, width / 2, 0, 2 * Math.PI, false)));
    const edge = Math.min(round, thick / 2);
    const geometry = new ExtrudeGeometry(shape, {
        depth: thick - (2 * edge),
        curveSegments: 8,
        bevelEnabled: edge > 0,
        bevelThickness: edge,
        bevelSize: edge,
        bevelOffset: -edge,
        bevelSegments: BEND
    });
    geometry.translate(0, 0, edge - (thick / 2));
    geometry.rotateX(-Math.PI / 2);
    return geometry;
};

/**
 * @param {object} body - a `Body` or a solid `LookPart` of @makerblocks/simulator
 * @returns {BufferGeometry} its shape around its middle, in millimetres
 */
const geometryOf = body => {
    if (body.plate || body.outline) return plate(body);
    if (body.box) {
        if (!body.round) return new BoxGeometry(...body.box);
        return new RoundedBoxGeometry(...body.box, body.round < 0.25 ? 1 : 2, body.round);
    }
    if (body.sphere) return new SphereGeometry(body.sphere / 2, 32, 20);
    if (body.cone) {
        const [below, above, height] = body.cone;
        return new CylinderGeometry(above / 2, below / 2, height, sidesOf(Math.max(below, above)));
    }
    if (body.cylinder) {
        const [width, height] = body.cylinder;
        if (body.round) return roundedCylinder(body.cylinder, body.round);
        if (!body.sides) return new CylinderGeometry(width / 2, width / 2, height, sidesOf(width));
        const smooth = new CylinderGeometry(width / 2, width / 2, height, body.sides);
        const geometry = smooth.toNonIndexed();
        smooth.dispose();
        geometry.computeVertexNormals();
        return geometry;
    }
    if (body.tube) return pipe(body.tube);
    return flatSided(body);
};

export {faceGeometry, geometryOf};
