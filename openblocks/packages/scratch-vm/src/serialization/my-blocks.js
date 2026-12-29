/**
 * MakerBlocks: My Blocks (Scratch's custom blocks) as they move between projects (docs/design-my-blocks-archive.md).
 * This module finds the definitions a sprite holds and says what each one uses; `my-blocks-export.js` writes some of
 * them to a project file, `my-blocks-import.js` reads them from one.
 *
 * A "source" is a sprite or the stage, of the project open now or of a file read:
 * `{id, name, isStage, blocks, comments, variables}` with `blocks` as the runtime holds them (id -> block), `comments`
 * a Map from a block's id to its comment, and `variables` a Map from id to `{id, name, type, value, isLocal}` of all
 * the variables, lists and messages the source can see.
 */
const {menuShadowOpcode, parsePartReference} = require('@makerblocks/boards');

const Variable = require('../engine/variable');

/** The fields that name a variable, a list or a message, and the type of what they name. */
const VARIABLE_FIELDS = {
    VARIABLE: Variable.SCALAR_TYPE,
    LIST: Variable.LIST_TYPE,
    BROADCAST_OPTION: Variable.BROADCAST_MESSAGE_TYPE
};

/** Scratch's own menus that name a costume or a sound: the menu's opcode -> its field and what that names. */
const ASSET_MENUS = {
    looks_costume: {field: 'COSTUME', kind: 'costume'},
    looks_backdrops: {field: 'BACKDROP', kind: 'costume'},
    sound_sounds_menu: {field: 'SOUND_MENU', kind: 'sound'}
};

/** The items of the backdrop menu that are no backdrop. */
const BACKDROP_COMMANDS = ['next backdrop', 'previous backdrop', 'random backdrop'];

/** What a board's or a pack's menu lists (`source`) -> what its values name. */
const PROJECT_MENUS = {
    'project:costumes': 'costume',
    'project:backdrops': 'costume',
    'project:sounds': 'sound'
};

/**
 * A mutation's attribute that holds a JSON list.
 * @param {?string} text - the attribute (`argumentids`, `argumentnames`)
 * @returns {Array.<string>} its items, empty when it is not a list
 */
const listAttribute = text => {
    try {
        const list = JSON.parse(text);
        return Array.isArray(list) ? list.map(String) : [];
    } catch {
        return [];
    }
};

/**
 * A My Block's signature in pieces, to draw it.
 * @param {string} proccode - the signature as saved: `jump %s times %b`
 * @param {Array.<string>} names - the names of its arguments
 * @returns {Array.<{type: string, text: string}>} `label`, `value` (number or text) and `boolean` pieces in order
 */
const signatureParts = (proccode, names) => {
    const parts = [];
    let label = '';
    let argument = 0;
    const endLabel = () => {
        if (label.trim()) parts.push({type: 'label', text: label.trim()});
        label = '';
    };
    for (let i = 0; i < proccode.length; i++) {
        const next = proccode[i + 1];
        if (proccode[i] === '\\' && next) {
            label += next;
            i++;
        } else if (proccode[i] === '%' && (next === 'n' || next === 's' || next === 'b')) {
            endLabel();
            parts.push({type: next === 'b' ? 'boolean' : 'value', text: names[argument++] || ''});
            i++;
        } else {
            label += proccode[i];
        }
    }
    endLabel();
    return parts;
};

/**
 * The blocks of a stack: a block, what is plugged into it and what follows it.
 * @param {object} blocks - block id -> block
 * @param {string} rootId - the first block of the stack
 * @returns {Array.<object>} the blocks, the first one first
 */
const stackOf = (blocks, rootId) => {
    const found = new Map();
    const waiting = [rootId];
    while (waiting.length) {
        const id = waiting.pop();
        if (!id || found.has(id) || !Object.prototype.hasOwnProperty.call(blocks, id)) continue;
        const block = blocks[id];
        found.set(id, block);
        waiting.push(block.next);
        Object.values(block.inputs || {}).forEach(input => waiting.push(input.shadow, input.block));
    }
    return Array.from(found.values());
};

/**
 * The My Blocks defined among some blocks. With two definitions of one signature the first counts, as it does when
 * the program runs.
 * @param {object} blocks - block id -> block
 * @returns {Map.<string, object>} signature -> `{definitionId, prototypeId, proccode, argumentIds, argumentNames,
 * warp}`
 */
const definitionsIn = blocks => {
    const definitions = new Map();
    Object.values(blocks).forEach(block => {
        if (block.opcode !== 'procedures_definition') return;
        const input = block.inputs && block.inputs.custom_block;
        const prototype = input && blocks[input.block];
        const mutation = prototype && prototype.mutation;
        if (!mutation || typeof mutation.proccode !== 'string' || definitions.has(mutation.proccode)) return;
        definitions.set(mutation.proccode, {
            definitionId: block.id,
            prototypeId: prototype.id,
            proccode: mutation.proccode,
            argumentIds: listAttribute(mutation.argumentids),
            argumentNames: listAttribute(mutation.argumentnames),
            warp: mutation.warp
        });
    });
    return definitions;
};

/**
 * The variables, lists and messages some blocks name.
 * @param {Array.<object>} blocks - the blocks
 * @returns {Array.<{field: object, type: string}>} the fields that name one, and its type
 */
const variableFieldsIn = blocks => blocks.flatMap(block => Object.keys(VARIABLE_FIELDS)
    .filter(name => block.fields && block.fields[name] && block.fields[name].id)
    .map(name => ({field: block.fields[name], type: VARIABLE_FIELDS[name]})));

/**
 * The menus of boards and packs that list the project's costumes and sounds.
 * @param {Runtime} runtime - the runtime, for its boards and packs
 * @returns {Map.<string, Array.<{field: string, kind: string}>>} opcode -> its fields that name one
 */
const assetFieldsOf = runtime => {
    const fields = new Map(Object.entries(ASSET_MENUS).map(([opcode, menu]) => [opcode, [menu]]));
    const boards = runtime.boards ? runtime.boards.list() : [];
    boards.forEach(board => {
        const packs = runtime.packs ? runtime.packs.forBoard(board.id) : [];
        [board, ...packs].flatMap(entry => entry.blocks.categories).forEach(category => {
            const kindOf = menu => PROJECT_MENUS[((category.menus || {})[menu] || {}).source];
            Object.keys(category.menus || {}).filter(kindOf)
                .forEach(menu => fields.set(menuShadowOpcode(board.deviceId, category.id, menu),
                    [{field: menu, kind: kindOf(menu)}]));
            category.blocks.filter(block => typeof block === 'object').forEach(block => {
                const named = Object.entries(block.arguments || {})
                    .filter(([, argument]) => argument.menu && kindOf(argument.menu))
                    .map(([name, argument]) => ({field: name, kind: kindOf(argument.menu)}));
                if (named.length) fields.set(`${board.deviceId}_${category.id}_${block.opcode}`, named);
            });
        });
    });
    return fields;
};

const unique = list => Array.from(new Set(list));

/**
 * The My Blocks of some sprites and what each one uses.
 * @param {Array.<object>} sources - the sprites and the stage
 * @param {Runtime} runtime - the runtime, for its boards and packs
 * @returns {Array.<object>} per My Block: `id`; `sourceId`, `sprite` (the sprite's name) and `isStage`; `proccode` and
 * `parts` (its signature); `blocks` (its blocks); `calls` (the ids of the My Blocks it uses itself) and `missing` (the
 * signatures it uses that the sprite does not define); `variables`, `lists`, `messages`, `costumes`, `sounds` (names)
 * and `wiring` (whether it names a part of the wiring diagram)
 */
const listMyBlocks = (sources, runtime) => {
    const assetFields = assetFieldsOf(runtime);
    return sources.flatMap(source => {
        const definitions = definitionsIn(source.blocks);
        const idOf = definition => `${source.id}:${definition.definitionId}`;
        return Array.from(definitions.values(), definition => {
            const blocks = stackOf(source.blocks, definition.definitionId);
            const used = unique(blocks.filter(block => block.opcode === 'procedures_call' && block.mutation)
                .map(block => block.mutation.proccode)
                .filter(proccode => proccode !== definition.proccode));
            const named = variableFieldsIn(blocks);
            const namesOf = type => unique(named.filter(entry => entry.type === type).map(({field}) => {
                const variable = source.variables.get(field.id);
                return variable ? variable.name : String(field.value);
            }));
            const assets = blocks.flatMap(block => (assetFields.get(block.opcode) || [])
                .filter(({field}) => block.fields && block.fields[field] && block.fields[field].value)
                .map(({field, kind}) => ({kind, name: String(block.fields[field].value)})));
            const assetNames = kind => unique(assets.filter(asset => asset.kind === kind).map(asset => asset.name));
            return {
                id: idOf(definition),
                sourceId: source.id,
                sprite: source.name,
                isStage: source.isStage,
                proccode: definition.proccode,
                parts: signatureParts(definition.proccode, definition.argumentNames),
                blocks,
                calls: used.filter(proccode => definitions.has(proccode))
                    .map(proccode => idOf(definitions.get(proccode))),
                missing: used.filter(proccode => !definitions.has(proccode)),
                variables: namesOf(Variable.SCALAR_TYPE),
                lists: namesOf(Variable.LIST_TYPE),
                messages: namesOf(Variable.BROADCAST_MESSAGE_TYPE),
                costumes: assetNames('costume').filter(name => !BACKDROP_COMMANDS.includes(name)),
                sounds: assetNames('sound'),
                wiring: blocks.some(block => Object.values(block.fields || {})
                    .some(field => typeof field.value === 'string' && parsePartReference(field.value)))
            };
        });
    });
};

/**
 * The sprites of the open project, and its stage, as sources.
 * @param {Runtime} runtime - the runtime
 * @returns {Array.<object>} the sources, the stage first
 */
const projectSources = runtime => {
    const stage = runtime.getTargetForStage();
    return runtime.targets.filter(target => target.isOriginal).map(target => {
        const variables = new Map();
        [stage, target].forEach(owner => Object.values(owner.variables).forEach(({id, name, type, value}) =>
            variables.set(id, {id, name, type, value, isLocal: owner !== stage})));
        return {
            id: target.id,
            name: target.getName(),
            isStage: target.isStage,
            blocks: target.blocks._blocks,
            comments: new Map(Object.values(target.comments).filter(comment => comment.blockId)
                .map(comment => [comment.blockId, comment])),
            variables
        };
    });
};

/**
 * Some My Blocks and all those they use, also indirectly.
 * @param {Array.<object>} entries - `listMyBlocks`
 * @param {Array.<string>} ids - the ids of those chosen
 * @returns {Array.<object>} the entries, in the list's order
 */
const withUsed = (entries, ids) => {
    const byId = new Map(entries.map(entry => [entry.id, entry]));
    const chosen = new Set();
    const waiting = ids.slice();
    while (waiting.length) {
        const entry = byId.get(waiting.pop());
        if (!entry || chosen.has(entry.id)) continue;
        chosen.add(entry.id);
        waiting.push(...entry.calls);
    }
    return entries.filter(entry => chosen.has(entry.id));
};

module.exports = {
    definitionsIn,
    listAttribute,
    listMyBlocks,
    projectSources,
    signatureParts,
    stackOf,
    unique,
    variableFieldsIn,
    withUsed
};
