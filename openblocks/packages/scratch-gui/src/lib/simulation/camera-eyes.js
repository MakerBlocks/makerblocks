/**
 * OpenBlock / MakerBlocks: what the simulated cameras see (docs/design-simulation.md): the 3D world from where they
 * are, a picture, a video, or the computer's own camera. The pictures go to the simulator and to the camera's card, and
 * nowhere else.
 */
import {angleOfPart, middleOf, shortColours} from './camera-picture';
import LiveCamera from './live-camera';
import {eyeAt, posesAt, sceneItems} from './scene-items';

/** Around a picture that has another shape than the camera's view. */
const BESIDE = '#7f858f';
/** How often the simulator is told that a picture still comes, in milliseconds. */
const PATIENCE = 1000;
/** How fast browsers play a video. */
const [SLOWEST, FASTEST] = [0.0625, 16];

const sizeOf = element => ({
    width: element.videoWidth || element.naturalWidth || 0,
    height: element.videoHeight || element.naturalHeight || 0
});

/**
 * Open a picture or a video.
 * @param {string} kind - `picture` or `video`
 * @param {string} url - where it is
 * @returns {Promise<HTMLImageElement|HTMLVideoElement>} once it can be drawn
 */
const openFile = (kind, url) => new Promise((resolve, reject) => {
    const element = document.createElement(kind === 'video' ? 'video' : 'img');
    const isUsable = () => (sizeOf(element).width ? resolve(element) : reject(new Error('It has no size')));
    element.onerror = () => reject(new Error('The browser cannot open it'));
    if (kind === 'video') {
        Object.assign(element, {loop: true, muted: true, playsInline: true, preload: 'auto'});
        element.onloadeddata = isUsable;
    } else {
        element.onload = isUsable;
    }
    element.src = url;
});

class CameraEyes {
    constructor () {
        this.listeners = new Set();
        /** camera -> `{element, url}`, the file the person chose for it */
        this.files = new Map();
        this.world = null;
        this.scene = null;
        /** The computer's camera while it is on: `{camera, opened}`. */
        this.live = null;
        this.rate = 0;
        this.context = null;
        this.changed = this.changed.bind(this);
    }

    /**
     * @param {function(): void} listener - called when a camera may see something new that the simulator did not tell
     * @returns {function(): void} ends it
     */
    watch (listener) {
        this.listeners.add(listener);
        return () => this.listeners.delete(listener);
    }

    changed () {
        this.listeners.forEach(listener => listener());
    }

    /**
     * @param {object} assembly - the things of the world (`Assembly` of @makerblocks/simulator)
     * @param {function(string): ?object} moduleOf - the module of an id
     */
    setWorld (assembly, moduleOf) {
        this.world = {assembly, moduleOf, isDrawn: false};
        this.changed();
    }

    /**
     * Hold a picture or a video before a camera.
     * @param {string} device - the camera
     * @param {string} kind - `picture` or `video`
     * @param {File} file - the file
     * @returns {Promise<void>} fails when the browser cannot open it: the camera then sees what it saw before
     */
    async setFile (device, kind, file) {
        const url = URL.createObjectURL(file);
        let element = null;
        try {
            element = await openFile(kind, url);
        } catch (error) {
            URL.revokeObjectURL(url);
            throw error;
        }
        this.dropFile(device);
        this.files.set(device, {element, kind, url});
        this.play(this.rate);
        this.changed();
    }

    /**
     * @param {string} device - the camera
     * @param {string} kind - `picture` or `video`
     * @returns {boolean} whether such a file is held before it
     */
    hasFile (device, kind) {
        const file = this.files.get(device);
        return Boolean(file && file.kind === kind);
    }

    dropFile (device) {
        const old = this.files.get(device);
        if (!old) return;
        if (old.kind === 'video') old.element.pause();
        URL.revokeObjectURL(old.url);
        this.files.delete(device);
    }

    /**
     * Videos go on with the program.
     * @param {number} rate - simulated seconds per real one, 0 while no program runs or it is paused
     */
    play (rate) {
        this.rate = rate;
        this.files.forEach(({element, kind}) => {
            if (kind !== 'video') return;
            if (rate === 0) {
                element.pause();
                return;
            }
            element.playbackRate = Number.isFinite(rate) ? Math.min(FASTEST, Math.max(SLOWEST, rate)) : 1;
            // a pause that follows at once ends the promise
            Promise.resolve(element.play()).catch(() => {});
        });
    }

    /**
     * Switch the computer's camera on.
     * @returns {Promise<string>} of `LiveCamera.open`
     */
    openLive () {
        const camera = new LiveCamera();
        const opened = camera.open();
        this.live = {camera, opened};
        return opened;
    }

    closeLive () {
        if (this.live) this.live.camera.close();
        this.live = null;
        this.changed();
    }

    /** The 3D world, drawn beside the page; null where the browser cannot. */
    openScene () {
        if (!this.scene) {
            this.scene = import(/* webpackChunkName: "simulation-3d" */ './world-scene')
                .then(({default: WorldScene}) => new WorldScene(document.createElement('canvas'), this.changed))
                .catch(() => null);
        }
        return this.scene;
    }

    /**
     * Draw what a camera sees.
     * @param {CanvasRenderingContext2D} context - its canvas has the size the picture is to have
     * @param {string} device - the camera
     * @param {{source: string, view: object}} state - the camera's
     * @param {{states: object, now: number, world: ?object, drawn: object}} seen - what the simulator shows
     * @returns {Promise<boolean>} whether there was something to see; else the canvas is black
     */
    async paint (context, device, {source, view}, seen) {
        const {canvas} = context;
        const drawWhole = (element, isWhole) => {
            const of = sizeOf(element);
            const shape = middleOf(view, canvas);
            const scale = canvas.width / shape.width;
            context.fillStyle = BESIDE;
            context.fillRect(0, 0, canvas.width, canvas.height);
            // the whole picture is held into the view, a camera fills it
            const fit = (isWhole ? Math.min : Math.max)(view.width / of.width, view.height / of.height) * scale;
            const [width, height] = [of.width * fit, of.height * fit];
            context.drawImage(element, (canvas.width - width) / 2, (canvas.height - height) / 2, width, height);
            return true;
        };
        if (source === 'world') {
            const scene = await this.openScene();
            if (scene && this.world && this.drawWorld(context, scene, device, view, seen)) return true;
        } else if (source === 'live') {
            const {live} = this;
            if (live && await live.opened === 'on' && live === this.live) return drawWhole(live.camera.video, false);
        } else {
            const file = this.files.get(device);
            if (file && file.kind === source) return drawWhole(file.element, true);
        }
        context.fillStyle = '#000000';
        context.fillRect(0, 0, canvas.width, canvas.height);
        return false;
    }

    drawWorld (context, scene, device, view, seen) {
        const {canvas} = context;
        const {assembly, moduleOf} = this.world;
        const poses = posesAt(assembly, moduleOf, seen);
        const eye = eyeAt(device, assembly, moduleOf, poses);
        if (!eye) return false;
        if (!this.world.isDrawn) {
            this.world.isDrawn = true;
            scene.setItems(sceneItems(assembly, moduleOf));
            scene.setRoom(assembly.light);
        }
        scene.setLines(seen.drawn);
        scene.show(poses, seen.states, seen.now, seen.world);
        context.drawImage(scene.photograph(eye, angleOfPart(view, canvas), canvas.width, canvas.height), 0, 0);
        return true;
    }

    /**
     * Take the picture a program wants.
     * @param {string} device - the camera
     * @param {{wanted: {id: number, width: number, height: number}}} state - the camera's
     * @param {object} seen - as for `paint`
     * @param {function(object): void} onFrame - gets the picture, and before that signs that it still comes
     */
    async take (device, state, seen, onFrame) {
        const {id, width, height} = state.wanted;
        const comes = setInterval(() => onFrame({id}), PATIENCE);
        try {
            const canvas = document.createElement('canvas');
            Object.assign(canvas, {width, height});
            const context = canvas.getContext('2d', {willReadFrequently: true});
            await this.paint(context, device, state, seen);
            onFrame({id, pixels: shortColours(context.getImageData(0, 0, width, height).data)});
        } finally {
            clearInterval(comes);
        }
    }

    /** Let everything go. */
    close () {
        this.closeLive();
        [...this.files.keys()].forEach(device => this.dropFile(device));
        const {scene} = this;
        this.scene = null;
        if (this.world) this.world.isDrawn = false;
        if (scene) scene.then(drawn => drawn && drawn.dispose());
    }
}

export default CameraEyes;
