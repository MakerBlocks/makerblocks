import {MODULES, SIMULATED_BOARDS, around, insideOf, standing} from '@makerblocks/simulator';
import {armOutlines, drawingOf, faceOf, roomOf, seenFrom, sideOf, turnedModule} from '../../../../src/lib/simulation/sides';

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

    test('a round body that lies is seen from its side', () => {
        const body = {cylinder: [4, 10], at: [0, 2, 0], axis: [1, 0, 0]};
        expect(drawingOf(body, 'above')).toMatchObject({width: 10, height: 4, isRound: false, near: 4});
        expect(drawingOf(body, 'left')).toMatchObject({width: 4, height: 4, isRound: true, near: 5});
    });

    test('a module that sits turned in another one', () => {
        const button = MODULES['side-button'];
        // on an underside, pressed from the back
        const below = turnedModule(button, standing([0, -1, 0]));
        const [body] = below.shape;
        const {y, width, height} = drawingOf(body, 'front');
        expect([y, width, height].map(n => Math.round(n * 100) / 100)).toEqual([0.95, 4.4, 1.7]);
        expect(faceOf('front', below.spots.cap).isSeen).toBe(true);
        expect(faceOf('above', below.spots.cap).isSeen).toBe(false);
        expect(faceOf('front', turnedModule(button, around([0, 1, 0], 180)).spots.cap).isSeen).toBe(false);
        // what is drawn there is turned with it
        expect(faceOf('front', button.spots.cap).transform).toBe('matrix(1 0 0 1 0 -1)');
        expect(faceOf('front', below.spots.cap).transform).toMatch(/^matrix\(-1 -?0 -?0 -1 /);
        expect(turnedModule(button)).toBe(button);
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

    test('no board covers its screen', () => {
        const screens = SIMULATED_BOARDS.flatMap(id => {
            const board = MODULES[id];
            const side = sideOf(board);
            return insideOf(board).filter(({path}) => path === 'screen')
                .map(({module, pose}) => {
                    const {screen} = turnedModule(module, pose.turn).spots;
                    const [x, y, near] = seenFrom(side, pose.at.map((n, i) => n + screen.at[i]));
                    const over = board.shape.map(body => drawingOf(body, side)).filter(body => (
                        Math.abs(body.x - x) < body.width / 2 && Math.abs(body.y - y) < body.height / 2 &&
                    body.near >= near));
                    return [id, over.length];
                });
        });
        expect(screens.length).toBeGreaterThan(8);
        expect(screens.filter(([, count]) => count > 0)).toEqual([]);
    });
});
