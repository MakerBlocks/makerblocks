/**
 * OpenBlock / MakerBlocks: the names of the constructor's building pieces.
 */
import {defineMessages} from 'react-intl';
import {readShapeUse, readThingUse} from '@makerblocks/simulator';

const messages = defineMessages({
    'beam': {
        id: 'gui.simulation.piece.beam',
        defaultMessage: 'Beam {size}',
        description: 'A building piece: a beam; {size} is how many holes it has'
    },
    'plate': {
        id: 'gui.simulation.piece.plate',
        defaultMessage: 'Plate {size}',
        description: 'A building piece: a flat plate; {size} is its holes, such as 9 × 5'
    },
    'bracket': {
        id: 'gui.simulation.piece.bracket',
        defaultMessage: 'Angle bracket',
        description: 'A building piece that joins two others at a right angle'
    },
    'post': {
        id: 'gui.simulation.piece.post',
        defaultMessage: 'Post',
        description: 'A building piece: a short round post between two others'
    },
    'turntable': {
        id: 'gui.simulation.piece.turntable',
        defaultMessage: 'Turntable',
        description: 'A building piece: what sits on it can be turned around'
    },
    'hinge': {
        id: 'gui.simulation.piece.hinge',
        defaultMessage: 'Hinge',
        description: 'A building piece: what sits on it swings up and down'
    },
    'wheel': {
        id: 'gui.simulation.piece.wheel',
        defaultMessage: 'Wheel',
        description: 'A building piece'
    },
    'wheel-65': {
        id: 'gui.simulation.piece.wheel65',
        defaultMessage: 'Large wheel',
        description: 'A building piece: the wheel of a robot car, 65 mm'
    },
    'caster': {
        id: 'gui.simulation.piece.caster',
        defaultMessage: 'Ball caster',
        description: 'A building piece: a ball in a holder that rolls any way, the third foot of a robot car'
    },
    'pen': {
        id: 'gui.simulation.piece.pen',
        defaultMessage: 'Pen',
        description: 'A building piece: a robot that carries it draws a line on the floor'
    },
    'ball': {
        id: 'gui.simulation.piece.ball',
        defaultMessage: 'Ball',
        description: 'A building piece'
    },
    'housing': {
        id: 'gui.simulation.piece.housing',
        defaultMessage: 'Open box',
        description: 'A building piece: a box without a lid, for a board'
    },
    'gripper': {
        id: 'gui.simulation.piece.gripper',
        defaultMessage: 'Gripper',
        description: 'A building piece: two jaws on a servo that take hold of something'
    }
});

const shapes = defineMessages({
    block: {
        id: 'gui.simulation.shape.block',
        defaultMessage: 'Box',
        description: 'An object of the 3D world: a solid box'
    },
    sphere: {
        id: 'gui.simulation.shape.sphere',
        defaultMessage: 'Ball',
        description: 'An object of the 3D world: a ball that rolls'
    },
    cylinder: {
        id: 'gui.simulation.shape.cylinder',
        defaultMessage: 'Cylinder',
        description: 'An object of the 3D world'
    },
    pyramid: {
        id: 'gui.simulation.shape.pyramid',
        defaultMessage: 'Pyramid',
        description: 'An object of the 3D world'
    },
    bar: {
        id: 'gui.simulation.shape.bar',
        defaultMessage: 'Bar',
        description: 'An object of the 3D world: a long square bar that lies on the table'
    },
    pole: {
        id: 'gui.simulation.shape.pole',
        defaultMessage: 'Pole',
        description: 'An object of the 3D world: a thin round pole that stands on the table'
    },
    wall: {
        id: 'gui.simulation.shape.wall',
        defaultMessage: 'Wall',
        description: 'An object of the 3D world'
    },
    ramp: {
        id: 'gui.simulation.shape.ramp',
        defaultMessage: 'Ramp',
        description: 'An object of the 3D world: things roll or drive up and down it'
    },
    base: {
        id: 'gui.simulation.shape.base',
        defaultMessage: 'Base plate',
        description: 'An object of the 3D world: a plate that is fixed to the table and full of places to snap to'
    },
    goal: {
        id: 'gui.simulation.shape.goal',
        defaultMessage: 'Goal',
        description: 'A marked place of the 3D world that lights up when something is in it'
    },
    bulb: {
        id: 'gui.simulation.shape.bulb',
        defaultMessage: 'Light bulb',
        description: 'An object of the 3D world: a lamp that shines to all sides'
    },
    spotlight: {
        id: 'gui.simulation.shape.spotlight',
        defaultMessage: 'Spotlight',
        description: 'An object of the 3D world: a lamp that shines one way'
    },
    mat: {
        id: 'gui.simulation.shape.mat',
        defaultMessage: 'Mat',
        description: 'An object of the 3D world: a printed mat on the floor, such as a line that a robot follows'
    },
    picture: {
        id: 'gui.simulation.shape.picture',
        defaultMessage: 'Picture or video',
        description: 'An object of the 3D world for a camera to see: a framed picture or a screen with a video'
    }
});

const tiles = defineMessages({
    'tile-straight': {
        id: 'gui.simulation.tile.straight',
        defaultMessage: 'Straight',
        description: 'A square tile with a line that a robot follows: straight on'
    },
    'tile-curve-left': {
        id: 'gui.simulation.tile.curveLeft',
        defaultMessage: 'Curve left',
        description: 'A tile with a line that a robot follows: a round bend to the left'
    },
    'tile-curve-right': {
        id: 'gui.simulation.tile.curveRight',
        defaultMessage: 'Curve right',
        description: 'A tile with a line that a robot follows: a round bend to the right'
    },
    'tile-wide-left': {
        id: 'gui.simulation.tile.wideLeft',
        defaultMessage: 'Wide curve left',
        description: 'A tile with a line that a robot follows: a large round bend to the left'
    },
    'tile-wide-right': {
        id: 'gui.simulation.tile.wideRight',
        defaultMessage: 'Wide curve right',
        description: 'A tile with a line that a robot follows: a large round bend to the right'
    },
    'tile-corner-left': {
        id: 'gui.simulation.tile.cornerLeft',
        defaultMessage: 'Right angle left',
        description: 'A tile with a line that a robot follows: a sharp corner of 90 degrees to the left'
    },
    'tile-corner-right': {
        id: 'gui.simulation.tile.cornerRight',
        defaultMessage: 'Right angle right',
        description: 'A tile with a line that a robot follows: a sharp corner of 90 degrees to the right'
    },
    'tile-branch-left': {
        id: 'gui.simulation.tile.branchLeft',
        defaultMessage: 'Branch left',
        description: 'A tile with a line that a robot follows: straight on, and a second line to the left'
    },
    'tile-branch-right': {
        id: 'gui.simulation.tile.branchRight',
        defaultMessage: 'Branch right',
        description: 'A tile with a line that a robot follows: straight on, and a second line to the right'
    },
    'tile-fork': {
        id: 'gui.simulation.tile.fork',
        defaultMessage: 'Left or right',
        description: 'A tile with a line that a robot follows: it meets one to the left and to the right, like a T'
    },
    'tile-crossing': {
        id: 'gui.simulation.tile.crossing',
        defaultMessage: 'Crossing',
        description: 'A tile with a line that a robot follows: two lines that cross'
    },
    'tile-roundabout': {
        id: 'gui.simulation.tile.roundabout',
        defaultMessage: 'Roundabout',
        description: 'A tile with a line that a robot follows: a ring with a line to each side'
    },
    'tile-wave': {
        id: 'gui.simulation.tile.wave',
        defaultMessage: 'Wave',
        description: 'A tile with a line that a robot follows: a wavy line'
    },
    'tile-zigzag': {
        id: 'gui.simulation.tile.zigzag',
        defaultMessage: 'Zigzag',
        description: 'A tile with a line that a robot follows: a zigzag line'
    },
    'tile-gap': {
        id: 'gui.simulation.tile.gap',
        defaultMessage: 'Gap',
        description: 'A tile with a line that a robot follows: a piece of the line is missing'
    },
    'tile-ramp': {
        id: 'gui.simulation.tile.ramp',
        defaultMessage: 'Ramp',
        description: 'A tile with a line that a robot follows: the line goes up, or down when it comes from above'
    },
    'tile-bridge': {
        id: 'gui.simulation.tile.bridge',
        defaultMessage: 'Bridge',
        description: 'A tile with a line that a robot follows: a line goes over another one'
    },
    'tile-colour': {
        id: 'gui.simulation.tile.colour',
        defaultMessage: 'Color field',
        description: 'A tile with a line that a robot follows: the line goes over a colored square'
    },
    'tile-start': {
        id: 'gui.simulation.tile.start',
        defaultMessage: 'Start',
        description: 'A tile with a line that a robot follows: a green square where the line begins'
    },
    'tile-finish': {
        id: 'gui.simulation.tile.finish',
        defaultMessage: 'Finish',
        description: 'A tile with a line that a robot follows: the line ends in a black square'
    },
    'tile-end': {
        id: 'gui.simulation.tile.end',
        defaultMessage: 'Dead end',
        description: 'A tile with a line that a robot follows: the line just ends'
    },
    'tile-blank': {
        id: 'gui.simulation.tile.blank',
        defaultMessage: 'Without a line',
        description: 'A white tile with nothing on it, beside tiles with a line that a robot follows'
    }
});

const things = defineMessages({
    'traffic-cone': {
        id: 'gui.simulation.thing.trafficCone',
        defaultMessage: 'Traffic cone',
        description: 'An object of the 3D world'
    },
    'cup': {
        id: 'gui.simulation.thing.cup',
        defaultMessage: 'Cup',
        description: 'An object of the 3D world: things can fall into it'
    },
    'can': {
        id: 'gui.simulation.thing.can',
        defaultMessage: 'Drinks can',
        description: 'An object of the 3D world'
    },
    'bottle': {
        id: 'gui.simulation.thing.bottle',
        defaultMessage: 'Bottle',
        description: 'An object of the 3D world'
    },
    'book': {
        id: 'gui.simulation.thing.book',
        defaultMessage: 'Book',
        description: 'An object of the 3D world'
    },
    'crate': {
        id: 'gui.simulation.thing.crate',
        defaultMessage: 'Crate',
        description: 'An object of the 3D world: an open wooden box'
    },
    'gate': {
        id: 'gui.simulation.thing.gate',
        defaultMessage: 'Gate',
        description: 'An object of the 3D world: two posts with a bar over them; a robot drives through'
    },
    'bridge': {
        id: 'gui.simulation.thing.bridge',
        defaultMessage: 'Bridge',
        description: 'An object of the 3D world: a robot drives over it'
    },
    'stairs': {
        id: 'gui.simulation.thing.stairs',
        defaultMessage: 'Stairs',
        description: 'An object of the 3D world: four steps'
    },
    'tree': {
        id: 'gui.simulation.thing.tree',
        defaultMessage: 'Tree',
        description: 'An object of the 3D world: a small fir'
    },
    'house': {
        id: 'gui.simulation.thing.house',
        defaultMessage: 'House',
        description: 'An object of the 3D world'
    },
    'table': {
        id: 'gui.simulation.thing.table',
        defaultMessage: 'Table',
        description: 'An object of the 3D world: a piece of furniture; a small robot drives under it'
    }
});

/**
 * The name of a building piece or of an object of the world.
 * @param {object} intl - react-intl's
 * @param {string} use - its module, such as `beam-5` or `block.30x30x30`
 * @param {?string} [number] - which one of several
 * @param {object} [models] - the person's own 3D models, by their key
 * @returns {string} the name
 */
const pieceName = (intl, use, number = null, models = {}) => {
    const shape = readShapeUse(use);
    const thing = readThingUse(use);
    const [kind, size = ''] = use.split('-');
    let name;
    if (shape) name = intl.formatMessage(shapes[shape.kind] || tiles[shape.kind]);
    else if (thing && thing.model) name = models[thing.model] ? models[thing.model].name : '';
    else if (thing) name = intl.formatMessage(things[thing.kind]);
    else name = intl.formatMessage(messages[use] || messages[kind], {size: size.replace('x', ' × ')});
    return number === null ? name : `${name} (${number})`;
};

export {pieceName as default};
