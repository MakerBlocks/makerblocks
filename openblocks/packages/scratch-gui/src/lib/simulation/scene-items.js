/**
 * OpenBlock / MakerBlocks: the things of the simulated world as a WorldScene (./world-scene.js) draws them, and where
 * they are (docs/design-simulation.md).
 */
import {
    MATERIALS, deckUnder, insideOf, isTile, posesOf, printsOf, readShapeUse, readThingUse, shownOn, turned, within
} from '@makerblocks/simulator';

import {driveOf} from './drives';

const nothing = {};

/** The servo that works the jaws of an item, if it has any and sits on one with the right place. */
const driverOf = ({place}, module) => (
    module.jaws && 'to' in place && (module.spots[place.by] || nothing).isDrive ? place.to : null
);

/**
 * @param {object} assembly - `Assembly` of @makerblocks/simulator
 * @param {function(string): ?object} moduleOf - the module of an id
 * @returns {Array<object>} what `WorldScene.setItems` takes
 */
const sceneItems = (assembly, moduleOf) => assembly.items.flatMap(item => {
    const {id, use, material, brightness} = item;
    const module = moduleOf(use);
    if (!module) return [];
    const {model} = readThingUse(use) || nothing;
    const {kind} = readShapeUse(use) || nothing;
    const isLineTile = isTile(kind);
    const picture = kind === 'mat' || kind === 'picture' ? shownOn(item) : null;
    const [from, key] = picture ? picture.split('.') : [];
    return [{
        id,
        use,
        // of a tile only the walls: the rest is its picture
        color: isLineTile ? (item.colors || nothing).wall : item.color || (MATERIALS[material] || nothing).color,
        material,
        module,
        brightness,
        picture,
        prints: isLineTile ? printsOf(item) : null,
        under: isLineTile ? deckUnder(use, item.place.at[1]) : null,
        ownPicture: from === 'own' ? (assembly.pictures || nothing)[key] : null,
        video: from === 'video' ? (assembly.videos || nothing)[key] : null,
        isPiece: id.includes('+'),
        drivenBy: driverOf(item, module),
        model: model ? assembly.models[model] : null
    }];
});

/**
 * @param {object} assembly - `Assembly` of @makerblocks/simulator
 * @param {function(string): ?object} moduleOf - the module of an id
 * @param {{states: object, now: number, world: ?object}} seen - what the devices show, the simulated time, and where
 *   everything got to when a program moved it
 * @returns {Map<string, object>} item id -> pose
 */
const posesAt = (assembly, moduleOf, {states, now, world}) => {
    const poses = posesOf(assembly, moduleOf, (item, spot) => driveOf(states[item] || nothing, spot, now));
    if (world) Object.entries(world.poses).forEach(([id, pose]) => poses.set(id, pose));
    return poses;
};

/**
 * Where a camera is and looks.
 * @param {string} device - its device id: an item's, or `<item>/<path>` for one that is built into it
 * @param {object} assembly - `Assembly` of @makerblocks/simulator
 * @param {function(string): ?object} moduleOf - the module of an id
 * @param {Map<string, object>} poses - of `posesAt`
 * @returns {?{at: Array<number>, way: Array<number>, up: Array<number>}} in the world; null when it is not there
 */
const eyeAt = (device, assembly, moduleOf, poses) => {
    const [item, ...path] = device.split('/');
    const {use} = assembly.items.find(({id}) => id === item) || nothing;
    const outer = use && moduleOf(use);
    if (!outer) return null;
    const inner = path.length ? insideOf(outer).find(inside => inside.path === path.join('/')) :
        {module: outer, pose: null};
    const eye = inner && Object.values(inner.module.spots).find(({kind}) => kind === 'eye');
    if (!eye) return null;
    const pose = inner.pose ? within(poses.get(item), inner.pose) : poses.get(item);
    return {
        at: within(pose, {at: eye.at, turn: pose.turn}).at,
        way: turned(pose.turn, eye.axis),
        up: turned(pose.turn, [0, 1, 0])
    };
};

export {eyeAt, posesAt, sceneItems};
