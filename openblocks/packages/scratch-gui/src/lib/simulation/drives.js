/**
 * OpenBlock / MakerBlocks: how far the turning places of a simulated part are turned (docs/design-simulation.md).
 */
import {servoAngle} from '@makerblocks/simulator';

/**
 * The turn of a spindle or a knob, counter-clockwise for someone it points at.
 * @param {object} state - the state of the device
 * @param {object} spot - the spot of its module
 * @param {number} now - the simulated time
 * @returns {number} degrees; 0 is a servo at 90 degrees, and the middle of a knob that turns as far to both sides
 */
const driveOf = (state, spot, now) => {
    if (spot.kind === 'spindle') return servoAngle(state, now) - 90;
    if (spot.kind !== 'knob') return 0;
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

export {driveOf, isTurning};
