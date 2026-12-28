/**
 * MakerBlocks: save some of the project's My Blocks as a project of their own (docs/design-my-blocks-archive.md): an
 * .sb3 with the sprites that define them, their definitions, the My Blocks these use, the comments on them and the
 * variables, lists and messages they name. It is the project as it would be saved, with everything else left out.
 */
const JSZip = require('jszip');
const {parsePartReference} = require('@makerblocks/boards');

const StringUtil = require('../util/string-util');
const sb3 = require('./sb3');
const {listMyBlocks, projectSources, variableFieldsIn, withUsed} = require('./my-blocks');

/** The empty picture of Scratch's default backdrop: every sprite needs a costume, and none of the project's comes. */
const EMPTY_SVG = `<svg version="1.1" width="2" height="2" viewBox="-1 -1 2 2" xmlns="http://www.w3.org/2000/svg" ${
    ''}xmlns:xlink="http://www.w3.org/1999/xlink">\n  <!-- Exported by Scratch - http://scratch.mit.edu/ -->\n</svg>`;
const EMPTY_COSTUME = {
    name: 'costume1',
    bitmapResolution: 1,
    dataFormat: 'svg',
    assetId: 'cd21514d0531fdffb22204e0ec5ed84a',
    md5ext: 'cd21514d0531fdffb22204e0ec5ed84a.svg',
    rotationCenterX: 0,
    rotationCenterY: 0
};

/** Where the first script of a sprite is put. */
const ORIGIN = 40;

const filterObject = (object, keep) => Object.fromEntries(Object.entries(object || {}).filter(keep));

/**
 * One sprite of the saved project with nothing but the chosen blocks.
 * @param {object} target - the sprite as the project saves it
 * @param {Array.<object>} blocks - the runtime's blocks to keep
 * @param {Set.<string>} variableIds - the variables, lists and messages to keep
 * @returns {object} the sprite
 */
const trimTarget = (target, blocks, variableIds) => {
    const [serialized] = sb3.serializeBlocks(Object.fromEntries(blocks.map(block => [block.id, block])));
    const comments = filterObject(target.comments, ([, comment]) => comment.blockId &&
        Object.prototype.hasOwnProperty.call(serialized, comment.blockId));
    // Definitions far out on the sprite's workspace would open out of sight.
    const scripts = Object.values(serialized).filter(block => block.topLevel);
    const left = Math.min(...scripts.map(block => block.x)) - ORIGIN;
    const top = Math.min(...scripts.map(block => block.y)) - ORIGIN;
    scripts.forEach(block => {
        block.x -= left;
        block.y -= top;
    });
    Object.values(comments).forEach(comment => {
        if (typeof comment.x === 'number') comment.x -= left;
        if (typeof comment.y === 'number') comment.y -= top;
    });
    const kept = ([id]) => variableIds.has(id);
    return Object.assign({}, target, {
        blocks: serialized,
        comments,
        variables: filterObject(target.variables, kept),
        lists: filterObject(target.lists, kept),
        broadcasts: filterObject(target.broadcasts, kept),
        costumes: [EMPTY_COSTUME],
        currentCostume: 0,
        sounds: []
    });
};

/**
 * What the project remembers beside its sprites, as far as the chosen blocks need it: the block packs they come from,
 * and the wiring diagram when one of them names a part of it.
 * @param {?object} section - the project's `makerblocks`
 * @param {Array.<object>} blocks - the chosen blocks
 * @param {?string} deviceId - the project's board
 * @returns {object} the section to save
 */
const trimSection = (section, blocks, deviceId) => {
    const {packs, wiring, ...rest} = section;
    delete rest.kit;
    delete rest.settings;
    const usedPacks = (packs || []).filter(pack => pack.categories.some(category =>
        blocks.some(block => block.opcode.startsWith(`${deviceId}_${category.id}_`))));
    if (usedPacks.length) rest.packs = usedPacks;
    const namesPart = blocks.some(block => Object.values(block.fields)
        .some(field => typeof field.value === 'string' && parsePartReference(field.value)));
    if (wiring && namesPart) rest.wiring = wiring;
    return rest;
};

/**
 * The project that holds the chosen My Blocks and what they need.
 * @param {Runtime} runtime - the runtime
 * @param {Array.<string>} ids - the ids of the My Blocks (`listMyBlocks`)
 * @returns {object} the project's JSON
 */
const myBlocksProject = (runtime, ids) => {
    const sources = projectSources(runtime);
    const entries = withUsed(listMyBlocks(sources, runtime), ids);
    const blocks = entries.flatMap(entry => entry.blocks);
    const variableIds = new Set(variableFieldsIn(blocks).map(({field}) => field.id));
    const extensions = new Set(blocks.map(block => sb3.getExtensionIdForOpcode(block.opcode)));

    const project = sb3.serialize(runtime);
    project.targets = project.targets
        .map((target, index) => ({
            target,
            blocks: entries.filter(entry => entry.sourceId === sources[index].id).flatMap(entry => entry.blocks)
        }))
        .filter(({target, blocks: own}) => target.isStage || own.length)
        .map(({target, blocks: own}) => trimTarget(target, own, variableIds));
    project.monitors = [];
    project.extensions = project.extensions.filter(id => extensions.has(id));
    if (project.makerblocks) {
        project.makerblocks = trimSection(project.makerblocks, blocks, project.device.deviceId);
    }
    return project;
};

/**
 * Save some of the project's My Blocks, and those they use, as an .sb3.
 * @param {Runtime} runtime - the runtime
 * @param {Array.<string>} ids - the ids of the My Blocks (`listMyBlocks`)
 * @param {string} [type] - what JSZip makes: a `blob`, or a `uint8array`
 * @returns {Promise<Blob|Uint8Array>} the file
 */
const exportMyBlocks = (runtime, ids, type = 'blob') => {
    const zip = new JSZip();
    zip.file('project.json', StringUtil.stringify(myBlocksProject(runtime, ids)));
    zip.file(EMPTY_COSTUME.md5ext, EMPTY_SVG);
    return zip.generateAsync({type, mimeType: 'application/x.scratch.sb3', compression: 'DEFLATE'});
};

module.exports = {exportMyBlocks, myBlocksProject};
