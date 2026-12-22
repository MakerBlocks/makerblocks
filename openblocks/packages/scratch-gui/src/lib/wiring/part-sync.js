/**
 * OpenBlock / MakerBlocks: setup blocks and the parts they stand for on the wiring diagram, kept in step
 * (docs/design-wiring.md, "setup blocks"). A pack says which of its blocks sets a part up and which of the block's
 * arguments are the part's settings, its I2C address, its I2C bus and its pins (`parts` in its blocks.json,
 * `PartLink` of @makerblocks/boards). Then:
 *
 * - a setup block placed in the program places its part on the diagram, wired to the bus or the pins it names;
 *   a part placed on the diagram puts its setup block in the program;
 * - a change of the block's settings changes the part's, and the other way round;
 * - removing either removes the other (the parts wired to a removed part keep their other wires);
 * - a setup block that is not under a hat block, and the blocks that name a part no setup block in use sets up,
 *   are greyed out: they do nothing, and a greyed value is 0, false or empty.
 *
 * This file holds what can be worked out without the editor: the links of the packs, the diagram changes for a
 * changed program and the block changes for a changed diagram, and which blocks are greyed out. The editor side
 * (reading the Blockly workspace, applying the changes) is `part-sync-controller.js`.
 */
import {addressSettings, i2cAddress, paramValue, parsePartReference} from '@makerblocks/boards';

import {BOARD_INSTANCE, addPart, addWire, configurePart, removePart, renamePart, wireColorFor} from './diagram';

/** The reason a block is greyed out (Blockly's disabled reasons): the generator and the upload read it. */
const UNUSED = 'makerblocks-unused';

/**
 * The block types of a board's pack in the workspace: `<deviceId>_<category>_<opcode>`.
 * @param {string} deviceId - the board's device id (`makerblocks`)
 * @param {string} category - the category id
 * @param {string} opcode - the block's opcode
 * @returns {string} the block type
 */
const blockType = (deviceId, category, opcode) => `${deviceId}_${category}_${opcode}`;

/**
 * How an argument of a block is held in the workspace: a field of the block (a menu without reporters), a menu's
 * shadow block (`<deviceId>_<category>_menu_<menu>`, its field named as the menu), or a plain number or text
 * shadow.
 * @param {string} deviceId - the board's device id
 * @param {string} category - the category id
 * @param {object} argument - the argument as declared
 * @param {object} menus - the category's menus
 * @returns {{kind: string, field: string}} `field` (on the block) or `shadow` (on the input's shadow)
 */
const argumentHolder = (deviceId, category, argument, menus) => {
    const menu = argument.menu && menus ? menus[argument.menu] : null;
    if (argument.menu && !(menu && menu.acceptReporters)) return {kind: 'field', field: null};
    if (menu) return {kind: 'shadow', field: argument.menu};
    if (argument.type === 'menu') return {kind: 'field', field: null};
    return {kind: 'shadow', field: argument.type === 'number' ? 'NUM' : 'TEXT'};
};

/**
 * The setup-block links of the packs in force on a board, with what the workspace calls their blocks.
 * @param {Array.<object>} entries - the pack registry's entries for the board (`vm.runtime.packs.forBoard`)
 * @param {string} deviceId - the board's device id
 * @returns {Array.<object>} per link: `pack`, `link` (the `PartLink`), `setupType`, `args` (the setup block's
 *     arguments: name -> holder), `uses` (block type -> holder of the key argument, or null without a key)
 */
const linksOf = (entries, deviceId) => {
    const out = [];
    entries.forEach(entry => {
        const blocks = entry.blocks || {};
        (blocks.parts || []).forEach(link => {
            const category = (blocks.categories || []).find(c => c.id === link.category);
            if (!category) return;
            const menus = category.menus || {};
            const setup = category.blocks.find(b => b !== '---' && b.opcode === link.setup);
            if (!setup) return;
            const args = {};
            Object.entries(setup.arguments || {}).forEach(([name, argument]) => {
                args[name] = argumentHolder(deviceId, category.id, argument, menus);
            });
            const uses = {};
            const use = (type, block) => {
                if (!link.key) {
                    uses[type] = null;
                    return;
                }
                const argument = block.arguments && block.arguments[link.key];
                if (argument) uses[type] = argumentHolder(deviceId, category.id, argument, menus);
            };
            category.blocks.forEach(block => {
                if (block === '---' || block.opcode === link.setup) return;
                use(blockType(deviceId, category.id, block.opcode), block);
            });
            // A pack's hats keep their opcodes as written.
            (blocks.hats || []).forEach(hat => use(hat.opcode, hat));
            out.push({pack: entry.id, link, setupType: blockType(deviceId, category.id, link.setup), args, uses});
        });
    });
    return out;
};

/**
 * An argument's value on a block: the field's or the shadow's, null when a reporter is dropped on it (it is
 * worked out while the program runs).
 * @param {object} block - a Blockly block
 * @param {string} name - the argument's name
 * @param {{kind: string, field: ?string}} holder - how it is held (`argumentHolder`)
 * @returns {?string} the value
 */
const readArgument = (block, name, holder) => {
    if (holder.kind === 'field') {
        const value = block.getFieldValue(name);
        return value === null || typeof value === 'undefined' ? null : String(value);
    }
    const target = block.getInputTargetBlock(name);
    if (!target || !target.isShadow()) return null;
    const value = target.getFieldValue(holder.field);
    return value === null || typeof value === 'undefined' ? null : String(value);
};

/**
 * Sets an argument's value on a block, where a value can be set (not over a reporter dropped on it).
 * @param {object} block - a Blockly block
 * @param {string} name - the argument's name
 * @param {{kind: string, field: ?string}} holder - how it is held
 * @param {string} value - the new value
 * @returns {boolean} whether it was set
 */
const writeArgument = (block, name, holder, value) => {
    if (holder.kind === 'field') {
        if (!block.getField(name)) return false;
        block.setFieldValue(value, name);
        return true;
    }
    const target = block.getInputTargetBlock(name);
    if (!target || !target.isShadow() || !target.getField(holder.field)) return false;
    target.setFieldValue(value, holder.field);
    return true;
};

/**
 * Whether a block runs: the top of its stack is a hat block.
 * @param {object} block - a Blockly block
 * @returns {boolean} true when it is under a hat
 */
const underHat = block => {
    const root = block.getRootBlock();
    return root !== block && !root.previousConnection && !root.outputConnection;
};

/**
 * The setup blocks of a workspace.
 * @param {object} workspace - the Blockly workspace
 * @param {Array.<object>} links - the links (`linksOf`)
 * @returns {Array.<{id: string, link: object, values: object, active: boolean}>} one per setup block, its argument
 *     values by name
 */
const readSetups = (workspace, links) => {
    const out = [];
    links.forEach(link => {
        workspace.getBlocksByType(link.setupType, false).forEach(block => {
            if (block.isInsertionMarker && block.isInsertionMarker()) return;
            const values = {};
            Object.entries(link.args).forEach(([name, holder]) => {
                values[name] = readArgument(block, name, holder);
            });
            out.push({id: block.id, link, values, active: underHat(block)});
        });
    });
    return out;
};

// ----- The diagram side -----

/**
 * A number as menus write I2C addresses: `0x3A`.
 * @param {number} address - a 7-bit address
 * @returns {string} the text
 */
const addressText = address => `0x${address.toString(16).toUpperCase()
    .padStart(2, '0')}`;

/**
 * An address as a block holds it (`0x39`, `57`).
 * @param {?string} text - the value
 * @returns {?number} the address, or null when it is not a number
 */
const addressOf = text => {
    if (text === null) return null;
    const value = /^0x[0-9a-f]+$/i.test(text.trim()) ? parseInt(text.trim(), 16) : Number(text);
    return Number.isInteger(value) ? value : null;
};

/**
 * The board pin a menu value names, as a pad of the board on the diagram.
 * @param {object} boardPart - the board's part definition
 * @param {string} value - the menu value (the board's pin id)
 * @returns {?string} the pad's id
 */
const padOfValue = (boardPart, value) => {
    const pad = Object.keys(boardPart.pins).find(id => String(boardPart.pins[id].firmwareId) === String(value));
    return pad || null;
};

/**
 * The menu value of a board pad.
 * @param {object} boardPart - the board's part definition
 * @param {string} pad - the pad's id
 * @returns {?string} the value, or null for a pad without one (a supply)
 */
const valueOfPad = (boardPart, pad) => {
    const pin = boardPart.pins[pad];
    return pin && typeof pin.firmwareId !== 'undefined' ? String(pin.firmwareId) : null;
};

/**
 * The pins of an I2C bus number, as menu values: the pins its enable block gives it, else the board's default bus
 * for the bus the board sets up itself.
 * @param {object} context - `manifest` and `enabledI2c` (bus number -> {sda, scl} menu values)
 * @param {string} bus - the bus number
 * @returns {?{sda: string, scl: string}} the pins, or null when the program does not say which they are
 */
const busPins = (context, bus) => {
    if (context.enabledI2c && context.enabledI2c[bus]) return context.enabledI2c[bus];
    const manifest = context.manifest;
    const implicit = (manifest.engines && manifest.engines.i2c && manifest.engines.i2c.implicit) || [];
    if (!implicit.map(String).includes(String(bus))) return null;
    const defaultBus = ((manifest.buses && manifest.buses.i2c) || []).find(b => !b.internal);
    if (!defaultBus) return null;
    const pins = manifest.pins || [];
    const valueOfGpio = gpio => {
        const index = pins.findIndex(p => p.gpio === gpio);
        return index < 0 ? null : String(typeof pins[index].id === 'undefined' ? index : pins[index].id);
    };
    const sda = valueOfGpio(defaultBus.sda);
    const scl = valueOfGpio(defaultBus.scl);
    return sda !== null && scl !== null ? {sda, scl} : null;
};

/**
 * The bus number a pair of pins is: the enable block's that has them, else the board's own bus.
 * @param {object} context - `manifest` and `enabledI2c`
 * @param {{sda: string, scl: string}} pins - menu values
 * @returns {?string} the bus number
 */
const busOfPins = (context, pins) => {
    const same = p => p && p.sda === pins.sda && p.scl === pins.scl;
    const enabled = Object.entries(context.enabledI2c || {}).find(([, p]) => same(p));
    if (enabled) return enabled[0];
    const implicit = (context.manifest.engines && context.manifest.engines.i2c &&
        context.manifest.engines.i2c.implicit) || [];
    const own = implicit.map(String).find(n => same(busPins({manifest: context.manifest}, n)));
    return own || null;
};

/**
 * The first pin of a part with a role (`i2c.sda`), or of a type (`ground`).
 * @param {object} part - the part definition
 * @param {function(object): boolean} test - what to look for
 * @returns {?string} the pin id
 */
const pinWhere = (part, test) => Object.keys(part.pins).find(id => test(part.pins[id])) || null;

/**
 * The board pad a part pin is wired to straight, if any.
 * @param {object} diagram - the diagram
 * @param {string} instance - the part's id
 * @param {string} pin - the part's pin
 * @returns {?string} the board's pad
 */
const boardPadOf = (diagram, instance, pin) => {
    const end = `${instance}:${pin}`;
    for (const wire of diagram.wires) {
        const other = wire.from === end ? wire.to : (wire.to === end ? wire.from : null);
        if (other && other.startsWith(`${BOARD_INSTANCE}:`)) return other.slice(BOARD_INSTANCE.length + 1);
    }
    return null;
};

/**
 * Wires a part pin to a board pad, instead of the board pad it was wired to.
 * @param {object} diagram - the diagram
 * @param {object} catalogue - part definitions by id
 * @param {string} instance - the part's id
 * @param {string} pin - the part's pin
 * @param {string} pad - the board's pad
 * @returns {object} the new diagram
 */
const rewire = (diagram, catalogue, instance, pin, pad) => {
    const end = `${instance}:${pin}`;
    const toBoard = w => (w.from === end && w.to.startsWith(`${BOARD_INSTANCE}:`)) ||
        (w.to === end && w.from.startsWith(`${BOARD_INSTANCE}:`));
    if (diagram.wires.some(w => toBoard(w) && (w.from === `${BOARD_INSTANCE}:${pad}` ||
        w.to === `${BOARD_INSTANCE}:${pad}`))) return diagram;
    const kept = Object.assign({}, diagram, {wires: diagram.wires.filter(w => !toBoard(w))});
    const placed = kept.parts.find(p => p.id === instance);
    const board = kept.parts.find(p => p.id === BOARD_INSTANCE);
    const pins = [
        placed && catalogue[placed.part] ? catalogue[placed.part].pins[pin] : null,
        board && catalogue[board.part] ? catalogue[board.part].pins[pad] : null
    ];
    return addWire(kept, `${BOARD_INSTANCE}:${pad}`, end, wireColorFor(kept, pins)).diagram;
};

/**
 * Wires a part's supply and ground to the board: the supply pad whose voltage the part takes (3.3 V first), the
 * first ground pad.
 * @param {object} diagram - the diagram
 * @param {object} catalogue - part definitions by id
 * @param {string} instance - the part's id
 * @param {boolean} [looseOnly] - only a pin with no wire at all (a part already on the diagram may be fed from a
 *     breadboard or a supply of its own)
 * @returns {object} the new diagram
 */
const wirePower = (diagram, catalogue, instance, looseOnly = false) => {
    const placed = diagram.parts.find(p => p.id === instance);
    const board = diagram.parts.find(p => p.id === BOARD_INSTANCE);
    const part = placed && catalogue[placed.part];
    const boardPart = board && catalogue[board.part];
    if (!part || !boardPart) return diagram;
    let next = diagram;
    const loose = pin => !looseOnly ||
        !diagram.wires.some(w => w.from === `${instance}:${pin}` || w.to === `${instance}:${pin}`);
    const supply = pinWhere(part, p => p.type === 'power-in' && p.mustConnect !== false);
    if (supply && loose(supply)) {
        const [low, high] = part.pins[supply].needs || [0, Infinity];
        const pads = Object.keys(boardPart.pins).filter(id => boardPart.pins[id].type === 'power-out' &&
            typeof boardPart.pins[id].volts === 'number' && boardPart.pins[id].volts >= low &&
            boardPart.pins[id].volts <= high)
            .sort((a, b) => boardPart.pins[a].volts - boardPart.pins[b].volts);
        if (pads.length) next = rewire(next, catalogue, instance, supply, pads[0]);
    }
    const ground = pinWhere(part, p => p.type === 'ground' && p.mustConnect !== false);
    const groundPad = pinWhere(boardPart, p => p.type === 'ground');
    if (ground && groundPad && loose(ground)) next = rewire(next, catalogue, instance, ground, groundPad);
    return next;
};

/**
 * A setting's value as the part keeps it, from a block's text.
 * @param {object} param - the parameter's definition
 * @param {string} text - the block's value
 * @returns {?(number|string|boolean)} the value, or null when the block's value does not fit
 */
const paramFromText = (param, text) => {
    if (param.type === 'number') {
        const value = Number(text);
        return Number.isFinite(value) ? value : null;
    }
    if (param.type === 'boolean') return text === 'true' || text === '1';
    if (param.type === 'choice') return (param.options || []).includes(text) ? text : null;
    return text;
};

/**
 * Makes a placed part what a setup block says: its settings, its address, its bus and its pins. A value the
 * block works out while the program runs (a reporter dropped on it) leaves that one alone.
 * @param {object} diagram - the diagram
 * @param {object} context - `catalogue`, `manifest`, `enabledI2c`
 * @param {string} instance - the part's id
 * @param {object} link - the link (`linksOf` entry)
 * @param {object} values - the block's argument values
 * @param {?object} before - the values before, to change only what changed; null to apply all
 * @returns {object} the new diagram
 */
const applyValues = (diagram, context, instance, link, values, before) => {
    const {catalogue} = context;
    const placed = diagram.parts.find(p => p.id === instance);
    const part = placed && catalogue[placed.part];
    const board = diagram.parts.find(p => p.id === BOARD_INSTANCE);
    const boardPart = board && catalogue[board.part];
    if (!part) return diagram;
    const changed = name => values[name] !== null && (!before || before[name] !== values[name]);
    const {params = {}, pins = {}, address, bus} = link.link;
    let next = diagram;
    Object.entries(params).forEach(([name, id]) => {
        const param = part.params && part.params[id];
        if (!param || !changed(name)) return;
        const value = paramFromText(param, values[name]);
        if (value !== null) next = configurePart(next, instance, id, value);
    });
    if (address && changed(address)) {
        const settings = addressSettings(part, addressOf(values[address]));
        if (settings) {
            Object.entries(settings).forEach(([id, value]) => {
                next = configurePart(next, instance, id, value);
            });
        }
    }
    if (bus && changed(bus) && boardPart) {
        const busPinValues = busPins(context, values[bus]);
        const sda = pinWhere(part, p => p.role === 'i2c.sda');
        const scl = pinWhere(part, p => p.role === 'i2c.scl');
        if (busPinValues && sda && scl) {
            const sdaPad = padOfValue(boardPart, busPinValues.sda);
            const sclPad = padOfValue(boardPart, busPinValues.scl);
            if (sdaPad) next = rewire(next, catalogue, instance, sda, sdaPad);
            if (sclPad) next = rewire(next, catalogue, instance, scl, sclPad);
        }
    }
    Object.entries(pins).forEach(([name, pin]) => {
        if (!changed(name) || !boardPart || parsePartReference(values[name])) return;
        const pad = padOfValue(boardPart, values[name]);
        if (pad && part.pins[pin]) next = rewire(next, catalogue, instance, pin, pad);
    });
    return next;
};

/**
 * What a placed part says its setup block's arguments are: its settings, its address, its bus and its pins. An
 * argument the diagram does not settle (a bus wired to pins no bus has) is left out.
 * @param {object} diagram - the diagram
 * @param {object} context - `catalogue`, `manifest`, `enabledI2c`
 * @param {object} placed - the placed part
 * @param {object} link - the link
 * @returns {object} argument name -> value
 */
const valuesOfPart = (diagram, context, placed, link) => {
    const {catalogue} = context;
    const part = catalogue[placed.part];
    const board = diagram.parts.find(p => p.id === BOARD_INSTANCE);
    const boardPart = board && catalogue[board.part];
    const out = {};
    if (!part) return out;
    const {params = {}, pins = {}, address, bus} = link.link;
    Object.entries(params).forEach(([name, id]) => {
        if (part.params && part.params[id]) out[name] = String(paramValue(part.params[id], placed.config));
    });
    if (address) {
        const value = i2cAddress(part, placed.config);
        if (value !== null) out[address] = addressText(value);
    }
    if (boardPart && bus) {
        const sda = pinWhere(part, p => p.role === 'i2c.sda');
        const scl = pinWhere(part, p => p.role === 'i2c.scl');
        const sdaPad = sda && boardPadOf(diagram, placed.id, sda);
        const sclPad = scl && boardPadOf(diagram, placed.id, scl);
        const number = sdaPad && sclPad ?
            busOfPins(context, {sda: valueOfPad(boardPart, sdaPad), scl: valueOfPad(boardPart, sclPad)}) : null;
        if (number !== null) out[bus] = number;
    }
    if (boardPart) {
        Object.entries(pins).forEach(([name, pin]) => {
            const pad = boardPadOf(diagram, placed.id, pin);
            const value = pad && valueOfPad(boardPart, pad);
            if (value !== null && value !== '') out[name] = value;
        });
    }
    return out;
};

/**
 * The key value of a setup block, or of a part: what the pack's other blocks name it by.
 * @param {object} link - the link
 * @param {object} values - argument values
 * @returns {?string} the value, or '' for a pack without a key
 */
const keyOf = (link, values) => (link.link.key ? values[link.link.key] : '');

/**
 * The name a part gets for its setup block: the part's name and its key (`I/O expander module 2`), else the
 * next free number.
 * @param {object} diagram - the diagram
 * @param {object} part - the part definition
 * @param {?string} key - the key value
 * @returns {?string} the name, or null to keep the one `addPart` gave
 */
const nameFor = (diagram, part, key) => {
    if (!key || !/^\d+$/.test(key)) return null;
    const name = `${part.name} ${key}`;
    return diagram.parts.some(p => p.name === name) ? null : name;
};

/**
 * Links setup blocks to parts already on the diagram that no setup block has: a part of the block's part type
 * whose key (its number, bus or pin) is the block's, or for a pack without a key the first such part. A project
 * from before the link, or a kit laid out on the diagram, is joined up this way rather than given new parts.
 * @param {object} diagram - the diagram
 * @param {object} context - `catalogue`, `manifest`, `enabledI2c`
 * @param {Array.<object>} setups - the setup blocks to link (those without a part)
 * @param {Array.<object>} all - every setup block of the program
 * @returns {object} the diagram, the same object when nothing was linked
 */
const linkToParts = (diagram, context, setups, all) => {
    let next = diagram;
    const ids = new Set(all.map(s => s.id));
    setups.forEach(setup => {
        if (next.parts.some(p => p.block === setup.id)) return;
        const key = keyOf(setup.link, setup.values);
        const candidates = next.parts.filter(p => p.part === setup.link.link.part && (!p.block || !ids.has(p.block)));
        const keyOfPart = p => valuesOfPart(next, context, p, setup.link)[setup.link.link.key];
        // The part with the block's key; else one whose key the diagram does not settle yet (a sensor not wired
        // to a bus).
        const free = setup.link.link.key ?
            (key !== null && candidates.find(p => keyOfPart(p) === key)) ||
            candidates.find(p => typeof keyOfPart(p) === 'undefined') :
            candidates[0];
        if (!free) return;
        next = Object.assign({}, next, {
            parts: next.parts.map(p => (p === free ? Object.assign({}, p, {block: setup.id}) : p))
        });
    });
    return next;
};

/**
 * The diagram for a changed program: a new setup block places its part, wired; a changed one changes its part; a
 * removed one removes its part. A setup block whose part was removed with it comes back with that part when the
 * block comes back (undo): `graveyard` keeps them, by block id.
 * @param {object} diagram - the diagram
 * @param {object} context - `catalogue`, `manifest`, `enabledI2c`, `graveyard` (a Map the caller keeps)
 * @param {Map<string, object>} before - the setup blocks' values when last in step, by block id
 * @param {Array.<object>} setups - the setup blocks now (`readSetups`)
 * @returns {object} the diagram, the same object when nothing changed
 */
const diagramForBlocks = (diagram, context, before, setups) => {
    const {catalogue, graveyard} = context;
    let next = diagram;
    const now = new Set(setups.map(s => s.id));
    before.forEach((values, id) => {
        if (now.has(id)) return;
        const placed = next.parts.find(p => p.block === id);
        if (!placed) return;
        const mine = ref => ref.startsWith(`${placed.id}:`);
        graveyard.set(id, {part: placed, wires: next.wires.filter(w => mine(w.from) || mine(w.to))});
        next = removePart(next, placed.id, catalogue);
    });
    setups.forEach(setup => {
        const placed = next.parts.find(p => p.block === setup.id);
        if (placed) {
            if (before.has(setup.id)) {
                next = applyValues(next, context, placed.id, setup.link, setup.values, before.get(setup.id));
            }
            return;
        }
        if (before.has(setup.id)) return;
        const buried = graveyard.get(setup.id);
        if (buried && !next.parts.some(p => p.id === buried.part.id)) {
            // Undone: the part comes back as it was, with the wires whose other end is still there.
            const ids = new Set(next.parts.map(p => p.id).concat(buried.part.id));
            const wireIds = new Set(next.wires.map(w => w.id));
            const wires = buried.wires.filter(w => !wireIds.has(w.id) &&
                ids.has(w.from.split(':')[0]) && ids.has(w.to.split(':')[0]));
            next = Object.assign({}, next, {parts: next.parts.concat(buried.part), wires: next.wires.concat(wires)});
            graveyard.delete(setup.id);
            next = applyValues(next, context, buried.part.id, setup.link, setup.values, valuesOfPart(next, context,
                buried.part, setup.link));
            return;
        }
        // A part of its kind already there that no setup block has (its number matching) is taken as its.
        const linked = linkToParts(next, context, [setup], setups);
        if (linked !== next) {
            next = linked;
            const part = next.parts.find(p => p.block === setup.id);
            next = wirePower(next, catalogue, part.id, true);
            next = applyValues(next, context, part.id, setup.link, setup.values, valuesOfPart(next, context, part,
                setup.link));
            return;
        }
        const partId = setup.link.link.part;
        if (!catalogue[partId]) return;
        const added = addPart(next, catalogue, partId);
        next = added.diagram;
        const name = nameFor(next, catalogue[partId], keyOf(setup.link, setup.values));
        if (name) next = renamePart(next, added.id, name);
        next = Object.assign({}, next, {
            parts: next.parts.map(p => (p.id === added.id ? Object.assign({}, p, {block: setup.id}) : p))
        });
        next = wirePower(next, catalogue, added.id);
        next = applyValues(next, context, added.id, setup.link, setup.values, null);
    });
    return next;
};

/**
 * The block changes for a changed diagram: a part removed removes its setup block; a part of a pack placed on the
 * diagram gets a setup block; a part's changed settings, address, bus or pins change its block's arguments.
 * @param {object} before - the diagram when last in step
 * @param {object} diagram - the diagram now
 * @param {object} context - `catalogue`, `manifest`, `enabledI2c`
 * @param {Array.<object>} links - the links (`linksOf`)
 * @param {Array.<object>} setups - the setup blocks now (`readSetups`)
 * @returns {Array.<object>} `{type: 'remove', block}`, `{type: 'create', instance, link, values}`,
 *     `{type: 'set', block, values}` (only the arguments that change)
 */
const blockChangesForDiagram = (before, diagram, context, links, setups) => {
    const out = [];
    const setupOf = id => setups.find(s => s.id === id);
    before.parts.forEach(placed => {
        if (!placed.block || diagram.parts.some(p => p.id === placed.id)) return;
        if (setupOf(placed.block)) out.push({type: 'remove', block: placed.block});
    });
    diagram.parts.forEach(placed => {
        const old = before.parts.find(p => p.id === placed.id);
        if (placed.block) {
            const setup = setupOf(placed.block);
            if (!setup) {
                // The part came back (undo on the Wiring tab): so does its block.
                if (!old || !old.block) out.push({type: 'restore', block: placed.block, instance: placed.id});
                return;
            }
            const values = valuesOfPart(diagram, context, placed, setup.link);
            const changes = {};
            const was = old ? valuesOfPart(before, context, old, setup.link) : {};
            Object.entries(values).forEach(([name, value]) => {
                // A pin argument holding the part's own pin (`@neopixel-1:DIN`) follows the wiring as it is.
                if (setup.values[name] !== null && parsePartReference(setup.values[name])) return;
                if (setup.values[name] !== null && setup.values[name] !== value && was[name] !== value) {
                    changes[name] = value;
                }
            });
            if (Object.keys(changes).length) out.push({type: 'set', block: placed.block, values: changes});
            return;
        }
        if (old) return;
        const link = links.find(l => l.link.part === placed.part);
        if (!link) return;
        const values = valuesOfPart(diagram, context, placed, link);
        const change = {type: 'create', instance: placed.id, link, values};
        // A copy of a numbered part (expander 1) becomes the next number no other part of the pack has.
        const param = link.link.key && link.link.params && link.link.params[link.link.key];
        const definition = param && context.catalogue[placed.part] && context.catalogue[placed.part].params &&
            context.catalogue[placed.part].params[param];
        if (definition && definition.type === 'number') {
            const taken = new Set(diagram.parts
                .filter(p => p !== placed && p.part === placed.part)
                .map(p => String(paramValue(definition, p.config))));
            if (taken.has(values[link.link.key])) {
                const max = typeof definition.max === 'number' ? definition.max : 99;
                for (let n = typeof definition.min === 'number' ? definition.min : 1; n <= max; n++) {
                    if (!taken.has(String(n))) {
                        values[link.link.key] = String(n);
                        change.config = {[param]: n};
                        break;
                    }
                }
            }
        }
        out.push(change);
    });
    return out;
};

/**
 * The parts on the diagram whose setup block is not in use: not in the program, or not under a hat.
 * @param {object} diagram - the diagram
 * @param {Array.<object>} links - the links
 * @param {Array.<object>} setups - the setup blocks
 * @returns {Set<string>} the parts' ids
 */
const unusedParts = (diagram, links, setups) => {
    const linked = new Set(links.map(l => l.link.part));
    const out = new Set();
    diagram.parts.forEach(placed => {
        if (!linked.has(placed.part)) return;
        const setup = placed.block ? setups.find(s => s.id === placed.block) : null;
        if (!setup || !setup.active) out.add(placed.id);
    });
    return out;
};

/**
 * The blocks to grey out and why: a setup block not under a hat (`loose`) or without its part (`noPart`), a block
 * that names a part, by the pack's key, that no setup block in use sets up (`notSetUp`), a block that names a pin of
 * a part not in use in a pin menu (`partUnused`, with the part's id).
 * @param {object} diagram - the diagram
 * @param {Array.<object>} links - the links
 * @param {Array.<object>} setups - the setup blocks
 * @param {Array.<{id: string, type: string, key: ?string, refs: Array.<string>}>} blocks - the program's other
 *     blocks: the key argument's value for a block of a linked pack (null when worked out while running), the part
 *     references its pin menus hold
 * @param {function(string): ?string} partOfReference - the placed part a pin menu's reference depends on (the
 *     expander a pin is on), or null
 * @returns {Map<string, {why: string, part: ?string}>} block id -> why it is greyed out
 */
const greyReasons = (diagram, links, setups, blocks, partOfReference) => {
    const out = new Map();
    const linkedPart = setup => diagram.parts.find(p => p.block === setup.id);
    const inUse = setups.filter(s => s.active && linkedPart(s));
    setups.forEach(s => {
        if (!s.active) out.set(s.id, {why: 'loose'});
        else if (!inUse.includes(s)) out.set(s.id, {why: 'noPart'});
    });
    const unused = unusedParts(diagram, links, setups);
    blocks.forEach(block => {
        const link = links.find(l => Object.hasOwn(l.uses, block.type));
        if (link && block.key !== null) {
            const key = link.link.key ? block.key : '';
            if (!inUse.some(s => s.link === link && keyOf(link, s.values) === key)) {
                out.set(block.id, {why: 'notSetUp'});
                return;
            }
        }
        for (const ref of block.refs) {
            const instance = partOfReference(ref);
            if (instance !== null && unused.has(instance)) {
                out.set(block.id, {why: 'partUnused', part: instance});
                return;
            }
        }
    });
    return out;
};

/**
 * The blocks to grey out (`greyReasons`).
 * @param {object} diagram - the diagram
 * @param {Array.<object>} links - the links
 * @param {Array.<object>} setups - the setup blocks
 * @param {Array.<object>} blocks - the program's other blocks
 * @param {function(string): ?string} partOfReference - the placed part a pin menu's reference depends on
 * @returns {Set<string>} the block ids
 */
const greyedBlocks = (diagram, links, setups, blocks, partOfReference) =>
    new Set(greyReasons(diagram, links, setups, blocks, partOfReference).keys());

/** What a greyed-out block's tooltip says, by why it is greyed out (`greyReasons`). */
const GREYED_TEXTS = {
    loose: 'Greyed out: this setup block is not in a script, so it never runs.',
    noPart: 'Greyed out: this setup block\'s part is not on the Wiring tab.',
    notSetUp: 'Greyed out: no setup block in a script sets up what this block uses.',
    partUnused: 'Greyed out: it uses a pin of {part}, which nothing sets up.'
};
const GREYED_EFFECT = 'A greyed-out block does nothing: a value reads as 0 and a condition as false.';

/**
 * A greyed-out block's tooltip: why it is greyed out and what that does.
 * @param {{why: string, part: ?string}} reason - why (`greyReasons`)
 * @param {object} diagram - the diagram, for the name of the part
 * @param {function(string): string} say - the app's translator (`vm.runtime.sayText`)
 * @returns {string} the text
 */
const greyedNote = (reason, diagram, say) => {
    const placed = reason.part ? diagram.parts.find(p => p.id === reason.part) : null;
    const why = (GREYED_TEXTS[reason.why] || GREYED_TEXTS.notSetUp)
        .replace('{part}', placed ? placed.name || placed.id : reason.part);
    return `${say(why)}\n${say(GREYED_EFFECT)}`;
};

export {
    UNUSED,
    addressOf,
    addressText,
    applyValues,
    blockChangesForDiagram,
    blockType,
    busOfPins,
    busPins,
    diagramForBlocks,
    greyedBlocks,
    greyedNote,
    greyReasons,
    keyOf,
    linkToParts,
    linksOf,
    readArgument,
    readSetups,
    underHat,
    unusedParts,
    valuesOfPart,
    writeArgument
};
