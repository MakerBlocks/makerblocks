/**
 * OpenBlock / MakerBlocks: what a hand does to the spots of a simulated part (docs/design-simulation.md), the same in
 * 3D and in the flat drawing. A device with several buttons or switches has them in `keys` and `levers`, by the name
 * that the spot has in `of`; the name of a single switch is 1.
 */

const nothing = {};

/**
 * @param {object} state - the state of the device
 * @param {object} spot - one of its buttons
 * @returns {boolean} whether it is held
 */
const isPressed = (state, spot) => (spot.of ? (state.keys || nothing)[spot.of] : state.pressed) === true;

/**
 * @param {object} state - the state of the device
 * @param {object} spot - one of its buttons
 * @param {boolean} isHeld - whether it is held from now on
 * @returns {object} the change of the device
 */
const press = (state, spot, isHeld) => (
    spot.of ? {keys: Object.assign({}, state.keys, {[spot.of]: isHeld})} : {pressed: isHeld});

/**
 * @param {object} state - the state of the device
 * @param {object} spot - one of its switches
 * @returns {boolean} whether it is on: at the other end from where it began
 */
const isOn = (state, spot) => (state.levers || nothing)[spot.of || '1'] === true;

/**
 * @param {object} state - the state of the device
 * @param {object} spot - one of its switches
 * @returns {object} the change of the device when it is flipped
 */
const flip = (state, spot) => (
    {levers: Object.assign({}, state.levers, {[spot.of || '1']: !isOn(state, spot)})});

/**
 * What a drag sideways does to a knob.
 * @param {object} start - the state of the device when it began
 * @param {object} spot - the knob: with `steps`, one that turns on and on and clicks so many times a turn
 * @param {number} share - how far, 1 is as far as a knob turns from one end to the other
 * @returns {object} the change of the device
 */
const turnKnob = (start, spot, share) => {
    if (spot.steps) return {steps: (start.steps || 0) + Math.round(share * spot.steps)};
    const position = typeof start.position === 'number' ? start.position : 0.5;
    return {position: Math.min(1, Math.max(0, position + share))};
};

/** A stick that nobody holds. */
const UPRIGHT = {x: 0.5, y: 0.5};

/**
 * What a drag does to a stick.
 * @param {number} right - how far to the right: 1 is as far as it goes
 * @param {number} front - how far to the front
 * @returns {object} the change of the device: 0.5 is the middle, 0 is left and back
 */
const lean = (right, front) => {
    const [x, y] = [right, front].map(share => 0.5 + (Math.min(1, Math.max(-1, share)) / 2));
    return {x, y};
};

export {UPRIGHT, flip, isOn, isPressed, lean, press, turnKnob};
