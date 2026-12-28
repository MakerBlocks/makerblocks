import {MODULES} from '@makerblocks/simulator';
import {armOutlines, drawingOf, roomOf, seenFrom} from '../../../../src/lib/simulation/sides';

const bounds = points => [0, 1].flatMap(i => {
    const all = points.map(point => point[i]);
    return [Math.min(...all), Math.max(...all)].map(n => (Math.round(n * 10) / 10) + 0);
});

describe('a module seen from a side', () => {
    test('what is to the right, down and near', () => {
        // x to the module's left, y up, z to its front
        expect(seenFrom('above', [1, 2, 3])).toEqual([1, 3, 2]);
        expect(seenFrom('front', [1, 2, 3])).toEqual([1, -2, 3]);
        expect(seenFrom('left', [1, 2, 3])).toEqual([-3, -2, 1]);
        expect(seenFrom('right', [1, 2, 3])).toEqual([3, -2, -1]);
    });

    test('a round body is a circle only from its end', () => {
        const body = {cylinder: [4, 10], at: [1, 5, 2]};
        expect(drawingOf(body, 'above')).toEqual({x: 1, y: 2, width: 4, height: 4, isRound: true, near: 10});
        expect(drawingOf(body, 'front')).toEqual({x: 1, y: -5, width: 4, height: 10, isRound: false, near: 4});
    });

    test('an arm turns against the clock for someone the spindle points at', () => {
        const spot = {at: [0, 10, 0], axis: [1, 0, 0], arm: [{box: [2, 8, 4], at: [0, -6, 2], color: '#111'}]};
        const [hanging] = armOutlines(spot, 0, 'left');
        expect(hanging.points).toHaveLength(4);
        expect(bounds(hanging.points)).toEqual([-1, 1, -8, 0]);
        // from below to the right, which is the module's back
        expect(bounds(armOutlines(spot, 90, 'left')[0].points)).toEqual([2, 10, -11, -9]);
        // from the front it gets shorter
        expect(bounds(armOutlines(spot, 90, 'front')[0].points)).toEqual([0, 4, -11, -9]);
    });

    test('the dog’s leg at 0 degrees has its foot at the front, on both sides', () => {
        const foot = (leg, servo, side) => {
            const outlines = armOutlines(MODULES[leg].spots.hip, servo - 90, side);
            return bounds(outlines.find(({color}) => color === '#1c1c1c').points)[0];
        };
        // the front is to the left when the dog's left side is looked at
        expect(foot('dog-leg-left', 0, 'left')).toBeLessThan(-14);
        expect(foot('dog-leg-right', 180, 'right')).toBeGreaterThan(11);
    });

    test('the room of the dog from the front has its feet and its body in it', () => {
        const {left, right, top, bottom} = roomOf(MODULES['spotpear-s3-ai-dog'], 'front');
        expect(left).toBeCloseTo(-right);
        expect(top).toBeLessThan(-36);
        expect(bottom).toBeGreaterThan(-0.5);
    });
});
