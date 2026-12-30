import {addTile, EMPTY_ASSEMBLY, nextTile, NO_TURN} from '@makerblocks/simulator';

import {countSheets, pageOf, pagesOf, sheetsOf} from '../../../../src/lib/simulation/print-tiles';

const course = (side, ...kinds) => kinds.reduce(({assembly, id}, kind) => {
    const use = `tile-${kind}.${side}x1x${side}`;
    const next = nextTile(assembly, use, id) || {use, place: {at: [0, 0, 0], turn: NO_TURN}};
    return addTile(assembly, next.use, next.place, next.style);
}, {assembly: EMPTY_ASSEMBLY, id: null}).assembly;
const texts = {ruler: '10 cm <', sheet: ({tile, tiles, sheet, sheets}) => `${tile}/${tiles} ${sheet}/${sheets}`};

describe('tiles on paper', () => {
    test('a tile is spread over as many sheets as it needs, and nothing of it is lost', () => {
        expect(sheetsOf(190)).toEqual([{x: 0, z: 0, wide: 190, deep: 190}]);
        for (const side of [100, 191, 300, 600, 1200]) {
            const parts = sheetsOf(side);
            expect(parts.reduce((sum, {wide, deep}) => sum + (wide * deep), 0)).toBe(side * side);
            expect(parts.every(({wide, deep}) => wide > 0 && wide <= 190 && deep > 0 && deep <= 245)).toBe(true);
        }
        expect(sheetsOf(300)).toHaveLength(4);
    });

    test('every tile of a course is printed; a bridge with the floor below it', () => {
        const over = course(190, 'start', 'ramp', 'bridge', 'ramp', 'finish');
        const pages = pagesOf(over);
        expect(countSheets(over)).toBe(pages.length);
        expect(pages.map(({tile, sheet, sheets}) => `${tile} ${sheet}/${sheets}`)).toEqual([
            '1 1/1', '2 1/1', '3 1/2', '3 2/2', '4 1/1', '5 1/1'
        ]);
        expect(pages[0].tiles).toBe(5);
    });

    test('the page has them in real size, and says where the walls go', () => {
        const flat = course(300, 'straight');
        const page = pageOf(flat, texts, () => 'data:,x');
        expect(page.match(/<section>/g)).toHaveLength(4);
        expect(page).toContain('style="width:190mm;height:245mm"');
        expect(page).toContain('style="left:-190mm;top:-245mm;width:300mm;height:300mm"');
        expect(page).toContain('<p>1/1 4/4</p>');
        // a text is a text
        expect(page).toContain('10 cm &#60;');
        expect(page).not.toContain('<svg');
        const walled = {...flat, items: [{...flat.items[0], use: 'tile-straight.300x80x300'}]};
        const [svg] = pageOf(walled, texts, () => 'data:,x').match(/<svg.*?<\/svg>/);
        expect(svg.match(/<rect/g)).toHaveLength(2);
        expect(svg).toContain('x="0" y="0" width="10" height="300"');
    });
});
