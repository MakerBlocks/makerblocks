/**
 * MakerBlocks: bring My Blocks from a project file (.sb3) or a sprite file (.sprite3) into a sprite
 * (docs/design-my-blocks-archive.md). The file is read, never run: `readArchive` lists what it holds and what each My
 * Block needs, `planImport` says what a choice brings in, and `prepareImport` loads the packs and extensions and makes
 * the blocks and variables, which the editor then puts on the workspace.
 */
const {boardOfOpcode, loadBundledPacks} = require('@makerblocks/boards');

const Blocks = require('../engine/blocks');
const Variable = require('../engine/variable');
const newBlockIds = require('../util/new-block-ids');
const uid = require('../util/uid');
const log = require('../util/log');
const {matchingBlocksOf, moveBlocks} = require('../devices/board-switch');
const {recordOf, recordedPacks} = require('../devices/pack-serialization');
const {upgradeProjectJSON, upgradeSpriteJSON} = require('../devices/project-upgrades');
const sb3 = require('./sb3');
const {definitionsIn, listAttribute, listMyBlocks, unique, variableFieldsIn} = require('./my-blocks');

/** A file that cannot be used, with a `code` the editor has words for: `not-a-project` or `scratch-2`. */
class ArchiveError extends Error {
    constructor (code, cause) {
        super(`My Blocks archive: ${code}${cause ? ` (${cause.message || JSON.stringify(cause)})` : ''}`);
        this.name = 'ArchiveError';
        this.code = code;
    }
}

const parse = (input, isSprite) => new Promise((resolve, reject) => {
    require('scratch-parser')(input, isSprite, (error, result) => (error ? reject(error) : resolve(result[0])));
});

/**
 * A sprite of the file as a source (see my-blocks.js).
 * @param {object} target - the sprite's JSON; its blocks are changed to the runtime's form
 * @param {number} index - its place in the file
 * @param {?object} stage - the stage's JSON, whose variables every sprite sees
 * @returns {object} the source
 */
const sourceOf = (target, index, stage) => {
    const variables = new Map();
    [stage, target].filter(Boolean).forEach(owner => {
        const isLocal = !owner.isStage;
        const add = (id, name, type, value) => variables.set(id, {id, name: String(name), type, value, isLocal});
        Object.entries(owner.variables || {}).forEach(([id, [name, value]]) =>
            add(id, name, Variable.SCALAR_TYPE, value));
        Object.entries(owner.lists || {}).forEach(([id, [name, value]]) => add(id, name, Variable.LIST_TYPE, value));
        Object.entries(owner.broadcasts || {}).forEach(([id, name]) =>
            add(id, name, Variable.BROADCAST_MESSAGE_TYPE, name));
    });
    return {
        id: String(index),
        name: target.name,
        isStage: Boolean(target.isStage),
        blocks: sb3.deserializeBlocks(target.blocks || {}),
        comments: new Map(Object.values(target.comments || {}).filter(comment => comment.blockId)
            .map(comment => [comment.blockId, comment])),
        variables
    };
};

/**
 * What a project needs before it can use some blocks of a file: each block's board, pack or extension, looked up in
 * this editor.
 */
class NeedsFinder {
    /**
     * @param {Runtime} runtime - the runtime
     * @param {ExtensionManager} extensionManager - the extension manager
     * @param {?string} fileDevice - the board the file was made for
     * @param {Array.<object>} records - the packs the file recorded
     */
    constructor (runtime, extensionManager, fileDevice, records) {
        this.runtime = runtime;
        this.extensionManager = extensionManager;
        this.fileDevice = fileDevice;
        this.records = records;
        const {deviceId} = runtime.getDevice();
        this.boards = runtime.boards.list();
        this.current = (deviceId && runtime.boards.get(runtime.analysisRealDeviceId(deviceId))) || null;
        this.matches = new Map();
        this.packStates = new Map();
    }

    /**
     * Which blocks of a board exist on the board in use.
     * @param {object} board - the board's registry entry
     * @returns {object} `matchingBlocksOf`
     */
    matchOf (board) {
        if (!this.matches.has(board.deviceId)) {
            this.matches.set(board.deviceId, matchingBlocksOf(board, this.current));
        }
        return this.matches.get(board.deviceId);
    }

    /**
     * The pack a category belongs to: one the file recorded, one of this project, or a bundled one (a sprite file
     * records no packs).
     * @param {string} categoryId - the category
     * @returns {?object} the pack's record
     */
    packOfCategory (categoryId) {
        const has = record => (record.categories || []).some(category => category && category.id === categoryId);
        return this.records.find(has) ||
            this.runtime.packs.list().map(recordOf)
                .find(has) ||
            loadBundledPacks().map(({pack, blocks}) => recordOf({
                id: pack.id, pack, blocks, url: null, hash: null
            }))
                .find(has) ||
            null;
    }

    /**
     * Whether a pack can be used now, asked once per pack.
     * @param {object} record - the pack's record
     * @returns {Promise<string>} `loaded`, `available` (it is loaded on import) or `missing` (its blocks come in grey)
     */
    packState (record) {
        if (!this.packStates.has(record.id)) this.packStates.set(record.id, this.findPackState(record));
        return this.packStates.get(record.id);
    }

    async findPackState (record) {
        const entry = this.runtime.packs.get(record.id);
        if (entry) return entry.placeholder ? 'missing' : 'loaded';
        const resolver = this.runtime.packResolver;
        if (!resolver) return 'missing';
        try {
            return (await resolver(record)) ? 'available' : 'missing';
        } catch (error) {
            log.warn(`Block pack ${record.id} could not be loaded:`, error);
            return 'missing';
        }
    }

    /**
     * What one block needs.
     * @param {string} opcode - the block's opcode
     * @returns {Promise<?object>} null for a block that is here already, else `{kind, id, name, …}`:
     * `extension`; `pack` with its `record` and `state`; `board` with `held` (whether the editor can keep the block)
     * and `pack` (the name of the pack that keeps it from being kept); `unknown` with `isBoard`
     */
    async needOf (opcode) {
        const deviceId = boardOfOpcode(opcode, this.boards.map(board => board.deviceId));
        if (!deviceId) {
            const id = sb3.getExtensionIdForOpcode(opcode);
            if (!id || this.extensionManager.isExtensionLoaded(id)) return null;
            if (this.extensionManager.isBuiltinExtension(id)) return {kind: 'extension', id, name: id};
            return {kind: 'unknown', id, name: id, isBoard: id === this.fileDevice};
        }
        const board = this.boards.find(entry => entry.deviceId === deviceId);
        const isCurrent = Boolean(this.current) && this.current.deviceId === deviceId;
        const categoryId = opcode.slice(deviceId.length + 1).split('_')[0];
        const need = {kind: 'board', id: deviceId, name: board.manifest.name, held: true, pack: null};
        if (board.blocks.categories.some(category => category.id === categoryId)) {
            return isCurrent || (this.current && this.matchOf(board).opcodes.has(opcode)) ? null : need;
        }
        const record = this.packOfCategory(categoryId);
        if (!record) return {kind: 'unknown', id: categoryId, name: categoryId, isBoard: false};
        const boards = record.boards || ['*'];
        if (!this.current || !(boards.includes('*') || boards.includes(this.current.id))) {
            return Object.assign(need, {held: false, pack: record.name || record.id});
        }
        const state = await this.packState(record);
        return state === 'loaded' ? null : {kind: 'pack', id: record.id, name: record.name || record.id, record, state};
    }

    /**
     * What some blocks need, each thing once.
     * @param {Array.<object>} blocks - the blocks
     * @returns {Promise<Array.<object>>} the needs
     */
    async needsOf (blocks) {
        const needs = new Map();
        for (const opcode of unique(blocks.map(block => block.opcode))) {
            const need = await this.needOf(opcode);
            if (!need) continue;
            const key = `${need.kind}:${need.id}`;
            const known = needs.get(key);
            if (!known || (known.held && need.held === false)) needs.set(key, need);
        }
        return Array.from(needs.values());
    }

    /**
     * Give blocks of another board the opcodes and pins of the board in use, where it has the same blocks; blocks of a
     * pack that serves both boards move too.
     * @param {object} blocks - id -> block, changed in place
     * @returns {Array.<string>} the pins this board does not have, by their name on the other board
     */
    moveToCurrentBoard (blocks) {
        if (!this.current) return [];
        const pins = [];
        this.boards.filter(board => board.deviceId !== this.current.deviceId).forEach(board => {
            const own = Object.values(blocks)
                .filter(block => boardOfOpcode(block.opcode, this.boards.map(entry => entry.deviceId)) ===
                    board.deviceId);
            if (!own.length) return;
            pins.push(...moveBlocks(blocks, board, this.current, this.matchOf(board)).pins.map(({pin}) => pin));
            const boardCategories = new Set(board.blocks.categories.map(category => category.id));
            own.filter(block => block.opcode.startsWith(`${board.deviceId}_`)).forEach(block => {
                const rest = block.opcode.slice(board.deviceId.length + 1);
                if (!boardCategories.has(rest.split('_')[0])) block.opcode = `${this.current.deviceId}_${rest}`;
            });
        });
        return unique(pins);
    }
}

const copyOf = value => JSON.parse(JSON.stringify(value));

/**
 * Read a project or sprite file and list its My Blocks.
 * @param {VirtualMachine} vm - the VM the My Blocks may go into
 * @param {ArrayBuffer|string} input - the file
 * @returns {Promise<object>} the archive: `entries`, those of `listMyBlocks` with, for each, `needs` (see
 * `NeedsFinder.needOf`), `pins` (pins of its board that this one does not have), `blocked` (it cannot be held) and
 * `fits` (nothing is missing for it), both counting the My Blocks it uses
 * @throws {ArchiveError} for a file that is not a Scratch 3 project or sprite
 */
const readArchive = async (vm, input) => {
    const {runtime} = vm;
    let project;
    try {
        project = await parse(input, false);
    } catch (projectError) {
        const sprite = await parse(input, true).catch(() => {
            throw new ArchiveError('not-a-project', projectError);
        });
        project = {projectVersion: sprite.projectVersion, sprite};
    }
    if (project.projectVersion !== 3) throw new ArchiveError('scratch-2');

    let targets;
    let fileDevice;
    if (project.sprite) {
        targets = [upgradeSpriteJSON(runtime, project.sprite).project];
        fileDevice = (targets[0].makerblocks && targets[0].makerblocks.deviceId) || null;
    } else {
        project = upgradeProjectJSON(runtime, project).project;
        targets = project.targets;
        fileDevice = (project.device && project.device.deviceId) || null;
    }
    const stage = targets.find(target => target.isStage) || null;
    const sources = targets.map((target, index) => sourceOf(target, index, stage));
    const finder = new NeedsFinder(runtime, vm.extensionManager, fileDevice, recordedPacks(project));

    const entries = [];
    for (const entry of listMyBlocks(sources, runtime)) {
        const needs = await finder.needsOf(entry.blocks);
        const pins = finder.moveToCurrentBoard(Object.fromEntries(copyOf(entry.blocks).map(b => [b.id, b])));
        entries.push(Object.assign(entry, {needs, pins}));
    }
    const byId = new Map(entries.map(entry => [entry.id, entry]));
    const some = (entry, test, seen = new Set()) => {
        if (seen.has(entry.id)) return false;
        seen.add(entry.id);
        return test(entry) || entry.calls.some(id => some(byId.get(id), test, seen));
    };
    const cannotHold = need => need.kind === 'unknown' || need.held === false;
    const lacks = need => need.kind === 'board' || need.kind === 'unknown' || need.state === 'missing';
    entries.forEach(entry => {
        entry.blocked = some(entry, ({needs}) => needs.some(cannotHold));
        entry.fits = !some(entry, ({needs}) => needs.some(lacks));
    });
    return {entries, sources, finder};
};

/**
 * A signature with a number, after its first words: `jump %s times` -> `jump 2 %s times`.
 * @param {string} proccode - the signature
 * @param {Set.<string>} taken - the signatures that are in use
 * @returns {string} the first such signature that is free
 */
const numberedSignature = (proccode, taken) => {
    const at = proccode.search(/(^|[^\\])%[nbs]/);
    const words = at < 0 ? proccode : proccode.slice(0, at + 1).replace(/%$/, '');
    const [head, tail] = words.trim() ? [words.trim(), proccode.slice(words.length).trim()] : [proccode.trim(), ''];
    let number = 2;
    const numbered = () => [head, number, tail].filter(Boolean).join(' ');
    while (taken.has(numbered())) number++;
    return numbered();
};

/**
 * What a choice of My Blocks brings into a sprite: the chosen ones and those they use.
 * @param {VirtualMachine} vm - the VM
 * @param {object} archive - `readArchive`
 * @param {Object.<string, string>} choices - entry id -> `add`, `replace` or `rename`. A My Block that is only used by
 * a chosen one needs no choice: it is added, or the sprite's own is used when it has one of that signature.
 * @returns {{here: Set.<string>, imported: Map.<string, object>, neededBy: Map.<string, Array.<string>>}} the
 * signatures the sprite has; the My Blocks that come in, entry id -> `{entry, proccode, replaces}` (its signature in
 * the sprite and whether it takes the place of the sprite's own); and for each My Block that others brought along or
 * use, the signatures of those
 */
const planImport = (vm, archive, choices) => {
    const here = new Set(definitionsIn(vm.editingTarget.blocks._blocks).keys());
    const byId = new Map(archive.entries.map(entry => [entry.id, entry]));
    const chosen = new Map();
    const neededBy = new Map();
    const visit = (entry, how) => {
        if (chosen.has(entry.id)) return;
        chosen.set(entry.id, how);
        entry.calls.map(id => byId.get(id)).forEach(used => {
            neededBy.set(used.id, (neededBy.get(used.id) || []).concat(entry.proccode));
            const choice = choices[used.id] || (here.has(used.proccode) ? null : 'add');
            if (choice) visit(used, choice);
        });
    };
    archive.entries.filter(entry => choices[entry.id]).forEach(entry => visit(entry, choices[entry.id]));

    const imported = new Map();
    const taken = new Set([...here, ...Array.from(chosen.keys(), id => byId.get(id).proccode)]);
    const given = new Set();
    archive.entries.filter(entry => chosen.has(entry.id)).forEach(entry => {
        const replaces = chosen.get(entry.id) === 'replace' && here.has(entry.proccode);
        // Two sprites of the file may have a My Block of the same signature: the second one gets a number.
        const free = !given.has(entry.proccode) && (replaces || !here.has(entry.proccode));
        const keepsName = free && chosen.get(entry.id) !== 'rename';
        const proccode = keepsName ? entry.proccode : numberedSignature(entry.proccode, taken);
        taken.add(proccode);
        given.add(proccode);
        imported.set(entry.id, {entry, proccode, replaces: keepsName && replaces});
    });
    return {here, imported, neededBy};
};

/**
 * Points a call at a definition: its signature, and its inputs named by the definition's arguments.
 * @param {object} call - a `procedures_call` block
 * @param {{proccode: string, argumentIds: Array.<string>, warp: string}} definition - what it calls
 */
const bindCall = (call, definition) => {
    const ids = new Map(listAttribute(call.mutation.argumentids).map((id, i) => [id, definition.argumentIds[i]]));
    call.inputs = Object.fromEntries(Object.values(call.inputs).map(input => {
        const name = ids.get(input.name) || input.name;
        return [name, Object.assign(input, {name})];
    }));
    call.mutation.proccode = definition.proccode;
    call.mutation.argumentids = JSON.stringify(definition.argumentIds);
    call.mutation.warp = definition.warp;
};

/**
 * Finds, or makes, the sprite's variables for those of the file: one of the same name and type is used.
 */
class VariableFinder {
    /**
     * @param {VirtualMachine} vm - the VM
     */
    constructor (vm) {
        this.runtime = vm.runtime;
        this.target = vm.editingTarget;
        this.made = [];
    }

    /**
     * @param {{name: string, type: string, value: *, isLocal: boolean}} wanted - the file's variable
     * @returns {{id: string, name: string}} the sprite's
     */
    find ({name, type, value, isLocal}) {
        const existing = this.target.lookupVariableByNameAndType(name, type) ||
            this.made.find(variable => variable.name === name && variable.type === type);
        if (existing) return existing;
        // A variable for all sprites cannot have the name of another sprite's own.
        const nameUsed = this.runtime.targets.some(target => target.isOriginal &&
            target.lookupVariableByNameAndType(name, type, true));
        const variable = {
            id: uid(),
            name,
            type,
            value: copyOf(value),
            isLocal: !this.target.isStage && (isLocal || nameUsed)
        };
        this.made.push(variable);
        return variable;
    }
}

/**
 * Loads what the chosen My Blocks need and makes their blocks. The project's own blocks and variables are not touched.
 * @param {VirtualMachine} vm - the VM
 * @param {object} archive - `readArchive`
 * @param {Object.<string, string>} choices - see `planImport`
 * @returns {Promise<{definitions: Array.<object>, variables: Array.<object>, boards: Array.<string>}>} per definition
 * `{id, xml, replaces, comments}` (the block's id, its stack as workspace XML, the id of the definition it replaces,
 * and the comments on its blocks as `{id, blockId, text, x, y, width, height, minimized}`); the variables, lists and
 * messages to make first (`{id, name, type, value, isLocal}`); and the device ids of the other boards whose blocks
 * came in
 */
const prepareImport = async (vm, archive, choices) => {
    const {runtime, extensionManager, editingTarget} = vm;
    const {imported} = planImport(vm, archive, choices);
    const mine = definitionsIn(editingTarget.blocks._blocks);
    const variables = new VariableFinder(vm);
    const container = new Blocks(runtime, true);

    const stacks = Array.from(imported.values(), ({entry, proccode, replaces}) => {
        const source = archive.sources.find(({id}) => id === entry.sourceId);
        const [definition] = entry.blocks;
        const own = definitionsIn(source.blocks).get(entry.proccode);
        // Calls in the project name a definition's arguments by their ids: a replacement keeps them.
        const argumentIds = replaces ? mine.get(proccode).argumentIds : own.argumentIds;
        return {
            source,
            blocks: copyOf(entry.blocks),
            commentOf: block => source.comments.get(block.id),
            replaces: replaces ? mine.get(proccode).definitionId : null,
            original: {definitionId: definition.id, proccode: entry.proccode},
            result: {proccode, argumentIds, warp: own.warp}
        };
    });

    const definitions = stacks.map(({source, blocks, commentOf, replaces, result}) => {
        const blockComments = blocks.map(commentOf);
        blocks.forEach(block => {
            if (block.opcode === 'procedures_prototype') {
                block.mutation.proccode = result.proccode;
                block.mutation.argumentids = JSON.stringify(result.argumentIds);
            } else if (block.opcode === 'procedures_call' && block.mutation) {
                const called = stacks.find(stack => stack.source === source &&
                    stack.original.proccode === block.mutation.proccode);
                const definition = called ? called.result : mine.get(block.mutation.proccode);
                if (definition) bindCall(block, definition);
            }
        });
        variableFieldsIn(blocks).forEach(({field, type}) => {
            const wanted = source.variables.get(field.id) || {
                name: String(field.value), type, value: Variable.LIST_TYPE === type ? [] : 0, isLocal: false
            };
            const {id, name} = variables.find(wanted);
            field.id = id;
            field.value = name;
        });
        newBlockIds(blocks);
        const comments = blocks.flatMap((block, i) => {
            const comment = blockComments[i];
            delete block.comment;
            if (!comment || !comment.text) return [];
            const {text, x, y, width, height, minimized} = comment;
            // scratch-blocks names a block's comment like this
            const id = `${block.id}_comment`;
            return [{id, blockId: block.id, text, x, y, width, height, minimized: Boolean(minimized)}];
        });
        return {id: blocks[0].id, blocks, replaces, comments};
    });

    const allBlocks = Object.fromEntries(definitions.flatMap(({blocks}) => blocks).map(block => [block.id, block]));
    archive.finder.moveToCurrentBoard(allBlocks);
    const needs = Array.from(imported.values()).flatMap(({entry}) => entry.needs);
    const records = new Map(needs.filter(need => need.kind === 'pack').map(({id, record}) => [id, record]));
    if (records.size) {
        await vm.installProjectPacks({
            device: runtime.getDevice(),
            targets: [{blocks: allBlocks}],
            makerblocks: {packs: Array.from(records.values())}
        });
    }
    const extensions = unique(needs.filter(need => need.kind === 'extension').map(need => need.id))
        .filter(id => !extensionManager.isExtensionLoaded(id));
    await Promise.all(extensions.map(id => extensionManager.loadExtensionURL(id)));

    Object.values(allBlocks).forEach(block => container.createBlock(block));
    return {
        definitions: definitions.map(({id, replaces, comments}) =>
            ({id, replaces, comments, xml: container.blockToXML(id)})),
        variables: variables.made,
        boards: unique(needs.filter(need => need.kind === 'board').map(need => need.id))
    };
};

module.exports = {ArchiveError, numberedSignature, planImport, prepareImport, readArchive};
