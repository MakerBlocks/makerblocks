/**
 * OpenBlock / MakerBlocks: draws the look of a module of the simulator (docs/design-simulation.md) with three.js: its
 * parts in as few pieces as there are colours and finishes, and everything that is printed on it on one picture.
 */
import {
    BufferGeometry, CanvasTexture, Float32BufferAttribute, Group, Matrix4, Mesh, MeshStandardMaterial, Quaternion,
    SRGBColorSpace, Vector3
} from 'three';
import {mergeGeometries} from 'three/examples/jsm/utils/BufferGeometryUtils.js';

import {geometryOf} from './body-geometry';

/** What the finishes of @makerblocks/simulator are here; `shine` is how strongly the room is mirrored. */
const FINISHES = {
    matt: {roughness: 0.65, metalness: 0.05, shine: 0},
    satin: {roughness: 0.55, metalness: 0, shine: 0.15},
    gloss: {roughness: 0.28, metalness: 0, shine: 0.3},
    metal: {roughness: 0.34, metalness: 1, shine: 0.62},
    glass: {roughness: 0.05, metalness: 0, shine: 0.8, opacity: 0.35}
};

/** The picture's pixels for a millimetre, and its largest width. */
const FINE = 40;
const WIDEST = 2048;
/** A capital letter is this much of the size of its font. */
const CAPITAL = 0.72;
const font = height => `600 ${height * FINE / CAPITAL}px Arial, Helvetica, sans-serif`;

const matrixOf = ({at, turn}) =>
    new Matrix4().compose(new Vector3(...at), new Quaternion(...turn), new Vector3(1, 1, 1));

/** Something printed as a piece of the picture: how large it is in pixels, and how it is drawn there. */
const printOf = (part, context) => {
    if (part.grille) {
        const [width, step] = part.grille.map(n => n * FINE);
        return {
            width,
            height: width,
            draw: () => {
                context.beginPath();
                context.arc(width / 2, width / 2, width / 2, 0, 2 * Math.PI);
                context.clip();
                context.strokeStyle = part.color;
                context.lineWidth = step * 0.36;
                context.beginPath();
                for (let at = (width / 2) % step; at < width; at += step) {
                    context.moveTo(at, 0);
                    context.lineTo(at, width);
                    context.moveTo(0, at);
                    context.lineTo(width, at);
                }
                context.stroke();
            }
        };
    }
    context.font = font(part.height);
    // room for what hangs below the line, the same above it, so that the capitals are in the middle
    const height = part.height * FINE * 1.8;
    return {
        width: context.measureText(part.print).width + (0.2 * FINE),
        height,
        draw: () => {
            context.font = font(part.height);
            context.fillStyle = part.color;
            context.textBaseline = 'alphabetic';
            context.fillText(part.print, 0.1 * FINE, (height + (part.height * FINE)) / 2);
        }
    };
};

/** All prints of a look on one picture, each on its own small face. */
const printsOf = parts => {
    const canvas = document.createElement('canvas');
    const context = canvas.getContext('2d');
    const room = {x: 0, y: 0, row: 0, width: 0};
    const pieces = parts.map(part => {
        const print = printOf(part, context);
        const [width, height] = [print.width, print.height].map(n => Math.ceil(n) + 4);
        if (room.x + width > WIDEST) Object.assign(room, {x: 0, y: room.y + room.row, row: 0});
        const place = {x: room.x + 2, y: room.y + 2};
        room.x += width;
        room.row = Math.max(room.row, height);
        room.width = Math.max(room.width, room.x);
        return {part, print, place};
    });
    canvas.width = room.width;
    canvas.height = room.y + room.row;
    const [positions, normals, places] = [[], [], []];
    pieces.forEach(({part, print, place}) => {
        context.save();
        context.translate(place.x, place.y);
        print.draw();
        context.restore();
        const matrix = matrixOf(part);
        const facing = new Vector3(0, 1, 0).transformDirection(matrix);
        [[0, 1], [1, 1], [1, 0], [0, 1], [1, 0], [0, 0]].forEach(([right, down]) => {
            const [x, z] = [(right - 0.5) * print.width / FINE, (down - 0.5) * print.height / FINE];
            positions.push(...new Vector3(x, 0, z).applyMatrix4(matrix));
            normals.push(...facing);
            places.push((place.x + (right * print.width)) / canvas.width,
                1 - ((place.y + (down * print.height)) / canvas.height));
        });
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(positions, 3));
    geometry.setAttribute('normal', new Float32BufferAttribute(normals, 3));
    geometry.setAttribute('uv', new Float32BufferAttribute(places, 2));
    const map = new CanvasTexture(canvas);
    map.colorSpace = SRGBColorSpace;
    map.anisotropy = 8;
    const mesh = new Mesh(geometry, new MeshStandardMaterial({
        map, roughness: 0.7, transparent: true, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2
    }));
    mesh.receiveShadow = true;
    return mesh;
};

/**
 * @param {Array<object>} parts - the `LookPart`s of @makerblocks/simulator
 * @param {Texture} mirrored - what shiny surfaces mirror
 * @returns {Group} them; the materials that mirror have `userData.shine`, how strongly in a room with the usual light
 */
const lookOf = (parts, mirrored) => {
    const group = new Group();
    const alike = new Map();
    const printed = [];
    parts.forEach(part => {
        if (part.print || part.grille) {
            printed.push(part);
            return;
        }
        const own = geometryOf(part);
        const geometry = own.index ? own.toNonIndexed() : own;
        if (geometry !== own) own.dispose();
        geometry.deleteAttribute('uv');
        geometry.applyMatrix4(matrixOf(part));
        const paint = `${part.finish} ${part.color}`;
        if (!alike.has(paint)) alike.set(paint, {color: part.color, finish: FINISHES[part.finish], geometries: []});
        alike.get(paint).geometries.push(geometry);
    });
    alike.forEach(({color, finish, geometries}) => {
        const {shine, opacity = 1, roughness, metalness} = finish;
        const material = new MeshStandardMaterial({color, roughness, metalness, opacity, transparent: opacity < 1});
        if (shine) {
            Object.assign(material, {envMap: mirrored, envMapIntensity: shine});
            material.userData.shine = shine;
        }
        const mesh = new Mesh(mergeGeometries(geometries), material);
        geometries.forEach(geometry => geometry.dispose());
        mesh.castShadow = opacity === 1;
        mesh.receiveShadow = true;
        group.add(mesh);
    });
    if (printed.length) group.add(printsOf(printed));
    return group;
};

export {lookOf};
