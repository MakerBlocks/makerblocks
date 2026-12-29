/**
 * OpenBlock / MakerBlocks: opens the files of the person's own 3D models for the simulated world
 * (docs/design-simulation.md) with three.js: .glb, .gltf in one file, and .stl. Nothing is fetched: a model that needs
 * other files is refused.
 */
import {Mesh, MeshStandardMaterial, Group} from 'three';
import {GLTFLoader} from 'three/examples/jsm/loaders/GLTFLoader.js';
import {STLLoader} from 'three/examples/jsm/loaders/STLLoader.js';
import {MODEL_FILES} from '@makerblocks/simulator';

/** The colour of a model whose file has none. */
const PLAIN = '#9aa9bd';
const GLB = 0x46546C67;
/** Extensions that need a decoder we do not have. */
const PACKED = /draco|meshopt|basisu/i;

/** Why a model cannot be used: `reason` is one of 'unreadable', 'outside', 'packed', 'large' and 'empty'. */
class ModelError extends Error {
    constructor (reason, cause) {
        super(`The model is ${reason}`, {cause});
        this.reason = reason;
    }
}

/** The description in a glTF file: a .gltf is it, a .glb begins with it. */
const describe = bytes => {
    const view = new DataView(bytes);
    const isBinary = bytes.byteLength > 20 && view.getUint32(0, true) === GLB;
    const length = isBinary ? Math.min(view.getUint32(12, true), bytes.byteLength - 20) : 0;
    return JSON.parse(new TextDecoder().decode(isBinary ? new Uint8Array(bytes, 20, length) : bytes));
};

const openGltf = async bytes => {
    const {buffers = [], images = [], extensionsRequired = []} = describe(bytes);
    if ([...buffers, ...images].some(({uri}) => uri && !uri.startsWith('data:'))) throw new ModelError('outside');
    if (extensionsRequired.some(name => PACKED.test(name))) throw new ModelError('packed');
    const {scene, animations} = await new GLTFLoader().parseAsync(bytes, '');
    return {object: scene, clips: animations};
};

const openStl = bytes => {
    const geometry = new STLLoader().parse(bytes);
    geometry.computeVertexNormals();
    const mesh = new Mesh(geometry, new MeshStandardMaterial({color: PLAIN, roughness: 0.65, metalness: 0.05}));
    // a printer's z is up
    mesh.rotation.x = -Math.PI / 2;
    const object = new Group();
    object.add(mesh);
    return {object, clips: []};
};

/**
 * Open a model.
 * @param {string} type - one of `MODEL_FILES`
 * @param {ArrayBuffer} bytes - the file
 * @returns {Promise<{object: object, clips: Array<object>}>} it as three.js has it, y up, in the file's own units, and
 *   its animations
 * @throws {ModelError} that says why it cannot be used
 */
const openModel = async (type, bytes) => {
    try {
        return await (MODEL_FILES[type] === '.stl' ? openStl(bytes) : openGltf(bytes));
    } catch (error) {
        throw error instanceof ModelError ? error : new ModelError('unreadable', error);
    }
};

/**
 * Open a model of a project.
 * @param {string} url - its file as a data URL
 * @returns {Promise<{object: object, clips: Array<object>}>} as `openModel`
 */
const openModelUrl = url => {
    const [head, text] = url.split(',');
    return openModel(head.replace(/^data:|;base64$/g, ''), Uint8Array.from(atob(text), c => c.charCodeAt(0)).buffer);
};

export {openModel as default, openModelUrl, ModelError, PLAIN};
