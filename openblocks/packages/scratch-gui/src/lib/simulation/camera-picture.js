/**
 * OpenBlock / MakerBlocks: the sums behind the pictures of a simulated camera (docs/design-simulation.md).
 */

/**
 * The largest part of a picture that has another shape, around its middle.
 * @param {{width: number, height: number}} of - the picture
 * @param {{width: number, height: number}} shape - the shape
 * @returns {{x: number, y: number, width: number, height: number}} the part
 */
const middleOf = (of, shape) => {
    const scale = Math.min(of.width / shape.width, of.height / shape.height);
    const [width, height] = [shape.width * scale, shape.height * scale];
    return {x: (of.width - width) / 2, y: (of.height - height) / 2, width, height};
};

/**
 * The angle a camera sees from top to bottom in the part of its picture that a program gets.
 * @param {{width: number, height: number, angle: number}} view - the camera's whole picture
 * @param {{width: number, height: number}} shape - the shape the program wants
 * @returns {number} in degrees
 */
const angleOfPart = (view, shape) => {
    const share = middleOf(view, shape).height / view.height;
    return Math.atan(Math.tan(view.angle * Math.PI / 360) * share) * 360 / Math.PI;
};

/**
 * Colours of a canvas as those of the firmware's pictures.
 * @param {Uint8ClampedArray} data - an ImageData's
 * @returns {Uint16Array} one colour of 5, 6 and 5 bits for each pixel
 */
const shortColours = data => {
    const colours = new Uint16Array(data.length / 4);
    for (let i = 0; i < colours.length; i++) {
        const at = i * 4;
        colours[i] = ((data[at] >> 3) << 11) | ((data[at + 1] >> 2) << 5) | (data[at + 2] >> 3);
    }
    return colours;
};

export {angleOfPart, middleOf, shortColours};
