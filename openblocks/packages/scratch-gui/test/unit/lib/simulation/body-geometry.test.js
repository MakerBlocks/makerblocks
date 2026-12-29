import {faceGeometry, geometryOf} from '../../../../src/lib/simulation/body-geometry';

const sizeOf = geometry => {
    geometry.computeBoundingBox();
    const {max, min} = geometry.boundingBox;
    return ['x', 'y', 'z'].map(axis => [min[axis], max[axis]].map(n => (Math.round(n * 1000) / 1000) + 0));
};

/** The area of the triangles that face up. */
const topOf = geometry => {
    const flat = geometry.index ? geometry.toNonIndexed() : geometry;
    const at = flat.getAttribute('position').array;
    let area = 0;
    for (let i = 0; i < at.length; i += 9) {
        const [a, b] = [3, 6].map(j => [at[i + j] - at[i], at[i + j + 2] - at[i + 2]]);
        area += Math.max(0, ((a[1] * b[0]) - (a[0] * b[1])) / 2);
    }
    return area;
};

describe('the shapes of a look', () => {
    test('round edges stay within the size', () => {
        const all = [[-3, 3], [-1, 1], [-3, 3]];
        expect(sizeOf(geometryOf({box: [6, 2, 6], round: 0.5}))).toEqual(all);
        expect(sizeOf(geometryOf({cylinder: [6, 2], round: 0.5}))).toEqual(all);
        expect(sizeOf(geometryOf({plate: [6, 2, 6], corner: 1, round: 0.3}))).toEqual(all);
    });

    test('a plate lies in its middle, as wide and deep as it says, and its holes are open', () => {
        const plate = {plate: [40, 2, 20]};
        expect(sizeOf(geometryOf(plate))).toEqual([[-20, 20], [-1, 1], [-10, 10]]);
        expect(topOf(geometryOf(plate))).toBeCloseTo(800);
        expect(topOf(geometryOf({...plate, holes: [[-15, 5, 10, 6]]}))).toBeCloseTo(740);
        expect(topOf(geometryOf({...plate, holes: [[0, 0, 4]]}))).toBeCloseTo(800 - (4 * Math.PI), 0);
    });

    test('an outline is seen from above: z is to the bottom', () => {
        const corner = geometryOf({outline: [0, 0, 10, 0, 0, 6], height: 1});
        expect(sizeOf(corner)).toEqual([[0, 10], [-0.5, 0.5], [0, 6]]);
        expect(topOf(corner)).toBeCloseTo(30);
    });

    test('a round screen has its picture from edge to edge', () => {
        const {attributes: {position, uv}} = faceGeometry([20, 20], 10);
        for (let i = 0; i < uv.count; i++) {
            expect(Math.hypot(position.getX(i), position.getY(i))).toBeLessThan(10.001);
            expect([uv.getX(i), uv.getY(i)].map(n => (n - 0.5) * 20)).toEqual([
                expect.closeTo(position.getX(i), 4), expect.closeTo(position.getY(i), 4)]);
        }
    });
});
