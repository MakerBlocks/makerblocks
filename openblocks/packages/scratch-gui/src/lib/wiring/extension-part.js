/**
 * OpenBlock / MakerBlocks: the part an imported extension works in the simulation (docs/design-simulation.md, "MakeCode
 * extensions"). The person chooses it; it is a placed part whose `extension` names the extension's pack, so that it
 * brings no blocks of its own.
 */
import {placePlugged} from '@makerblocks/boards';

import {BOARD_INSTANCE, addPart, removePart} from './diagram';
import {busOfPart, busPins, padOfValue, rewire, wirePower} from './part-sync';

/** The catalogue's part for a module it does not have. */
const PLAIN_BLOCK = 'plain-block';
/** As many pins of a socket and of the board's edge that have the same names join the two. */
const EDGE_PINS = 10;

/**
 * @param {object} diagram - the diagram
 * @param {string} packId - an extension's pack
 * @returns {?object} the placed part it works, or null
 */
const partOfExtension = (diagram, packId) => diagram.parts.find(({extension}) => extension === packId) || null;

/**
 * The socket of a part the board goes into: its pins have the names of the board's edge, in the same order.
 * @param {object} part - the part's definition
 * @param {object} boardPart - the board's
 * @returns {?{socket: string, header: string}} the part's header and the board's, or null
 */
const socketFor = (part, boardPart) => {
    for (const {id: socket, pins} of part.headers) {
        const edge = pins.length >= EDGE_PINS && boardPart.headers.find(header => header.pins.length === pins.length &&
            header.pins.every((pin, i) => pin === pins[i]));
        if (edge) return {socket, header: edge.id};
    }
    return null;
};

/** A name no other part has. */
const freeName = (diagram, name) => {
    const taken = new Set(diagram.parts.map(placed => placed.name));
    if (!taken.has(name)) return name;
    let n = 2;
    while (taken.has(`${name} ${n}`)) n++;
    return `${name} ${n}`;
};

/**
 * Places the part an extension works, in place of the one it had. Its supply and ground are wired, and the board's own
 * I2C bus when the part has one; what goes to its other pins only the person knows. A robot car takes the board into
 * its socket.
 * @param {object} diagram - the diagram, with the board on it
 * @param {object} context - `catalogue` and the board's `manifest`
 * @param {object} choice - what was chosen: `part` (its id), `pack` (the extension's), `name` (the extension's, which a
 *   plain block takes) and `usesI2c`
 * @returns {{diagram: object, id: string}} the new diagram, and the part's id
 */
const placeForExtension = (diagram, context, {name, pack, part: partId, usesI2c}) => {
    const {catalogue, manifest} = context;
    const old = partOfExtension(diagram, pack);
    if (old && old.part === partId) return {diagram, id: old.id};
    const added = addPart(old ? removePart(diagram, old.id, catalogue) : diagram, catalogue, partId);
    const {id} = added;
    const at = old ? {x: old.x, y: old.y} : {};
    let next = Object.assign({}, added.diagram, {parts: added.diagram.parts.map(placed => (placed.id === id ?
        Object.assign({}, placed, at, {extension: pack},
            partId === PLAIN_BLOCK && name ? {name: freeName(diagram, name)} : {}) :
        placed))});
    const part = catalogue[partId];
    const board = next.parts.find(placed => placed.id === BOARD_INSTANCE);
    const boardPart = board && catalogue[board.part];
    if (!boardPart) return {diagram: next, id};
    const fit = socketFor(part, boardPart);
    if (fit) {
        const plugs = (next.plugs || []).filter(plug => plug.part !== BOARD_INSTANCE);
        next = Object.assign({}, next, {plugs: plugs.concat({
            part: BOARD_INSTANCE, header: fit.header, into: {part: id, header: fit.socket}
        })});
        return {diagram: placePlugged(next, catalogue), id};
    }
    next = wirePower(next, catalogue, id, {link: {}});
    const bus = busOfPart(part);
    const own = (manifest.engines && manifest.engines.i2c && manifest.engines.i2c.implicit) || [];
    if (bus && bus.protocol === 'i2c' && own.length && (partId !== PLAIN_BLOCK || usesI2c)) {
        const pins = busPins({manifest}, String(own[0]));
        Object.entries(bus.pins).forEach(([wire, pin]) => {
            const pad = pins && padOfValue(boardPart, pins[wire]);
            if (pad) next = rewire(next, catalogue, id, pin, pad);
        });
    }
    return {diagram: next, id};
};

export {PLAIN_BLOCK, partOfExtension, placeForExtension};
