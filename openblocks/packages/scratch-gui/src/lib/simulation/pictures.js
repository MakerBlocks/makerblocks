/**
 * OpenBlock / MakerBlocks: the person's own pictures and videos in the simulated world (docs/design-simulation.md).
 * They stay in the browser and in the project file.
 */

/** Points of the longer side: on a mat of a metre, one for two millimetres. */
const MOST_POINTS = 512;

/** The largest video that goes into a project, in bytes. */
const MOST_VIDEO = 6e6;
/** How fast browsers play a video. */
const [SLOWEST, FASTEST] = [0.0625, 16];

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
 * Open a video that is played again and again, without its sound.
 * @param {string} url - where it is
 * @returns {Promise<HTMLVideoElement>} once its first picture can be drawn
 */
const openVideo = url => new Promise((resolve, reject) => {
    const video = document.createElement('video');
    Object.assign(video, {loop: true, muted: true, playsInline: true, preload: 'auto'});
    video.onloadeddata = () => (video.videoWidth ? resolve(video) : reject(new Error('It has no picture')));
    video.onerror = () => reject(new Error('This video cannot be read'));
    video.src = url;
});

/**
 * Let a video go on with the program.
 * @param {HTMLVideoElement} video - the video
 * @param {number} rate - simulated seconds per real one, 0 while no program runs or it is paused
 */
const playVideo = (video, rate) => {
    if (rate === 0) {
        video.pause();
        return;
    }
    video.playbackRate = Number.isFinite(rate) ? Math.min(FASTEST, Math.max(SLOWEST, rate)) : 1;
    // a pause that follows at once ends the promise
    Promise.resolve(video.play()).catch(() => {});
};

/**
 * A video the person chose, for the project.
 * @param {File} file - the video
 * @returns {Promise<{url: string, width: number, height: number}>} it as a data URL, and its size in points
 */
const readVideo = async file => {
    if (file.size > MOST_VIDEO) throw new Error('This video is too large');
    const url = await new Promise((resolve, reject) => {
        const reader = new FileReader();
        reader.onload = () => resolve(reader.result);
        reader.onerror = () => reject(reader.error);
        reader.readAsDataURL(file);
    });
    if (!/^data:video\/(mp4|webm|ogg|quicktime);base64,/.test(url)) throw new Error('This is no video');
    const {videoWidth: width, videoHeight: height} = await openVideo(url);
    return {url, width, height};
};

/**
 * A picture the person chose, small enough for the project.
 * @param {File} file - the picture
 * @returns {Promise<{url: string, width: number, height: number}>} it as a data URL, and its size in points
 */
const readPicture = async file => {
    const url = URL.createObjectURL(file);
    try {
        const canvas = drawnOn(await load(url), MOST_POINTS);
        // a browser that cannot write WebP gives a PNG
        return {url: canvas.toDataURL('image/webp', 0.9), width: canvas.width, height: canvas.height};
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

export {decodePictures, openVideo, playVideo, readPicture, readVideo};
