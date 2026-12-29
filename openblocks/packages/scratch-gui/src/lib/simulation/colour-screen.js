/**
 * OpenBlock / MakerBlocks: the picture of a simulated colour screen as pixels for a canvas (docs/design-simulation.md).
 */

/** An e-paper panel around its picture: its colour, the width of its edge and its thickness in millimetres. */
const SHEET = '#c9cac6';
const SHEET_EDGE = 5;
const SHEET_THICK = 0.9;

/**
 * Colours of 5, 6 and 5 bits as those of a canvas.
 * @param {Uint8ClampedArray} data - an ImageData's, which gets them
 * @param {{light: number, picture: Uint16Array, clear: ?number}} state - the screen's; `light`: how bright its
 *   backlight is, 0 to 1; `clear`: the colour through which the board is seen
 */
const paintColours = (data, {clear, light, picture}) => {
    // half the current is well visible still
    const strength = Math.pow(light, 1 / 2.2);
    picture.forEach((colour, i) => {
        data[i * 4] = (colour >> 11) * 255 / 31 * strength;
        data[(i * 4) + 1] = ((colour >> 5) & 63) * 255 / 63 * strength;
        data[(i * 4) + 2] = (colour & 31) * 255 / 31 * strength;
        data[(i * 4) + 3] = colour === clear ? 0 : 255;
    });
};

export {SHEET, SHEET_EDGE, SHEET_THICK, paintColours};
