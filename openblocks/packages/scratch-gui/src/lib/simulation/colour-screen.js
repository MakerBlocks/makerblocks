/**
 * OpenBlock / MakerBlocks: the picture of a simulated colour screen as pixels for a canvas (docs/design-simulation.md).
 */

/**
 * Colours of 5, 6 and 5 bits as those of a canvas.
 * @param {Uint8ClampedArray} data - an ImageData's, which gets them
 * @param {{light: number, picture: Uint16Array}} state - the screen's; `light`: how bright its backlight is, 0 to 1
 */
const paintColours = (data, {light, picture}) => {
    // half the current is well visible still
    const strength = Math.pow(light, 1 / 2.2);
    picture.forEach((colour, i) => {
        data[i * 4] = (colour >> 11) * 255 / 31 * strength;
        data[(i * 4) + 1] = ((colour >> 5) & 63) * 255 / 63 * strength;
        data[(i * 4) + 2] = (colour & 31) * 255 / 31 * strength;
        data[(i * 4) + 3] = 255;
    });
};

export {paintColours};
