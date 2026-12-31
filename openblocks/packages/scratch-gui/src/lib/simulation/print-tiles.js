/**
 * OpenBlock / MakerBlocks: the tiles of a course on paper, as large as they are in the simulated world
 * (docs/design-simulation.md), so that a real robot can drive on them.
 */
import {deckUnder, printsOf, readShapeUse, shapeModule, tilesOf} from '@makerblocks/simulator';

/** What of a sheet can be printed on, in millimetres: A4 and Letter both have it. */
const WIDE = 190;
const DEEP = 245;

/**
 * How a tile is spread over sheets of paper.
 * @param {number} side - of the tile, in millimetres
 * @returns {Array<{x: number, z: number, wide: number, deep: number}>} the parts, from its back left corner
 */
const sheetsOf = side => {
    const partsOf = (most, name, size) => Array.from({length: Math.ceil(side / most)}, (_, i) => (
        {[name]: i * most, [size]: Math.min(most, side - (i * most))}
    ));
    return partsOf(DEEP, 'z', 'deep').flatMap(row => partsOf(WIDE, 'x', 'wide').map(part => ({...row, ...part})));
};
sheetsOf.WIDE = WIDE;

/**
 * How many sheets a course takes, without drawing it.
 * @param {object} assembly - `Assembly` of @makerblocks/simulator
 * @returns {number} as many as `pagesOf` gives
 */
const countSheets = assembly => tilesOf(assembly).reduce((sum, {id, side}) => {
    const {kind} = readShapeUse(assembly.items.find(one => one.id === id).use);
    // a bridge has the floor below it on paper of its own
    return sum + (sheetsOf(side).length * (kind === 'tile-bridge' ? 2 : 1));
}, 0);

/**
 * Every sheet of a course.
 * @param {object} assembly - `Assembly` of @makerblocks/simulator
 * @returns {Array<object>} each with its tile's number, picture, walls and part
 */
const pagesOf = assembly => {
    const tiles = tilesOf(assembly);
    return tiles.flatMap(({id, side}, tile) => {
        const item = assembly.items.find(one => one.id === id);
        const {shape} = shapeModule(item.use);
        // where walls go; not what carries a ramp or a bridge
        const isSolid = shape.some(({isPrinted}) => isPrinted) || deckUnder(item.use, item.place.at[1]).length > 0;
        const parts = printsOf(item).flatMap(({picture}) => sheetsOf(side).map(part => ({picture, part})));
        return parts.map(({picture, part}, sheet) => ({
            part,
            picture,
            side,
            sheet: sheet + 1,
            sheets: parts.length,
            tile: tile + 1,
            tiles: tiles.length,
            walls: isSolid ? [] : shape
        }));
    });
};

const imageOf = ({data, height, width}) => {
    const canvas = document.createElement('canvas');
    Object.assign(canvas, {height, width});
    canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
    return canvas.toDataURL('image/png');
};
const escape = text => text.replace(/[&<>"]/g, sign => `&#${sign.charCodeAt(0)};`);

const wallOf = ({at: [x, , z], box, cylinder, yaw = 0}, half) => {
    if (cylinder) return `<circle cx="${x + half}" cy="${z + half}" r="${cylinder[0] / 2}"/>`;
    const [wide, , deep] = box;
    return `<rect x="${x + half - (wide / 2)}" y="${z + half - (deep / 2)}" width="${wide}" height="${deep}" ` +
        `transform="rotate(${-yaw} ${x + half} ${z + half})"/>`;
};

/**
 * The page to print.
 * @param {object} assembly - `Assembly` of @makerblocks/simulator
 * @param {{ruler: string, sheet: function(object): string}} texts - what stands below each part, in the app's language
 * @param {function(object): string} [toUrl] - a picture as a data URL
 * @returns {string} HTML with one section for each sheet
 */
const pageOf = (assembly, {ruler, sheet}, toUrl = imageOf) => {
    const urls = new Map();
    const urlOf = picture => {
        if (!urls.has(picture)) urls.set(picture, toUrl(picture));
        return urls.get(picture);
    };
    const sections = pagesOf(assembly).map(page => {
        const {part: {x, z, wide, deep}, picture, side, walls} = page;
        const place = `left:${-x}mm;top:${-z}mm;width:${side}mm;height:${side}mm`;
        const drawn = walls.length ?
            `<svg style="${place}" viewBox="0 0 ${side} ${side}">${walls.map(one => wallOf(one, side / 2)).join('')
            }</svg>` : '';
        return `<section><div class="part" style="width:${wide}mm;height:${deep}mm"><img alt="" src="${
            urlOf(picture)}" style="${place}">${drawn}</div><p>${escape(sheet(page))}</p><p class="ruler">${
            escape(ruler)}</p></section>`;
    });
    return `<!DOCTYPE html><html><head><meta charset="utf-8"><style>
@page { margin: 10mm }
body { margin: 0; font: 9pt sans-serif; -webkit-print-color-adjust: exact; print-color-adjust: exact }
section { break-after: page; break-inside: avoid }
section:last-child { break-after: auto }
.part { position: relative; overflow: hidden }
.part::after { content: ""; position: absolute; inset: 0; border: 0.2mm dashed #888 }
.part img, .part svg { position: absolute; max-width: none }
.part rect, .part circle { fill: none; stroke: #888; stroke-width: 0.5; stroke-dasharray: 3 2 }
p { margin: 1.5mm 0 0 }
.ruler { width: 100mm; border-top: 0.4mm solid #000; padding-top: 0.5mm }
</style></head><body>${sections.join('')}</body></html>`;
};

/**
 * Open the browser's print window with every tile.
 * @param {object} assembly - `Assembly` of @makerblocks/simulator
 * @param {object} texts - as for `pageOf`
 */
const printTiles = (assembly, texts) => {
    const frame = document.createElement('iframe');
    frame.dataset.testid = 'simulation-paper';
    frame.setAttribute('aria-hidden', 'true');
    // drawn, but not seen
    Object.assign(frame.style, {position: 'fixed', width: '0', height: '0', border: '0', visibility: 'hidden'});
    frame.srcdoc = pageOf(assembly, texts);
    frame.addEventListener('load', () => {
        frame.contentWindow.addEventListener('afterprint', () => frame.remove());
        frame.contentWindow.print();
    });
    document.body.append(frame);
};

export {countSheets, pageOf, pagesOf, printTiles, sheetsOf};
