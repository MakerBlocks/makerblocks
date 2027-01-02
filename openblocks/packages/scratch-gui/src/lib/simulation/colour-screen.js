/**
 * OpenBlock / MakerBlocks: the picture of a simulated colour screen as pixels for a canvas (docs/design-simulation.md).
 */

/** An e-paper panel around its picture: its colour, the width of its edge and its thickness in millimetres. */
const PAPER = {color: '#c9cac6', edge: 5, thick: 0.9};
/** The same of a colour screen, and that it is right of its pins, where the paper is behind its board. */
const GLASS = {color: '#0b0d14', edge: 2, thick: 3.1, isBeside: true};

/**
 * What is around the picture of a screen that has a size of its own.
 * @param {object} spot - a surface of a module
 * @returns {?{color: string, edge: number, thick: number, isBeside: ?boolean}} null for a screen that its module shows
 */
const frameOf = ({isPaper, isGlass}) => (isPaper && PAPER) || (isGlass && GLASS) || null;

/**
 * Colours of 5, 6 and 5 bits as those of a canvas.
 * @param {Uint8ClampedArray} data - an ImageData's, which gets them
 * @param {{light: number, picture: Uint16Array, clear: ?number}} state - the screen's; `light`: how bright its
 *   backlight is, 0 to 1; `clear`: the colour through which the board is seen
 */
const paintColours = (data, {clear, light, picture}) => {
    // half the current is well visible still
    const strength = Math.pow(light, 1 / 2.2) * 255;
    // a large screen has a million of them, thirty times a second
    const few = Uint8ClampedArray.from({length: 32}, (_, level) => level / 31 * strength);
    const many = Uint8ClampedArray.from({length: 64}, (_, level) => level / 63 * strength);
    for (let i = 0, at = 0; i < picture.length; i++, at += 4) {
        const colour = picture[i];
        data[at] = few[colour >> 11];
        data[at + 1] = many[(colour >> 5) & 63];
        data[at + 2] = few[colour & 31];
        data[at + 3] = colour === clear ? 0 : 255;
    }
};

export {frameOf, paintColours};
