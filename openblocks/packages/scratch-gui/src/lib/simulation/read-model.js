/**
 * OpenBlock / MakerBlocks: makes a model of the simulated world out of a 3D file that the person chose
 * (docs/design-simulation.md): its size, what it is for the physics and the sensors, and the way its animation goes.
 */
import {AnimationMixer, Box3, Color, Matrix4, Quaternion, SRGBColorSpace, Vector2, Vector3} from 'three';
import {MODEL_FILES, PATH_RATE, outlineOf} from '@makerblocks/simulator';

import openModel, {ModelError} from './model-file';

const MOST_BYTES = 6e6;
const MOST_TRIANGLES = 2e5;
/** Millimetres: a model smaller than the first or larger than the last comes in with the middle one as longest side. */
const FITTING = [5, 100, 500];
/** A glTF file counts in metres, an .stl in millimetres. */
const METRE = 1000;
const MOST_SECONDS = 60;
const MOST_MOVERS = 32;
/** Points along the longer side of a texture when its colours are looked up. */
const TEXTURE = 256;

const round = (n, digits) => Number(n.toFixed(digits));

/** Looks up the colour of a texture at a place, 0 to 1 each. */
const lookUp = texture => {
    const {image} = texture;
    if (!image || !image.width) return null;
    const scale = Math.min(1, TEXTURE / Math.max(image.width, image.height));
    const canvas = document.createElement('canvas');
    canvas.width = Math.max(1, Math.round(image.width * scale));
    canvas.height = Math.max(1, Math.round(image.height * scale));
    const {width, height} = canvas;
    const context = canvas.getContext('2d', {willReadFrequently: true});
    context.drawImage(image, 0, 0, width, height);
    const {data} = context.getImageData(0, 0, width, height);
    const color = new Color();
    return at => {
        texture.transformUv(at);
        const [x, y] = [Math.min(width - 1, Math.floor(at.x * width)), Math.min(height - 1, Math.floor(at.y * height))];
        const i = ((Math.max(0, y) * width) + Math.max(0, x)) * 4;
        return color.setRGB(data[i] / 255, data[i + 1] / 255, data[i + 2] / 255, SRGBColorSpace);
    };
};

/**
 * The triangles of a mesh with their colours, as `Drawn` of @makerblocks/simulator.
 * @param {object} mesh - three.js's
 * @param {Matrix4} matrix - from the mesh to the model, in millimetres
 * @param {Map<object, function>} textures - those looked at already
 * @returns {{points: Array<number>, corners: Array<number>, colors: Array<number>}} them
 */
const trianglesOf = (mesh, matrix, textures) => {
    const {geometry, material} = mesh;
    const {position, uv, color: painted} = geometry.attributes;
    const points = [];
    const at = new Vector3();
    for (let i = 0; i < position.count; i++) {
        const {x, y, z} = mesh.getVertexPosition(i, at).applyMatrix4(matrix);
        points.push(x, y, z);
    }
    const corners = geometry.index ? Array.from(geometry.index.array) :
        Array.from({length: position.count}, (_, i) => i);
    const materials = [material].flat();
    const groups = Array.isArray(material) ? geometry.groups : [{start: 0, count: Infinity, materialIndex: 0}];
    const [colors, place, vertex, mixed, shown] = [[], new Vector2(), new Color(), new Color(), {}];
    for (let i = 0; i + 2 < corners.length; i += 3) {
        const group = groups.find(({start, count}) => i >= start && i < start + count) || groups[0];
        const {color, map, vertexColors} = materials[group.materialIndex] || materials[0];
        if (map && !textures.has(map)) textures.set(map, lookUp(map));
        const look = map && uv ? textures.get(map) : null;
        mixed.setRGB(0, 0, 0);
        // the colour at each corner, a little inside the triangle
        for (let k = 0; k < 3; k++) {
            const weights = [0, 1, 2].map(n => (n === k ? 0.6 : 0.2));
            const own = vertex.setRGB(1, 1, 1);
            if (look) {
                const mean = attribute => weights.reduce((sum, w, n) => sum + (w * attribute(corners[i + n])), 0);
                own.copy(look(place.set(mean(n => uv.getX(n)), mean(n => uv.getY(n)))));
            }
            if (color) own.multiply(color);
            if (vertexColors && painted) {
                own.r *= painted.getX(corners[i + k]);
                own.g *= painted.getY(corners[i + k]);
                own.b *= painted.getZ(corners[i + k]);
            }
            mixed.add(own);
        }
        mixed.multiplyScalar(1 / 3).getRGB(shown, SRGBColorSpace);
        colors.push(shown.r * 255, shown.g * 255, shown.b * 255);
    }
    return {points, corners, colors};
};

/** A file as a data URL of its kind; the browser may not know what kind that is. */
const urlOf = (type, blob) => new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(`data:${type};base64,${reader.result.slice(reader.result.indexOf(',') + 1)}`);
    reader.onerror = () => reject(reader.error);
    reader.readAsDataURL(blob);
});

/** The places of each mesh while the first animation goes on: mesh -> matrices; none for what stands still. */
const waysOf = (object, clips, meshes) => {
    const [clip] = clips;
    if (!clip || !(clip.duration > 0)) return new Map();
    const count = Math.max(2, Math.round(Math.min(MOST_SECONDS, clip.duration) * PATH_RATE));
    const mixer = new AnimationMixer(object);
    mixer.clipAction(clip).play();
    const ways = new Map(meshes.map(mesh => [mesh, []]));
    for (let n = 0; n < count; n++) {
        mixer.setTime(clip.duration * n / count);
        object.updateMatrixWorld(true);
        ways.forEach((way, mesh) => way.push(mesh.matrixWorld.clone()));
    }
    mixer.setTime(0);
    object.updateMatrixWorld(true);
    ways.forEach((way, mesh) => {
        const largest = Math.max(...way[0].elements.map(Math.abs));
        const isStill = way.every(({elements}) =>
            elements.every((n, i) => Math.abs(n - way[0].elements[i]) < largest * 1e-4));
        if (isStill) ways.delete(mesh);
    });
    return ways;
};

/** A way as `Mover` of @makerblocks/simulator has it: from where the thing is at first, in the model's millimetres. */
const pathOf = (way, toWorld) => {
    const [from, back] = [way[0].clone().invert(), toWorld.clone().invert()];
    const [place, turn, scale] = [new Vector3(), new Quaternion(), new Vector3()];
    return way.flatMap(matrix => {
        toWorld.clone().multiply(matrix)
            .multiply(from)
            .multiply(back)
            .decompose(place, turn, scale);
        return [...place.toArray().map(n => round(n, 2)), ...turn.toArray().map(n => round(n, 5))];
    });
};

/**
 * Read a 3D file.
 * @param {File} file - it: .glb, .gltf or .stl
 * @returns {Promise<object>} a `Model` of @makerblocks/simulator
 * @throws {ModelError} that says why it cannot be used
 */
const readModel = async file => {
    const [, name, ending = ''] = /^(.*?)(\.[^.]*)?$/.exec(file.name);
    const type = Object.keys(MODEL_FILES).find(key => MODEL_FILES[key] === ending.toLowerCase());
    if (!type) throw new ModelError('unreadable');
    if (file.size > MOST_BYTES) throw new ModelError('large');
    const {object, clips} = await openModel(type, await file.arrayBuffer());
    object.updateMatrixWorld(true);
    const meshes = [];
    object.traverseVisible(node => {
        if (node.isMesh && node.geometry.attributes.position) meshes.push(node);
    });
    const count = meshes.reduce((sum, {geometry: {index, attributes}}) =>
        sum + ((index || attributes.position).count / 3), 0);
    if (count > MOST_TRIANGLES) throw new ModelError('large');
    const ways = waysOf(object, clips, meshes);
    const room = new Box3();
    const corner = new Vector3();
    meshes.forEach(mesh => {
        for (let i = 0; i < mesh.geometry.attributes.position.count; i++) {
            room.expandByPoint(mesh.getVertexPosition(i, corner).applyMatrix4(mesh.matrixWorld));
        }
    });
    const sides = room.getSize(new Vector3());
    const longest = Math.max(...sides.toArray());
    if (!(longest > 0 && Number.isFinite(longest))) throw new ModelError('empty');
    const isPlain = MODEL_FILES[type] === '.stl';
    const [least, usual, most] = FITTING;
    const own = longest * (isPlain ? 1 : METRE);
    const scale = own < least || own > most ? usual / longest : own / longest;
    const middle = room.getCenter(new Vector3()).multiplyScalar(-scale);
    const shift = [middle.x, -room.min.y * scale, middle.z];
    const toWorld = new Matrix4().makeScale(scale, scale, scale)
        .setPosition(...shift);
    const textures = new Map();
    const still = [];
    const moving = new Map();
    meshes.forEach(mesh => {
        const drawn = trianglesOf(mesh, toWorld.clone().multiply(mesh.matrixWorld), textures);
        if (!ways.has(mesh)) {
            still.push(drawn);
            return;
        }
        // what goes the same way is one thing
        const path = pathOf(ways.get(mesh), toWorld);
        const key = path.join();
        if (!moving.has(key)) moving.set(key, {path, drawn: []});
        moving.get(key).drawn.push(drawn);
    });
    const lumps = outlineOf(still);
    const movers = [...moving.values()].map(({path, drawn}) => ({lumps: outlineOf(drawn), path}))
        .filter(mover => mover.lumps.length)
        .slice(0, MOST_MOVERS);
    if (!lumps.length && !movers.length) throw new ModelError('empty');
    return Object.assign({
        name: name.slice(0, 40) || '3D',
        file: await urlOf(type, file),
        size: sides.toArray().map(n => round(n * scale, 3)),
        scale,
        shift,
        lumps
    }, movers.length ? {movers} : {}, isPlain ? {isPlain} : {});
};

export {readModel as default};
