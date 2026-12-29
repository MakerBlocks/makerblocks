/**
 * OpenBlock / MakerBlocks: how far the turning places of a simulated part are turned (docs/design-simulation.md).
 */
import {servoAngle} from '@makerblocks/simulator';

/**
 * How far a servo is: as far as it got against what is in its way, or where its pulse sent it while nothing can be.
 * @param {object} state - the state of the device
 * @param {?object} turning - `Turning` of @makerblocks/simulator, where the world moves by weight and force
 * @param {number} now - the simulated time
 * @returns {number} degrees, 90 in the middle
 */
const angleOf = (state, turning, now) => (turning ? turning.angle : servoAngle(state, now));

/** How far a spindle turns for each degree of its servo. */
const ratioOf = ({endOf, gearedTo, ratio = -1}) => (endOf || gearedTo ? ratio : 1);

/**
 * The turn of a spindle or a knob, counter-clockwise for someone it points at: the two ends of a shaft turn against
 * each other.
 * @param {object} state - the state of the device
 * @param {object} spot - the spot of its module
 * @param {number} now - the simulated time
 * @param {?object} [turning] - how far its spindle got
 * @returns {number} degrees; 0 is a servo at 90 degrees, and the middle of a knob that turns as far to both sides
 */
const driveOf = (state, spot, now, turning = null) => {
    if (spot.kind === 'spindle') return (angleOf(state, turning, now) - 90) * ratioOf(spot);
    if (spot.kind !== 'knob') return 0;
    // one that turns on and on
    if (spot.steps) return -(state.steps || 0) * 360 / spot.steps;
    if (!spot.turn) return 0;
    const [from, to] = spot.turn;
    const position = typeof state.position === 'number' ? state.position : 0.5;
    return -(from + ((to - from) * position));
};

/**
 * Whether a spindle is still on its way.
 * @param {object} state - the state of the device
 * @param {number} now - the simulated time
 * @returns {boolean} true while it turns
 */
const isTurning = (state, now) => typeof state.to === 'number' && servoAngle(state, now) !== state.to;

export {angleOf, driveOf, ratioOf, isTurning};
