/**
 * OpenBlock / MakerBlocks: the names of the constructor's building pieces.
 */
import {defineMessages} from 'react-intl';

const messages = defineMessages({
    beam: {
        id: 'gui.simulation.piece.beam',
        defaultMessage: 'Beam {size}',
        description: 'A building piece: a beam; {size} is how many holes it has'
    },
    plate: {
        id: 'gui.simulation.piece.plate',
        defaultMessage: 'Plate {size}',
        description: 'A building piece: a flat plate; {size} is its holes, such as 9 × 5'
    },
    bracket: {
        id: 'gui.simulation.piece.bracket',
        defaultMessage: 'Angle bracket',
        description: 'A building piece that joins two others at a right angle'
    },
    post: {
        id: 'gui.simulation.piece.post',
        defaultMessage: 'Post',
        description: 'A building piece: a short round post between two others'
    },
    turntable: {
        id: 'gui.simulation.piece.turntable',
        defaultMessage: 'Turntable',
        description: 'A building piece: what sits on it can be turned around'
    },
    hinge: {
        id: 'gui.simulation.piece.hinge',
        defaultMessage: 'Hinge',
        description: 'A building piece: what sits on it swings up and down'
    },
    wheel: {
        id: 'gui.simulation.piece.wheel',
        defaultMessage: 'Wheel',
        description: 'A building piece'
    },
    ball: {
        id: 'gui.simulation.piece.ball',
        defaultMessage: 'Ball',
        description: 'A building piece'
    },
    housing: {
        id: 'gui.simulation.piece.housing',
        defaultMessage: 'Open box',
        description: 'A building piece: a box without a lid, for a board'
    }
});

/**
 * The name of a building piece.
 * @param {object} intl - react-intl's
 * @param {string} use - its module, such as `beam-5`
 * @param {?string} [number] - which one of several
 * @returns {string} the name
 */
const pieceName = (intl, use, number = null) => {
    const [kind, size = ''] = use.split('-');
    const name = intl.formatMessage(messages[kind], {size: size.replace('x', ' × ')});
    return number === null ? name : `${name} (${number})`;
};

export {pieceName as default};
