/**
 * OpenBlock / MakerBlocks: the 3D view of the Simulation tab, drawn with three.js (docs/design-simulation.md). It draws
 * what it is given (items, poses, device states) and says what is under a point of the canvas; it decides nothing.
 * One unit is a millimetre: x to the right, y up, z to the front. Loaded as a chunk of its own.
 */
import {
    AnimationMixer, Box3, BoxGeometry, BufferGeometry, CanvasTexture, CircleGeometry, Color, CylinderGeometry,
    DirectionalLight, DoubleSide, EdgesGeometry, Float32BufferAttribute, GridHelper, Group, HemisphereLight,
    InstancedMesh, LineBasicMaterial, LineSegments, Matrix4, Mesh, MeshBasicMaterial, MeshLambertMaterial,
    MeshStandardMaterial, NearestFilter, PCFSoftShadowMap, PMREMGenerator, PerspectiveCamera, Plane, PlaneGeometry,
    PointLight, Quaternion, Raycaster, RingGeometry, SRGBColorSpace, Scene, SphereGeometry, SpotLight, TextureLoader,
    Vector2, Vector3, VideoTexture, WebGLRenderer
} from 'three';
import {OrbitControls} from 'three/examples/jsm/controls/OrbitControls.js';
import {RoomEnvironment} from 'three/examples/jsm/environments/RoomEnvironment.js';
import {clone as cloneModel} from 'three/examples/jsm/utils/SkeletonUtils.js';
import {
    HORN, LAMP_LIGHT, LIT, MATERIALS, MODULES, PATH_RATE, ROOM_LIGHT, around, drawPicture, facing,
    innerDevice, jointsOf, placeOf, readShapeUse, ridersOf, standing
} from '@makerblocks/simulator';

import {faceGeometry, geometryOf} from './body-geometry';
import {frameOf, paintColours} from './colour-screen';
import {isOn, isPressed} from './controls';
import {angleOf, driveOf} from './drives';
import {lookOf} from './look-mesh';
import {openModelUrl} from './model-file';
import {openVideo, playVideo} from './pictures';

const BACKGROUND = '#e5ecf6';
const FREE_MARK = '#0fa573';
const CHOSEN_MARK = '#855CD6';
const SEEN = 1 / 2.2;

/** The lamps at full strength, so that they look right beside the light of the room: three.js counts in mm here. */
const LAMPS = {bulb: 4e4, spotlight: 4e5};
/** So many lamps cast shadows: each costs the graphics chip a drawing of its own. */
const MOST_SHADOWS = 2;
/** The sun and the sky of a room with the usual light. */
const SUN = 2.2;
const SKY = 1.9;
/** Where the sun stands, seen from what it shines on. */
const SUNWARD = new Vector3(-0.5, 1.4, 0.7);
/** The light on the table in a room with the usual light, as three.js counts it. */
const ON_TABLE = (SUN * SUNWARD.y / SUNWARD.length()) + SKY;
/** What is nearer than this share of the way to what is looked at is not drawn. */
const NEAREST = 0.05;
/** How far before a camera in the world is what it is probably turned to, in millimetres. */
const PHOTOGRAPHED = 300;
/** The frame around a picture that stands, in millimetres. */
const FRAME = 4;
/** Millimetres between the camera and what it looks at: a course of tiles may be three metres long. */
const FARTHEST = 8000;
/** The edge of a tile, seen beside the next one. */
const EDGE = '#c3ccd8';
/** So far a video may be from the simulated time, in seconds. */
const LATE = 0.5;
/** The width of a pen's line, in millimetres. */
const PEN = 3;

/** The room around everything when nothing is there yet. */
const LEAST_ROOM = 60;

const placeAt = (object, pose) => {
    object.position.fromArray(pose.at);
    object.quaternion.fromArray(pose.turn);
};

/** A group whose z axis is the spot's axis and whose y axis is up, or to the back. */
const spotGroup = spot => {
    const group = new Group();
    placeAt(group, {at: spot.at, turn: facing(spot.axis || [0, 1, 0])});
    return group;
};

const solid = (geometry, color) => {
    const mesh = new Mesh(geometry, new MeshStandardMaterial({color, roughness: 0.65, metalness: 0.05}));
    mesh.castShadow = true;
    mesh.receiveShadow = true;
    return mesh;
};

const meshOf = (body, color = body.color) => {
    const mesh = solid(geometryOf(body), color);
    placeAt(mesh, placeOf(body));
    return mesh;
};

/** A place that is only marked: its floor and its edges, brighter while something is in it. */
const zoneOf = ([width, height, depth], color) => {
    const group = new Group();
    const floor = new Mesh(new PlaneGeometry(width, depth),
        new MeshBasicMaterial({color, transparent: true, opacity: 0.35, side: DoubleSide, depthWrite: false}));
    floor.rotation.x = -Math.PI / 2;
    floor.position.y = 0.15;
    const box = new BoxGeometry(width, height, depth);
    const edges = new LineSegments(new EdgesGeometry(box), new LineBasicMaterial({color}));
    box.dispose();
    edges.position.y = height / 2;
    edges.raycast = () => {};
    group.add(floor, edges);
    group.userData.light = isIn => {
        floor.material.opacity = isIn ? 0.8 : 0.35;
    };
    return group;
};

/** The light a lamp of the world gives. */
const lampOf = (kind, spot, color, strength) => {
    const intensity = LAMPS[kind] * strength;
    const light = kind === 'bulb' ? new PointLight(color, intensity) :
        new SpotLight(color, intensity, 0, 22 * Math.PI / 180, 0.35);
    light.position.fromArray(spot.at);
    light.shadow.mapSize.set(512, 512);
    light.shadow.bias = -0.002;
    light.shadow.camera.near = 20;
    light.shadow.camera.far = 2000;
    if (light.target) {
        light.target.position.fromArray(spot.at).addScaledVector(new Vector3(...spot.axis), 100);
        return [light, light.target];
    }
    return [light];
};

/** Points as three.js shows them on a surface. */
const textureOf = ({data, height, width}) => {
    const canvas = document.createElement('canvas');
    Object.assign(canvas, {width, height});
    canvas.getContext('2d').putImageData(new ImageData(data, width, height), 0, 0);
    return new CanvasTexture(canvas);
};

/** A flat picture, its middle at the origin and its front to the front. */
const sheetOf = (width, depth, texture) => {
    texture.colorSpace = SRGBColorSpace;
    texture.anisotropy = 8;
    const print = new Mesh(new PlaneGeometry(width, depth), new MeshStandardMaterial({map: texture, roughness: 0.9}));
    print.receiveShadow = true;
    return print;
};

/** Something flat that lies on something else: from far away the camera cannot tell which one is higher. */
const isLying = material => Object.assign(material, {
    polygonOffset: true, polygonOffsetFactor: -4, polygonOffsetUnits: -40
});

/**
 * A picture so wide and high, its middle at the origin and its front to the front; null for none. An own one comes a
 * moment later, and `onLook` draws again.
 */
const printOf = (width, depth, picture, ownPicture, onLook) => {
    let texture;
    if (ownPicture) {
        texture = new TextureLoader().load(ownPicture, onLook);
    } else {
        const drawn = drawPicture(picture, width, depth);
        if (!drawn) return null;
        texture = textureOf(drawn);
    }
    return sheetOf(width, depth, texture);
};

/** A pen's line on the floor as flat strips. */
const lineOf = (points, color) => {
    const corners = points.slice(1).flatMap((to, i) => {
        const from = points[i];
        if (!from || !to) return [];
        const [x, z] = [to[0] - from[0], to[2] - from[2]];
        const far = Math.hypot(x, z) || 1;
        const [sideways, along] = [[-z, x], [x, z]].map(way => way.map(n => n / far * PEN / 2));
        // a little longer than the way, so that no gaps show in a bend
        const [a, b, c, d] = [[from, -1, -1], [from, 1, -1], [to, -1, 1], [to, 1, 1]].map(([at, s, l]) => [
            at[0] + (sideways[0] * s) + (along[0] * l), 0.6, at[2] + (sideways[1] * s) + (along[1] * l)]);
        return [a, b, c, c, b, d].flat();
    });
    const geometry = new BufferGeometry();
    geometry.setAttribute('position', new Float32BufferAttribute(corners, 3));
    const line = new Mesh(geometry, new MeshBasicMaterial({color, side: DoubleSide}));
    line.frustumCulled = false;
    return line;
};

/** Dark discs at the anchors of a building piece: its holes. */
const holesOf = module => {
    const anchors = jointsOf(module).filter(({spot}) => spot.kind === 'anchor');
    const holes = new InstancedMesh(new CircleGeometry(2.4, 20), new MeshBasicMaterial({color: '#2b2f3a'}),
        anchors.length);
    anchors.forEach(({at, axis}, i) => {
        const matrix = new Matrix4().compose(
            new Vector3(...at).addScaledVector(new Vector3(...axis), 0.05),
            new Quaternion(...facing(axis)), new Vector3(1, 1, 1)
        );
        holes.setMatrixAt(i, matrix);
    });
    return holes;
};

/** One light of a module: a bright ball with a glow around it. */
class Light {
    constructor (group) {
        this.ball = new Mesh(new SphereGeometry(1.7, 16, 12), new MeshBasicMaterial({transparent: true}));
        this.glow = new Mesh(new SphereGeometry(4.5, 16, 12),
            new MeshBasicMaterial({transparent: true, depthWrite: false}));
        group.add(this.ball, this.glow);
    }
    show (color, strength) {
        this.ball.visible = strength > 0;
        this.glow.visible = strength > 0;
        [this.ball, this.glow].forEach(mesh => mesh.material.color.setRGB(...color, SRGBColorSpace));
        this.ball.material.opacity = strength;
        this.glow.material.opacity = 0.3 * strength;
    }
}

/** How far a hand moves from one end of a stick's way to the other, in millimetres. */
const STICK = 30;

/** The round cap of a button that says nothing of its own, not pressed: 0.7 mm more of it are to be seen. */
const capOf = width => [{
    cylinder: [width, 1.4], at: [0, 0, 0.7], turn: standing([0, 0, 1]), round: 0.2, color: '#1d1e22', finish: 'matt'
}];

/**
 * The spots of a module that show what its device does.
 * @param {object} module - the module
 * @param {Group} group - the module's group, which gets what is drawn
 * @param {function(Array<object>): Group} draw - draws a look
 * @param {object} arms - gets the group that turns with its spindle: `spindle`
 * @returns {Array<function(object, number, ?object): void>} what to call with the device's state, the time, and how far
 *   its spindle got
 */
const drawSpots = (module, group, draw, arms) => Object.values(module.spots).flatMap(spot => {
    if (spot.kind === 'light') {
        const count = (module.behaviour && module.behaviour.settings.count) || 1;
        const step = new Vector3(...(spot.step || [0, 0, 0]));
        const lights = Array.from({length: count}, (_, i) => {
            const place = new Group();
            place.position.fromArray(spot.at).addScaledVector(step, i);
            // the ball of a usual one is 3.4 mm wide
            if (spot.size) place.scale.setScalar(spot.size[0] / 3.4);
            group.add(place);
            return new Light(place);
        });
        const own = Object.values(new Color(spot.color || LIT).getRGB({r: 0, g: 0, b: 0}, SRGBColorSpace));
        return [state => lights.forEach((light, i) => {
            const rgb = state.colours && state.colours[i];
            // a WS2812 at 20 of 255 is well visible
            if (rgb) light.show(rgb.map(c => Math.pow(c / 255, SEEN)), rgb.some(c => c > 0) ? 1 : 0);
            else light.show(own, Math.pow(state.brightness || 0, SEEN));
        })];
    }
    if (spot.kind === 'button') {
        const place = spotGroup(spot);
        const cap = draw(spot.cap || capOf(spot.size[0]));
        const paints = cap.children.map(({material}) => ({material, color: material.color.clone()}));
        const {travel = 0.7} = spot;
        // larger than the cap: a finger's target
        const target = new Mesh(new BoxGeometry(spot.size[0] + 4, spot.size[1] + 4, 2), new MeshBasicMaterial());
        target.visible = false;
        Object.assign(target.userData, {spot: spot.kind, place: spot});
        place.add(cap, target);
        group.add(place);
        return [state => {
            const isHeld = isPressed(state, spot);
            cap.position.z = isHeld ? -travel : 0;
            paints.forEach(({material, color}) => material.color.set(isHeld ? CHOSEN_MARK : color));
        }];
    }
    if (spot.kind === 'lever' || (spot.kind === 'knob' && spot.slide)) {
        const place = spotGroup(spot);
        const cap = draw(spot.cap);
        const room = new Box3().setFromObject(cap);
        // a little larger than what is seen
        const [wide, high, deep] = room.getSize(new Vector3()).toArray();
        const target = new Mesh(new BoxGeometry(wide + 0.8, high + 0.8, deep + 0.8), new MeshBasicMaterial());
        target.position.copy(room.getCenter(new Vector3()));
        target.visible = false;
        Object.assign(target.userData, {spot: spot.kind, place: spot});
        place.add(cap, target);
        group.add(place);
        const [from, way] = [spot.at, spot.slide || [0, 0, 0]].map(at => new Vector3(...at));
        return [state => {
            const share = spot.kind === 'lever' ? Number(isOn(state, spot)) : (state.position ?? 0.5);
            place.position.copy(from).addScaledVector(way, share);
            cap.rotation.y = (spot.tilt || 0) * ((share * 2) - 1) * Math.PI / 180;
        }];
    }
    if (spot.kind === 'stick') {
        const place = spotGroup(spot);
        const cap = draw(spot.cap);
        const room = new Box3().setFromObject(cap);
        const [wide, high, deep] = room.getSize(new Vector3()).toArray();
        const target = new Mesh(new BoxGeometry(wide, high, deep), new MeshBasicMaterial());
        target.position.copy(room.getCenter(new Vector3()));
        target.visible = false;
        // the way of its top from one end to the other
        Object.assign(target.userData, {spot: spot.kind, place: spot, size: [STICK, STICK]});
        place.add(cap, target);
        group.add(place);
        return [state => {
            const {x = 0.5, y = 0.5, pressed} = state;
            const most = spot.tilt * Math.PI / 180;
            cap.rotation.set(((y * 2) - 1) * most, ((x * 2) - 1) * most, 0);
            cap.position.z = pressed ? -(spot.travel || 0) : 0;
        }];
    }
    if (spot.kind === 'surface') {
        if (!module.behaviour) return [];
        // a display whose picture has a size of its own gets it with the picture
        const {width = 1, height = 1} = module.behaviour.settings;
        const canvas = document.createElement('canvas');
        canvas.width = width;
        canvas.height = height;
        const context = canvas.getContext('2d');
        const texture = new CanvasTexture(canvas);
        texture.magFilter = NearestFilter;
        texture.colorSpace = SRGBColorSpace;
        // between lamps that sit on a board the board is seen
        const transparent = module.behaviour.is === 'lamp-grid';
        const screen = new Mesh(faceGeometry(spot.size, spot.corner),
            new MeshBasicMaterial({map: texture, transparent}));
        const place = spotGroup(spot);
        place.add(screen);
        group.add(place);
        const frame = frameOf(spot);
        const sheet = frame ? solid(new BoxGeometry(1, 1, frame.thick), frame.color) : null;
        if (sheet) {
            // `at` is the middle of an edge of the picture, and the sheet lies under it
            sheet.position.z = -(frame.thick / 2) - 0.05;
            place.add(sheet);
        }
        let shown = null;
        return [state => {
            screen.visible = Boolean(state.on && (state.pixels || state.picture));
            if (sheet) sheet.visible = Boolean(state.millimetres);
            if (state === shown) return;
            if (sheet && state.millimetres) {
                const [wide, high] = state.millimetres;
                screen.scale.set(wide / spot.size[0], high / spot.size[1], 1);
                sheet.scale.set(wide + (2 * frame.edge), high + (2 * frame.edge), 1);
                [screen, sheet].forEach(({position}) => {
                    if (frame.isBeside) position.x = wide / 2;
                    else position.y = high / 2;
                });
            }
            if (!screen.visible) return;
            shown = state;
            if (state.picture) {
                if (canvas.width !== state.width || canvas.height !== state.height) {
                    Object.assign(canvas, {width: state.width, height: state.height});
                    texture.dispose();
                }
                const image = context.createImageData(state.width, state.height);
                paintColours(image.data, state);
                context.putImageData(image, 0, 0);
                texture.needsUpdate = true;
                return;
            }
            const image = context.createImageData(width, height);
            const strength = 0.45 + (0.55 * ((state.contrast || 0) / 255));
            for (let i = 0; i < width * height; i++) {
                const [x, y] = [i % width, Math.floor(i / width)];
                const bit = state.pixels[((y >> 3) * width) + x] & (1 << (y & 7));
                const lit = Boolean(bit) !== (state.inverted === true);
                image.data.set(lit ? [191 * strength, 233 * strength, 255 * strength, 255] : [13, 17, 23, 255], i * 4);
            }
            context.putImageData(image, 0, 0);
            texture.needsUpdate = true;
        }];
    }
    if (spot.kind === 'touch') {
        const place = spotGroup(spot);
        const target = new Mesh(faceGeometry(spot.size, spot.corner), new MeshBasicMaterial());
        target.visible = false;
        Object.assign(target.userData, {spot: spot.kind, size: spot.size});
        // where the finger is, seen through what else is drawn there
        const finger = new Mesh(new CircleGeometry(Math.min(...spot.size) / 14, 24),
            new MeshBasicMaterial({color: '#ffffff', depthTest: false, opacity: 0.5, transparent: true}));
        finger.renderOrder = 1;
        finger.visible = false;
        // it is under the hand, not something to take hold of
        finger.raycast = () => {};
        place.add(target, finger);
        group.add(place);
        return [state => {
            finger.visible = Array.isArray(state.touch);
            if (!finger.visible) return;
            finger.position.set((state.touch[0] - 0.5) * spot.size[0], (0.5 - state.touch[1]) * spot.size[1], 0.2);
        }];
    }
    if (spot.kind === 'knob' || spot.kind === 'spindle') {
        const place = spotGroup(spot);
        const turning = new Group();
        place.add(turning);
        group.add(place);
        if (spot.kind === 'knob') {
            const mark = spot.cap ? draw(spot.cap) : solid(new BoxGeometry(1, 2.4, 0.6), '#575E75');
            if (!spot.cap) mark.position.set(0, 1.5, 0.1);
            const wide = spot.size ? spot.size[0] / 2 : 5;
            const target = new Mesh(new CylinderGeometry(wide, wide, 17, 16), new MeshBasicMaterial());
            target.rotation.x = Math.PI / 2;
            target.position.z = -7;
            target.visible = false;
            Object.assign(target.userData, {spot: spot.kind, place: spot});
            turning.add(mark);
            place.add(target);
        } else {
            turning.add(...(spot.armLook ? [draw(spot.armLook)] : (spot.arm || HORN).map(body => meshOf(body))));
            if (!spot.endOf && !spot.gearedTo) arms.spindle = turning;
        }
        return [(state, now, got) => {
            turning.rotation.z = driveOf(state, spot, now, got) * Math.PI / 180;
        }];
    }
    return [];
});

const dispose = object => object.traverse(node => {
    if (node.geometry) node.geometry.dispose();
    if (node.material) {
        if (node.material.map) node.material.map.dispose();
        node.material.dispose();
    }
    if (node.isInstancedMesh || node.isLight) node.dispose();
});

/** Where a thing in the picture is looked at to tell how much of it is seen: shares of its width and height. */
const GRID = [0.1, 0.3, 0.5, 0.7, 0.9].flatMap(up => [0.1, 0.3, 0.5, 0.7, 0.9].map(across => [across, up]));

/** What belongs to one drawing of an own model; its shapes and pictures are those of the file, for all of them. */
const paintsOf = object => {
    const paints = new Set();
    object.traverse(({material}) => [material || []].flat().forEach(paint => paints.add(paint)));
    return paints;
};

class WorldScene {
    /**
     * @param {HTMLCanvasElement} canvas - what to draw on
     * @param {function(): void} onLook - the camera moved: draw again
     * @throws {Error} where the browser has no WebGL
     */
    constructor (canvas, onLook) {
        this.canvas = canvas;
        this.renderer = new WebGLRenderer({canvas, antialias: true});
        this.renderer.shadowMap.enabled = true;
        this.renderer.shadowMap.type = PCFSoftShadowMap;
        this.scene = new Scene();
        this.scene.background = new Color(BACKGROUND);
        this.camera = new PerspectiveCamera(40, 1, 2, FARTHEST * 2);
        this.camera.position.set(30, 250, 200);
        this.controls = new OrbitControls(this.camera, canvas);
        this.controls.enableDamping = false;
        this.controls.minDistance = 30;
        this.controls.maxDistance = FARTHEST;
        // not below the floor
        this.controls.maxPolarAngle = Math.PI * 0.495;
        this.controls.addEventListener('change', onLook);
        this.sun = new DirectionalLight('#ffffff', 2.2);
        this.sun.castShadow = true;
        this.sun.shadow.mapSize.set(2048, 2048);
        this.sun.shadow.bias = -0.0005;
        this.sun.shadow.normalBias = 0.4;
        // it looks like the background where nothing shades it and no lamp shines on it, so it has no edge
        const table = new Mesh(new PlaneGeometry(8000, 8000), new MeshLambertMaterial({
            color: new Color(BACKGROUND).multiplyScalar(Math.PI / ON_TABLE)
        }));
        table.rotation.x = -Math.PI / 2;
        table.position.y = -0.5;
        table.receiveShadow = true;
        const fine = new GridHelper(1000, 100, '#c3cfe0', '#d6dfec');
        const coarse = new GridHelper(1000, 10, '#a9b8ce', '#b5c3d6');
        fine.position.y = -0.3;
        coarse.position.y = -0.2;
        this.sky = new HemisphereLight('#ffffff', '#b9c4d6', SKY);
        this.grids = [fine, coarse];
        this.scene.add(this.sky, this.sun, this.sun.target, table, fine, coarse);
        this.onLook = onLook;
        /** item id -> `{key, module, group, shown: [{device, show}], drawing}`, the drawing of an own model */
        this.items = new Map();
        /** the file of an own model -> it, opened */
        this.models = new Map();
        this.marks = new Group();
        this.scene.add(this.marks);
        /** What sensors look along, and the lines of the pens. */
        this.beams = new Group();
        this.scene.add(this.beams);
        this.lines = new Map();
        this.raycaster = new Raycaster();
        this.frame = null;
        /** How fast videos play. */
        this.rate = 0;
        /** How light the room is, 1 at first. */
        this.share = 1;
        this.room = null;
    }

    /**
     * Which things there are. One that was there and looks the same is kept.
     * @param {Array<{id: string, use: string, color: ?string, material: ?string, module: object, isPiece: boolean,
     *   drivenBy: ?string, brightness: ?number, picture: ?string, ownPicture: ?string, model: ?object}>} items - the
     *   things; `drivenBy` is the servo that works the jaws of one, `ownPicture` the data URL of a mat's own picture,
     *   `model` the own 3D model that it is
     */
    setItems (items) {
        const left = new Set(this.items.keys());
        items.forEach(item => {
            const {id, use, color, material, module, isPiece, drivenBy, brightness = LAMP_LIGHT} = item;
            left.delete(id);
            const {picture, prints, ownPicture, under, video, model} = item;
            const key = JSON.stringify([use, color, material, drivenBy, brightness, picture, ownPicture, video,
                under && under.length ? under : null]);
            const old = this.items.get(id);
            // a tile that looks the same has the same pictures
            const isSame = old && old.key === key && old.module === module && (!prints ||
                prints.every((print, i) => print.picture === old.prints[i].picture));
            if (isSame) return;
            if (old) this.remove(id);
            const group = new Group();
            group.userData.item = id;
            group.userData.use = use;
            const shown = [];
            this.build(group, module, id, color, shown);
            if (isPiece && !module.isLoose) group.add(holesOf(module));
            const {kind} = readShapeUse(use) || {};
            if (kind === 'goal') group.add(zoneOf(module.size, color || '#0fa573'));
            if (prints) this.drawTile(group, module, prints, under);
            if (kind === 'mat') {
                const print = printOf(module.size[0], module.size[2], picture, ownPicture, this.onLook);
                if (print) {
                    print.rotation.x = -Math.PI / 2;
                    print.position.y = 0.45;
                    isLying(print.material);
                    group.add(print);
                }
            }
            if (kind === 'picture' && !video) {
                const [width, height, depth] = module.size;
                const print = printOf(width - (2 * FRAME), height - (2 * FRAME), picture, ownPicture, this.onLook);
                if (print) {
                    print.position.set(0, height / 2, (depth / 2) + 0.3);
                    group.add(print);
                }
            }
            if (kind in LAMPS) {
                const [glass] = group.children;
                glass.material.emissive.copy(glass.material.color);
                glass.material.emissiveIntensity = brightness / 100;
                glass.castShadow = false;
                group.add(...lampOf(kind, module.spots.light, glass.material.color, brightness / 100));
            }
            if (material && MATERIALS[material].isClear) {
                group.children.filter(child => child.isMesh).forEach(mesh => {
                    Object.assign(mesh.material, {transparent: true, opacity: 0.4});
                    mesh.castShadow = false;
                });
            }
            (module.jaws || []).forEach(({axis, travel, shape}) => {
                const jaw = new Group();
                const way = new Vector3(...axis).normalize();
                jaw.add(...shape.map(body => meshOf(body)));
                group.add(jaw);
                shown.push({
                    device: drivenBy,
                    show: (state, now, got) => jaw.position.copy(way)
                        .multiplyScalar(travel * angleOf(state, got, now) / 180)
                });
            });
            this.scene.add(group);
            this.items.set(id, {key, module, group, shown, drawing: null, prints});
            if (video) this.drawVideo(id, video);
            if (model) this.drawModel(id, model, model.isPlain ? group.children[0].material.color : null);
        });
        left.forEach(id => this.remove(id));
        const files = new Set(items.map(({model}) => model && model.file));
        this.models.forEach((opened, file) => {
            if (files.has(file)) return;
            this.models.delete(file);
            opened.then(({object}) => dispose(object), () => {});
        });
        [...this.items.values()].flatMap(({group}) => group.children.filter(child => child.isLight))
            .forEach((light, i) => {
                light.castShadow = i < MOST_SHADOWS;
            });
    }

    /**
     * What a tile shows from above: on the floor, over a ramp, and on a bridge.
     * @param {object} group - the tile's
     * @param {object} module - `Module` of @makerblocks/simulator
     * @param {Array<object>} prints - its pictures, `Print` of @makerblocks/simulator
     * @param {Array<object>} under - the bodies that carry it above the floor
     */
    drawTile (group, module, prints, under) {
        const [side] = module.size;
        under.forEach(body => group.add(meshOf(body)));
        prints.forEach(({above, picture, rise}) => {
            const long = Math.hypot(side, rise);
            const sheet = sheetOf(side, long, textureOf(picture));
            // the edge of a tile shows beside its neighbour
            sheet.scale.set(1 - (1 / side), 1 - (1 / side), 1);
            sheet.rotation.x = Math.atan2(rise, side) - (Math.PI / 2);
            sheet.position.y = above + (rise / 2) + 0.45;
            isLying(sheet.material);
            group.add(sheet);
        });
        const [{above: low, rise: slope}] = prints;
        if (!low && !slope && !under.length) group.add(meshOf({box: [side, 0.4, side], at: [0, 0.2, 0], color: EDGE}));
    }

    /**
     * Draw an own model as its file has it, in the place of the simple bodies that stand for it until then.
     * @param {string} id - the item
     * @param {object} model - `Model` of @makerblocks/simulator
     * @param {?Color} color - for a model without colours
     */
    drawModel (id, model, color) {
        const {file, movers, scale, shift, size} = model;
        const item = this.items.get(id);
        const {group, module} = item;
        if (!this.models.has(file)) this.models.set(file, openModelUrl(file));
        this.models.get(file).then(({object, clips}) => {
            if (this.items.get(id) !== item) return;
            const by = Math.max(...module.size) / Math.max(...size);
            const drawing = new Group();
            const own = cloneModel(object);
            const isClear = group.children.some(({material}) => material && material.transparent);
            drawing.add(own);
            drawing.scale.setScalar(scale * by);
            drawing.position.fromArray(shift).multiplyScalar(by);
            own.traverse(node => {
                // lamps and cameras of the file are not ours
                if (node.isLight) node.visible = false;
                if (!node.isMesh) return;
                const paints = [node.material].flat().map(material => {
                    const paint = material.clone();
                    if (color) paint.color.copy(color);
                    if (isClear) Object.assign(paint, {transparent: true, opacity: 0.4});
                    return paint;
                });
                node.material = Array.isArray(node.material) ? paints : paints[0];
                node.castShadow = !isClear;
                node.receiveShadow = true;
                // what an animation moves is not where three.js thinks it is
                node.frustumCulled = false;
            });
            group.children.filter(child => child.isMesh).forEach(mesh => {
                mesh.removeFromParent();
                dispose(mesh);
            });
            group.add(drawing);
            item.drawing = drawing;
            if (movers && clips.length) {
                const [clip] = clips;
                const seconds = movers[0].path.length / 7 / PATH_RATE;
                const mixer = new AnimationMixer(own);
                mixer.clipAction(clip).play();
                item.animate = now => mixer.setTime((now / 1000 / seconds % 1) * clip.duration);
            }
            this.onLook();
            // the simple bodies stay where the browser cannot open it
        }, () => {});
    }

    /**
     * Show a video on a picture, once its first picture is there.
     * @param {string} id - the item
     * @param {string} url - the video
     */
    drawVideo (id, url) {
        const item = this.items.get(id);
        openVideo(url).then(video => {
            if (this.items.get(id) !== item) return;
            const [width, height, depth] = item.module.size;
            const texture = new VideoTexture(video);
            texture.colorSpace = SRGBColorSpace;
            // a screen has its own light
            const screen = new Mesh(new PlaneGeometry(width - (2 * FRAME), height - (2 * FRAME)),
                new MeshBasicMaterial({map: texture}));
            screen.position.set(0, height / 2, (depth / 2) + 0.3);
            item.group.add(screen);
            item.video = video;
            // also where the simulated time was set back, the picture that is there now is drawn
            video.onseeked = () => {
                texture.needsUpdate = true;
                this.onLook();
            };
            playVideo(video, this.rate);
            this.onLook();
            // the frame stays empty where the browser cannot play it
        }, () => {});
    }

    /**
     * Videos go on with the program.
     * @param {number} rate - simulated seconds per real one, 0 while no program runs or it is paused
     */
    play (rate) {
        this.rate = rate;
        this.items.forEach(({video}) => {
            if (video) playVideo(video, rate);
        });
    }

    /** Whether something moves by itself, as long as the time goes on. */
    get isAnimated () {
        return [...this.items.values()].some(({animate, video}) => animate || video);
    }

    /**
     * @param {number} [light] - the light of the room, 0 to 100; in the dark a little is left to see by
     */
    setRoom (light = ROOM_LIGHT) {
        const share = light / ROOM_LIGHT;
        this.share = share;
        this.setShine(this.scene);
        this.sun.intensity = SUN * share;
        this.sky.intensity = (SKY * share * 0.92) + (SKY * 0.08);
        const seen = ((this.sun.intensity * SUNWARD.y / SUNWARD.length()) + this.sky.intensity) / ON_TABLE;
        this.scene.background.set(BACKGROUND).multiplyScalar(seen);
        this.grids.forEach(({material}) => material.color.setScalar(Math.min(1, seen)));
    }

    /** What shiny surfaces mirror: a plain room, drawn once. */
    get mirrored () {
        if (!this.room) {
            const maker = new PMREMGenerator(this.renderer);
            const room = new RoomEnvironment();
            this.room = maker.fromScene(room, 0.04);
            room.dispose();
            maker.dispose();
        }
        return this.room.texture;
    }

    // What mirrors the room is as light as the room is.
    setShine (object) {
        object.traverse(({material}) => {
            if (material && material.userData && material.userData.shine) {
                material.envMapIntensity = material.userData.shine * ((this.share * 0.92) + 0.08);
            }
        });
    }

    /**
     * What the pens drew.
     * @param {object} drawn - pen id -> the points of its line, null where it was lifted
     */
    setLines (drawn) {
        this.lines.forEach(({mesh, points}, id) => {
            if (drawn[id] === points) return;
            mesh.removeFromParent();
            dispose(mesh);
            this.lines.delete(id);
        });
        Object.entries(drawn).forEach(([id, points]) => {
            if (this.lines.has(id) || !this.items.has(id)) return;
            const mesh = lineOf(points, this.items.get(id).group.children[0].material.color);
            this.scene.add(mesh);
            this.lines.set(id, {mesh, points});
        });
    }

    // From each sensor to what it met.
    showBeams (states) {
        const beams = Object.values(states).flatMap(({beam}) => (beam ? [beam] : []));
        while (this.beams.children.length > beams.length) {
            const last = this.beams.children[this.beams.children.length - 1];
            last.removeFromParent();
            dispose(last);
        }
        beams.forEach(([from, to], i) => {
            let line = this.beams.children[i];
            if (!line) {
                line = new Mesh(new CylinderGeometry(0.5, 0.5, 1, 8),
                    new MeshBasicMaterial({color: '#e0443a', transparent: true, opacity: 0.45, depthWrite: false}));
                this.beams.add(line);
            }
            const [a, b] = [from, to].map(at => new Vector3(...at));
            line.scale.y = Math.max(0.01, a.distanceTo(b));
            line.position.copy(a).add(b)
                .multiplyScalar(0.5);
            line.quaternion.setFromUnitVectors(new Vector3(0, 1, 0), b.sub(a).normalize());
        });
    }

    build (group, module, device, color, shown) {
        const own = module.shape.length ? module.shape[0].color : null;
        const draw = parts => {
            const look = lookOf(parts, this.mirrored);
            this.setShine(look);
            return look;
        };
        if (module.look) {
            group.add(draw(module.look));
        } else {
            const bodies = module.shape.concat((module.movers || []).flatMap(({shape}) => shape));
            bodies.forEach(body => {
                group.add(meshOf(body, color && !module.isPainted && body.color === own ? color : body.color));
            });
        }
        const arms = {};
        drawSpots(module, group, draw, arms).forEach(show => shown.push({device, show}));
        group.userData.device = device;
        const add = (parent, name, pose) => {
            const child = new Group();
            placeAt(child, pose);
            const inner = MODULES[module.modules[name].use];
            const {spindle} = this.build(child, inner, innerDevice(device, name), null, shown);
            parent.add(child);
            ridersOf(module, name).forEach(rider => add(spindle, rider.name, rider.pose));
        };
        Object.entries(module.modules).filter(([, inner]) => !inner.on)
            .forEach(([name, inner]) => add(group, name, inner));
        return arms;
    }

    remove (id) {
        const {drawing, group, video} = this.items.get(id);
        if (video) {
            video.onseeked = null;
            video.pause();
            video.removeAttribute('src');
        }
        if (drawing) {
            drawing.removeFromParent();
            paintsOf(drawing).forEach(paint => paint.dispose());
        }
        this.scene.remove(group);
        dispose(group);
        this.items.delete(id);
    }

    /**
     * Where everything is now, and what the devices show.
     * @param {Map<string, object>} poses - item id -> pose
     * @param {object} states - device id -> state
     * @param {number} now - the simulated time
     * @param {?object} [world] - how far the spindles got and what is in the goals, while things move by weight
     */
    show (poses, states, now, world = null) {
        this.items.forEach(({animate, group, shown, video}, id) => {
            const pose = poses.get(id);
            // some files do not say how long they are
            if (video && Number.isFinite(video.duration) && !video.seeking) {
                const at = now / 1000 % video.duration;
                const late = Math.abs(video.currentTime - at);
                // at its end it is near its start
                if (Math.min(late, video.duration - late) > LATE * Math.max(1, this.rate)) video.currentTime = at;
            }
            if (animate) animate(world ? now : 0);
            group.visible = Boolean(pose);
            if (pose) placeAt(group, pose);
            shown.forEach(({device, show}) => show(states[device] || {}, now, world ? world.turnings[device] : null));
            group.children.filter(({userData}) => userData.light)
                .forEach(({userData}) => userData.light(Boolean(world && Object.keys(world.goals[id] || {}).length)));
        });
        this.showBeams(world ? states : {});
    }

    /**
     * Rings at the places where something can be joined.
     * @param {Array<{at: Array<number>, axis: Array<number>, isChosen: boolean}>} marks - the places in the world
     */
    setMarks (marks) {
        dispose(this.marks);
        this.marks.clear();
        marks.forEach(({at, axis, isChosen, size = 1}) => {
            const ring = new Mesh(
                new RingGeometry(isChosen ? 2.4 : 1.6, isChosen ? 4.4 : 3, 24),
                new MeshBasicMaterial({
                    color: isChosen ? CHOSEN_MARK : FREE_MARK,
                    side: DoubleSide,
                    depthTest: !isChosen
                })
            );
            ring.scale.setScalar(size);
            placeAt(ring, {at: at.map((n, i) => n + (axis[i] * 0.25)), turn: facing(axis)});
            if (isChosen) ring.renderOrder = 1;
            this.marks.add(ring);
        });
    }

    /**
     * Draw the edges of a box around the selected item.
     * @param {?string} id - the item, or null for none
     */
    setSelected (id) {
        if (this.frame) {
            this.frame.removeFromParent();
            dispose(this.frame);
            this.frame = null;
        }
        const item = this.items.get(id);
        if (!item) return;
        const [width, height, depth] = item.module.size.map(n => n + 1.5);
        const box = new BoxGeometry(width, height, depth);
        this.frame = new LineSegments(new EdgesGeometry(box), new LineBasicMaterial({color: CHOSEN_MARK}));
        box.dispose();
        this.frame.position.y = item.module.size[1] / 2;
        this.frame.raycast = () => {};
        item.group.add(this.frame);
    }

    resize (width, height) {
        this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
        this.renderer.setSize(width, height, false);
        this.camera.aspect = width / Math.max(1, height);
        this.camera.updateProjectionMatrix();
    }

    aim (x, y) {
        const {width, height} = this.canvas.getBoundingClientRect();
        this.camera.updateMatrixWorld();
        this.raycaster.setFromCamera(new Vector2(((x / width) * 2) - 1, 1 - ((y / height) * 2)), this.camera);
        return this.raycaster;
    }

    /**
     * What is under a point of the canvas.
     * @param {number} x - pixels from its left edge
     * @param {number} y - pixels from its top edge
     * @param {Set<string>} [without] - items that are not looked at
     * @returns {?{item: string, use: string, device: string, spot: ?string, at: Array<number>}} the nearest thing: its
     *   module, the device it belongs to, 'button', 'knob', 'lever', 'stick' or 'touch' when it is one, its spot
     *   (`place`) and the `target` that was hit, and the place on the item in the item's own millimetres, and in the
     *   world
     */
    pick (x, y, without = new Set()) {
        const groups = this.groups(without);
        this.scene.updateMatrixWorld();
        // the target of a button is not visible, and is hit all the same
        const hits = this.aim(x, y).intersectObjects(groups, true)
            .filter(({object}) => object.visible || object.userData.spot);
        if (!hits.length) return null;
        // a button's cap and body are hit just behind its target
        const {object, point} = hits.find(hit => hit.object.userData.spot && hit.distance < hits[0].distance + 4) ||
            hits[0];
        let group = object;
        let device = null;
        while (!group.userData.item) {
            if (!device && group.userData.device) device = group.userData.device;
            group = group.parent;
        }
        return {
            item: group.userData.item,
            use: group.userData.use,
            device: device || group.userData.device,
            spot: object.userData.spot || null,
            place: object.userData.place || null,
            target: object,
            at: group.worldToLocal(point.clone()).toArray(),
            world: point.toArray()
        };
    }

    /**
     * Where a finger is on a touch panel, or a hand on the way of a stick.
     * @param {Mesh} target - the `target` of a pick
     * @param {number} x - pixels from the left edge of the canvas
     * @param {number} y - pixels from its top edge
     * @returns {?Array<number>} from 0 to 1 to the right and down, at its edge for a point beside it
     */
    touchOn (target, x, y) {
        const ray = this.aim(x, y).ray.clone()
            .applyMatrix4(target.matrixWorld.clone().invert());
        const at = ray.intersectPlane(new Plane(new Vector3(0, 0, 1), 0), new Vector3());
        if (!at) return null;
        const [width, height] = target.userData.size;
        return [0.5 + (at.x / width), 0.5 - (at.y / height)].map(n => Math.min(1, Math.max(0, n)));
    }

    groups (without) {
        return [...this.items].filter(([id]) => !without.has(id)).map(([, {group}]) => group);
    }

    /**
     * How high the things under a room reach: where something let go there comes to lie.
     * @param {Array<number>} least - the room's least x, y and z
     * @param {Array<number>} most - its most
     * @param {Set<string>} without - items that are not looked at
     * @param {number} [from] - nothing above this height counts
     * @returns {number} millimetres above the floor, 0 on the floor itself
     */
    topUnder (least, most, without, from = 5000) {
        const groups = this.groups(without).filter(({userData}) => !this.items.get(userData.item).module.isZone);
        const middle = least.map((n, i) => (n + most[i]) / 2);
        const reach = [0, 2].map(i => (most[i] - least[i]) * 0.45);
        this.scene.updateMatrixWorld();
        const heights = [[0, 0], [-1, -1], [1, -1], [1, 1], [-1, 1]].map(([x, z]) => {
            const start = new Vector3(middle[0] + (x * reach[0]), from, middle[2] + (z * reach[1]));
            this.raycaster.set(start, new Vector3(0, -1, 0));
            const hit = this.raycaster.intersectObjects(groups, true).find(({object}) => object.visible);
            return hit ? hit.point.y : 0;
        });
        return Math.max(0, ...heights);
    }

    /**
     * The place at a height that is under a point of the canvas.
     * @param {number} x - pixels from its left edge
     * @param {number} y - pixels from its top edge
     * @param {number} height - millimetres above the floor
     * @returns {?Array<number>} the place, or null above the horizon
     */
    placeUnder (x, y, height) {
        const place = this.aim(x, y).ray.intersectPlane(new Plane(new Vector3(0, 1, 0), -height), new Vector3());
        return place ? place.toArray() : null;
    }

    /**
     * Where a place of the world is on the canvas.
     * @param {Array<number>} at - the place
     * @param {Array<number>} axis - the way it faces
     * @returns {{x: number, y: number, away: number, isSeen: boolean}} pixels, its distance in millimetres, and whether
     *   it is in front of the camera and turned to it
     */
    onCanvas (at, axis) {
        const {width, height} = this.canvas.getBoundingClientRect();
        const place = new Vector3(...at);
        const look = this.camera.position.clone().sub(place);
        const away = look.length();
        const isTurned = look.dot(new Vector3(...axis)) > 0;
        this.camera.updateMatrixWorld();
        place.project(this.camera);
        return {x: (place.x + 1) * width / 2, y: (1 - place.y) * height / 2, away, isSeen: isTurned && place.z < 1};
    }

    /** The camera as lib/simulation/handles.js needs it. */
    get view () {
        const {width, height} = this.canvas.getBoundingClientRect();
        return {
            eye: this.camera.position.toArray(),
            size: {width, height},
            project: at => this.onCanvas(at, [0, 1, 0]),
            ray: (x, y) => {
                const {direction, origin} = this.aim(x, y).ray;
                return {from: origin.toArray(), way: direction.toArray()};
            }
        };
    }

    /**
     * Move the camera, keeping its direction, so that a room fills the canvas.
     * @param {Array<{least: Array<number>, most: Array<number>}>} rooms - what is to be seen
     * @param {number} [left] - how much of the canvas something covers at its left, in pixels
     */
    lookAt (rooms, left = 0) {
        const least = [0, 1, 2].map(i => Math.min(...rooms.map(room => room.least[i]), Infinity));
        const most = [0, 1, 2].map(i => Math.max(...rooms.map(room => room.most[i]), -Infinity));
        const middle = rooms.length ? new Vector3(...least.map((n, i) => (n + most[i]) / 2)) : new Vector3();
        const size = rooms.length ? Math.max(LEAST_ROOM, Math.hypot(...most.map((n, i) => n - least[i]))) : LEAST_ROOM;
        const {height, width} = this.view.size;
        const slope = Math.tan(this.camera.fov * Math.PI / 360);
        const half = slope * Math.min(1, (width - left) / height);
        const direction = this.camera.position.clone().sub(this.controls.target)
            .normalize();
        this.controls.target.copy(middle);
        const away = size * 0.5 / half;
        this.camera.position.copy(middle).addScaledVector(direction, away);
        // the middle of what is not covered is right of the canvas's own
        const aside = new Vector3(0, 1, 0).cross(direction)
            .normalize()
            .multiplyScalar(-left * away * slope / height);
        this.camera.position.add(aside);
        this.controls.target.add(aside);
        this.controls.update();
    }

    /**
     * Turn the camera around what it looks at, or go nearer.
     * @param {number} sideways - radians to the right
     * @param {number} up - radians
     * @param {number} [nearer] - the distance is multiplied by this
     */
    orbit (sideways, up, nearer = 1) {
        const offset = this.camera.position.clone().sub(this.controls.target)
            .applyQuaternion(new Quaternion(...around([0, 1, 0], sideways * 180 / Math.PI)))
            .multiplyScalar(nearer);
        const side = new Vector3(0, 1, 0).cross(offset)
            .normalize();
        offset.applyQuaternion(new Quaternion(...around(side.toArray(), -up * 180 / Math.PI)));
        // the controls keep it above the floor and in reach
        if (offset.clone().cross(new Vector3(0, 1, 0))
            .length() < 1) return;
        this.camera.position.copy(this.controls.target).add(offset);
        this.controls.update();
    }

    /**
     * How to turn the camera so that something that is pressed or touched is seen well: as little as that needs.
     * @param {string} device - what it belongs to
     * @returns {?Array<number>} radians to the right and up, as `orbit` takes them; null when it is seen well, or
     *   cannot be seen
     */
    turnTo (device) {
        this.scene.updateMatrixWorld();
        const spots = [];
        this.scene.traverse(object => {
            if (!object.userData.spot) return;
            let group = object;
            while (group && !group.userData.device) group = group.parent;
            if (group && group.userData.device === device) spots.push(new Box3().setFromObject(object));
        });
        if (!spots.length) return null;
        const {width, height} = this.canvas.getBoundingClientRect();
        const {x, y, z} = this.camera.position;
        /** How much of the picture a spot fills, as far as nothing stands before it. */
        const sizeOf = ({min, max}) => {
            const corners = Array.from({length: 8}, (_, i) => (
                new Vector3(i & 1 ? max.x : min.x, i & 2 ? max.y : min.y, i & 4 ? max.z : min.z).project(this.camera)));
            if (corners.some(at => at.z > 1 || Math.abs(at.x) > 0.95 || Math.abs(at.y) > 0.95)) return 0;
            const [left, right] = [Math.min, Math.max].map(end => end(...corners.map(at => at.x)));
            const [low, high] = [Math.min, Math.max].map(end => end(...corners.map(at => at.y)));
            const isOpen = (across, up) => {
                const hit = this.pick((left + (across * (right - left)) + 1) * width / 2,
                    (1 - low - (up * (high - low))) * height / 2);
                return Boolean(hit) && hit.device === device && hit.spot !== null;
            };
            // most ways see nothing of it: its middle tells
            if (!isOpen(0.5, 0.5)) return 0;
            const open = GRID.filter(([across, up]) => isOpen(across, up)).length;
            return (right - left) * (high - low) * open / GRID.length;
        };
        const {enabled} = this.controls;
        this.controls.enabled = false;
        const ways = [0, -0.25, 0.3, -0.5].flatMap(up => (
            Array.from({length: 24}, (_, i) => [(i - 11) * Math.PI / 12, up])))
            // around the board rather than above or below it
            .sort((a, b) => Math.hypot(a[0], 3 * a[1]) - Math.hypot(b[0], 3 * b[1]))
            .map(way => {
                this.orbit(...way);
                this.camera.updateMatrixWorld();
                const size = Math.max(...spots.map(sizeOf));
                this.camera.position.set(x, y, z);
                this.controls.update();
                return {way, size};
            });
        this.camera.updateMatrixWorld();
        this.controls.enabled = enabled;
        const most = Math.max(...ways.map(({size}) => size));
        // the first one is to stay
        const best = ways.findIndex(({size}) => size > 0 && size >= 0.75 * most);
        return best > 0 ? ways[best].way : null;
    }

    render () {
        const {target} = this.controls;
        const away = this.camera.position.distanceTo(target);
        // from afar a screen and the glass around it are hardly apart
        this.camera.near = Math.max(1, away * NEAREST);
        this.camera.updateProjectionMatrix();
        this.renderFrom(this.camera, target, away);
    }

    renderFrom (camera, target, away) {
        // the sun stands over what is looked at, so its shadow has as many points as it can
        const reach = Math.min(600, Math.max(120, away));
        this.sun.position.copy(target).addScaledVector(SUNWARD, reach);
        this.sun.target.position.copy(target);
        const {camera: shade} = this.sun.shadow;
        Object.assign(shade, {left: -reach, right: reach, top: reach, bottom: -reach, near: 1, far: 4 * reach});
        shade.updateProjectionMatrix();
        this.renderer.render(this.scene, camera);
    }

    /**
     * What a camera in the world sees; the canvas is this picture until the next one.
     * @param {{at: Array<number>, way: Array<number>, up: Array<number>}} eye - where it is and looks
     * @param {number} angle - what it sees from top to bottom, in degrees
     * @param {number} width - of the picture, in pixels
     * @param {number} height - of the picture, in pixels
     * @returns {HTMLCanvasElement} the picture, to be copied at once
     */
    photograph (eye, angle, width, height) {
        const camera = new PerspectiveCamera(angle, width / height, 1, 6000);
        camera.up.fromArray(eye.up);
        camera.position.fromArray(eye.at);
        const target = camera.position.clone().addScaledVector(new Vector3(...eye.way), PHOTOGRAPHED);
        camera.lookAt(target);
        this.renderer.setPixelRatio(1);
        if (this.canvas.width !== width || this.canvas.height !== height) this.renderer.setSize(width, height, false);
        this.beams.visible = false;
        this.renderFrom(camera, target, PHOTOGRAPHED);
        return this.canvas;
    }

    dispose () {
        this.setItems([]);
        this.controls.dispose();
        dispose(this.scene);
        if (this.room) this.room.dispose();
        this.renderer.dispose();
        this.renderer.forceContextLoss();
    }
}

/**
 * Where a joint of an item is, and the way it faces, in the world.
 * @param {object} pose - the item's pose
 * @param {{at: Array<number>, axis: Array<number>}} joint - the joint
 * @returns {{at: Array<number>, axis: Array<number>}} the same in the world
 */
const jointInWorld = ({at, turn}, joint) => {
    const rotation = new Quaternion(...turn);
    return {
        at: new Vector3(...joint.at).applyQuaternion(rotation)
            .add(new Vector3(...at))
            .toArray(),
        axis: new Vector3(...joint.axis).applyQuaternion(rotation)
            .toArray()
    };
};

export {WorldScene as default, jointInWorld};
