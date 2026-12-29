/**
 * OpenBlock / MakerBlocks: the person's own pictures on the mats of the simulated world (docs/design-simulation.md).
 * They stay in the browser and in the project file.
 */

/** Points of the longer side: on a mat of a metre, one for two millimetres. */
const MOST_POINTS = 512;

/**
 * Draw a picture as large as it is, or smaller.
 * @param {{image: object, width: number, height: number}} picture - what a canvas can draw, and its size
 * @param {number} [most] - points its longer side has at most
 * @returns {HTMLCanvasElement} the drawing
 */
const drawnOn = ({image, width, height}, most = Infinity) => {
    const scale = Math.min(1, most / Math.max(width, height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(width * scale));
    canvas.height = Math.max(1, Math.round(height * scale));
    const context = canvas.getContext('2d');
    // paper shows through what is clear
    context.fillStyle = '#ffffff';
    context.fillRect(0, 0, canvas.width, canvas.height);
    context.drawImage(image, 0, 0, canvas.width, canvas.height);
    return canvas;
};

const load = url => new Promise((resolve, reject) => {
    const image = new Image();
    image.onload = () => resolve({image, width: image.naturalWidth || 300, height: image.naturalHeight || 300});
    image.onerror = () => reject(new Error('This picture cannot be read'));
    image.src = url;
});

/**
 * A picture the person chose, small enough for the project.
 * @param {File} file - the picture
 * @returns {Promise<string>} a data URL
 */
const readPicture = async file => {
    const url = URL.createObjectURL(file);
    try {
        const canvas = drawnOn(await load(url), MOST_POINTS);
        // a browser that cannot write WebP gives a PNG
        return canvas.toDataURL('image/webp', 0.9);
    } finally {
        URL.revokeObjectURL(url);
    }
};

/**
 * The points of an assembly's own pictures, for the sensors that see them.
 * @param {object} assembly - what is joined to what
 * @returns {?Promise<object>} key -> `Picture` of @makerblocks/simulator; null when it has none
 */
const decodePictures = assembly => {
    const pictures = Object.entries(assembly.pictures || {});
    if (!pictures.length) return null;
    return Promise.all(pictures.map(async ([key, url]) => {
        try {
            const canvas = drawnOn(await load(url));
            const {data, height, width} = canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height);
            return [[key, {data, height, width}]];
        } catch {
            return [];
        }
    })).then(found => Object.fromEntries(found.flat()));
};

export {decodePictures, readPicture};
