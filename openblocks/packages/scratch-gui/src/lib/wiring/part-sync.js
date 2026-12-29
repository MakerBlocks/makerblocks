/**
 * OpenBlock / MakerBlocks: setup blocks and the parts they stand for on the wiring diagram, kept in step
 * (docs/design-wiring.md, "setup blocks"). A pack says which of its blocks sets a part up and which of the block's
 * arguments are the part's settings, its I2C address, its I2C or SPI bus and its pins (`parts` in its blocks.json,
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

/** The wires of a bus that a setup block's bus argument stands for, as the roles of a part's pins name them. */
const BUS_WIRES = {i2c: ['sda', 'scl'], spi: ['sck', 'mosi']};

/**
 * The buses of a protocol the program sets up with enable blocks.
 * @param {object} context - `enabledI2c` and `enabledSpi` (bus number -> wire -> menu value)
 * @param {string} protocol - `i2c` or `spi`
 * @returns {object} bus number -> its pins
 */
const enabledBuses = (context, protocol) => (protocol === 'spi' ? context.enabledSpi : context.enabledI2c) || {};

/**
 * The pins of a bus number, as menu values: the pins its enable block gives it, else the board's default bus for the
 * I2C bus the board sets up itself.
 * @param {object} context - `manifest`, `enabledI2c` (bus number -> {sda, scl} menu values) and `enabledSpi`
 *     (bus number -> {sck, mosi})
 * @param {string} bus - the bus number
 * @param {string} [protocol] - `i2c` or `spi`
 * @returns {?object} the pins by wire (`{sda, scl}` or `{sck, mosi}`), or null when the program does not say which
 *     they are
 */
const busPins = (context, bus, protocol = 'i2c') => {
    const enabled = enabledBuses(context, protocol);
    if (enabled[bus]) return enabled[bus];
    if (protocol !== 'i2c') return null;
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
 * @param {object} context - `manifest`, `enabledI2c` and `enabledSpi`
 * @param {object} pins - menu values by wire (`{sda, scl}` or `{sck, mosi}`)
 * @param {string} [protocol] - `i2c` or `spi`
 * @returns {?string} the bus number
 */
const busOfPins = (context, pins, protocol = 'i2c') => {
    const same = p => p && BUS_WIRES[protocol].every(wire => p[wire] === pins[wire]);
    const enabled = Object.entries(enabledBuses(context, protocol)).find(([, p]) => same(p));
    if (enabled) return enabled[0];
    if (protocol !== 'i2c') return null;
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
 * The bus a part is on and its pins for it.
 * @param {object} part - the part definition
 * @returns {?{protocol: string, pins: object}} `i2c` or `spi` and the part's pin for each wire (`BUS_WIRES`), or null
 *     for a part without such pins
 */
const busOfPart = part => {
    for (const [protocol, wires] of Object.entries(BUS_WIRES)) {
        const pins = {};
        wires.forEach(wire => {
            pins[wire] = pinWhere(part, p => p.role === `${protocol}.${wire}`);
        });
        if (wires.every(wire => pins[wire])) return {protocol, pins};
    }
    return null;
};

/**
 * The parts a setup block stands for: the one it places, and those that get it when they are placed.
 * @param {object} link - the link (`linksOf` entry)
 * @returns {Array.<string>} part ids
 */
const partsOf = link => [link.link.part].concat(link.link.alternatives || []);

/**
 * Whether a placed part is one a setup block stands for: not when an imported extension works it (`extension`).
 * @param {object} link - the link (`linksOf` entry)
 * @param {object} placed - the placed part
 * @returns {boolean} true when the two belong together
 */
const isLinked = (link, placed) => !placed.extension && partsOf(link).includes(placed.part);

/**
 * The part a setup block asks for: the one its `variant` argument names (a revision), else the link's part.
 * @param {object} link - the link (`linksOf` entry)
 * @param {object} values - the block's argument values
 * @returns {string} the part id
 */
const partFor = (link, values) => {
    const chosen = link.link.variant ? values[link.link.variant] : null;
    return partsOf(link).includes(chosen) ? chosen : link.link.part;
};

/**
 * Makes a placed part another revision of it: its place, settings and name's number stay, and so do its wires, but for
 * those of pins the other one does not have.
 * @param {object} diagram - the diagram
 * @param {object} catalogue - part definitions by id
 * @param {string} instance - the part's id
 * @param {string} partId - the part it becomes
 * @returns {object} the new diagram
 */
const swapPart = (diagram, catalogue, instance, partId) => {
    const to = catalogue[partId];
    const gone = ref => ref.startsWith(`${instance}:`) && !Object.hasOwn(to.pins, ref.slice(instance.length + 1));
    return Object.assign({}, diagram, {
        parts: diagram.parts.map(p => {
            if (p.id !== instance) return p;
            const {name: old} = catalogue[p.part];
            const name = p.name && p.name.startsWith(old) ? to.name + p.name.slice(old.length) : p.name;
            return Object.assign({}, p, {part: partId}, name ? {name} : {});
        }),
        wires: diagram.wires.filter(w => !gone(w.from) && !gone(w.to))
    });
};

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
 * The board's supply pad for a part: the lowest voltage the part takes.
 * @param {object} part - the part definition
 * @param {object} boardPart - the board's part definition
 * @returns {?string} the pad, or null when the part has no supply pin or the board no such pad
 */
const supplyPad = (part, boardPart) => {
    const supply = pinWhere(part, p => p.type === 'power-in' && p.mustConnect !== false);
    if (!supply) return null;
    const [low, high] = part.pins[supply].needs || [0, Infinity];
    const pads = Object.keys(boardPart.pins).filter(id => boardPart.pins[id].type === 'power-out' &&
        typeof boardPart.pins[id].volts === 'number' && boardPart.pins[id].volts >= low &&
        boardPart.pins[id].volts <= high)
        .sort((a, b) => boardPart.pins[a].volts - boardPart.pins[b].volts);
    return pads[0] || null;
};

/**
 * Wires a part's supply and ground to the board: the supply pad whose voltage the part takes (3.3 V first), the
 * first ground pad.
 * @param {object} diagram - the diagram
 * @param {object} catalogue - part definitions by id
 * @param {string} instance - the part's id
 * @param {object} link - the link (`linksOf` entry): its `ground` pins go to ground as well
 * @param {boolean} [looseOnly] - only a pin with no wire at all (a part already on the diagram may be fed from a
 *     breadboard or a supply of its own)
 * @returns {object} the new diagram
 */
const wirePower = (diagram, catalogue, instance, link, looseOnly = false) => {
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
        const pad = supplyPad(part, boardPart);
        if (pad) next = rewire(next, catalogue, instance, supply, pad);
    }
    const ground = pinWhere(part, p => p.type === 'ground' && p.mustConnect !== false);
    const groundPad = pinWhere(boardPart, p => p.type === 'ground');
    [ground].concat(link.link.ground || []).forEach(pin => {
        if (groundPad && part.pins[pin] && loose(pin)) next = rewire(next, catalogue, instance, pin, groundPad);
    });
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
 * @param {object} context - `catalogue`, `manifest`, `enabledI2c`, `enabledSpi`, `movedBuses` (protocol -> the bus
 *     numbers whose enable block has other pins than when last in step)
 * @param {string} instance - the part's id
 * @param {object} link - the link (`linksOf` entry)
 * @param {object} values - the block's argument values
 * @param {?object} before - the values before, to change only what changed; null to apply all
 * @returns {object} the new diagram
 */
const applyValues = (diagram, context, instance, link, values, before) => {
    const {catalogue} = context;
    const placed = diagram.parts.find(p => p.id === instance);
    const old = placed && catalogue[placed.part];
    const board = diagram.parts.find(p => p.id === BOARD_INSTANCE);
    const boardPart = board && catalogue[board.part];
    if (!old) return diagram;
    const changed = name => values[name] !== null && (!before || before[name] !== values[name]);
    const {params = {}, pins = {}, supply = [], address, bus, variant} = link.link;
    const partId = variant && changed(variant) ? partFor(link, values) : placed.part;
    const part = catalogue[partId] || old;
    let next = part === old ? diagram : swapPart(diagram, catalogue, instance, partId);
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
    const partBus = bus && boardPart ? busOfPart(part) : null;
    if (partBus) {
        const moved = (context.movedBuses && context.movedBuses[partBus.protocol]) || [];
        const wanted = changed(bus) || moved.includes(values[bus]) ?
            busPins(context, values[bus], partBus.protocol) : null;
        if (wanted) {
            Object.entries(partBus.pins).forEach(([wire, pin]) => {
                const pad = padOfValue(boardPart, wanted[wire]);
                if (pad) next = rewire(next, catalogue, instance, pin, pad);
            });
        }
    }
    Object.entries(pins).forEach(([name, pin]) => {
        // A pin the part before a change of revision did not have has no wire yet, whatever its argument was.
        if (!(changed(name) || !old.pins[pin]) || !boardPart || parsePartReference(values[name])) return;
        const pad = values[name] === 'None' && supply.includes(name) ? supplyPad(part, boardPart) :
            padOfValue(boardPart, values[name]);
        if (pad && part.pins[pin]) next = rewire(next, catalogue, instance, pin, pad);
    });
    return next;
};

/**
 * The board pins a placed part's bus is wired to.
 * @param {object} diagram - the diagram
 * @param {object} context - `catalogue`
 * @param {object} placed - the placed part
 * @returns {?{protocol: string, pins: object}} the menu value for each wire, or null while one is not wired straight to
 *     a pin of the board
 */
const busWiring = (diagram, context, placed) => {
    const part = context.catalogue[placed.part];
    const board = diagram.parts.find(p => p.id === BOARD_INSTANCE);
    const boardPart = board && context.catalogue[board.part];
    const partBus = part && boardPart && busOfPart(part);
    if (!partBus) return null;
    const pins = {};
    for (const [wire, pin] of Object.entries(partBus.pins)) {
        const pad = boardPadOf(diagram, placed.id, pin);
        const value = pad && valueOfPad(boardPart, pad);
        if (value === null) return null;
        pins[wire] = value;
    }
    return {protocol: partBus.protocol, pins};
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
    const {params = {}, pins = {}, supply = [], address, bus, variant} = link.link;
    if (variant) out[variant] = placed.part;
    Object.entries(params).forEach(([name, id]) => {
        if (part.params && part.params[id]) out[name] = String(paramValue(part.params[id], placed.config));
    });
    if (address) {
        const value = i2cAddress(part, placed.config);
        if (value !== null) out[address] = addressText(value);
    }
    if (boardPart && bus) {
        const wired = busWiring(diagram, context, placed);
        const number = wired ? busOfPins(context, wired.pins, wired.protocol) : null;
        if (number !== null) out[bus] = number;
    }
    if (boardPart) {
        Object.entries(pins).forEach(([name, pin]) => {
            if (supply.includes(name) && !part.pins[pin]) {
                out[name] = 'None';
                return;
            }
            const pad = boardPadOf(diagram, placed.id, pin);
            const powered = pad && supply.includes(name) && boardPart.pins[pad].type === 'power-out';
            const value = powered ? 'None' : pad && valueOfPad(boardPart, pad);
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
        const candidates = next.parts.filter(p => isLinked(setup.link, p) &&
            (!p.block || !ids.has(p.block)));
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
            next = wirePower(next, catalogue, part.id, setup.link, true);
            next = applyValues(next, context, part.id, setup.link, setup.values, valuesOfPart(next, context, part,
                setup.link));
            return;
        }
        const partId = partFor(setup.link, setup.values);
        if (!catalogue[partId]) return;
        const added = addPart(next, catalogue, partId);
        next = added.diagram;
        const name = nameFor(next, catalogue[partId], keyOf(setup.link, setup.values));
        if (name) next = renamePart(next, added.id, name);
        next = Object.assign({}, next, {
            parts: next.parts.map(p => (p.id === added.id ? Object.assign({}, p, {block: setup.id}) : p))
        });
        next = wirePower(next, catalogue, added.id, setup.link);
        next = applyValues(next, context, added.id, setup.link, setup.values, null);
    });
    return next;
};

/**
 * The change of an enable block that a part's new wires ask for. An SPI bus has the pins its enable block says, so
 * wires to other pins change that block, or need one more when the bus has other parts too.
 * @param {object} before - the diagram when last in step
 * @param {object} diagram - the diagram now
 * @param {object} context - `catalogue`, `manifest`, `enabledSpi`
 * @param {object} placed - the placed part
 * @param {Array.<object>} setups - the setup blocks
 * @param {?object} setup - the part's own setup block, or null when it gets one now
 * @returns {?object} `{type: 'enable', protocol, number, pins}`, or null when the program's buses fit the wires
 */
const enableChange = (before, diagram, context, placed, setups, setup) => {
    const wired = busWiring(diagram, context, placed);
    if (!wired || wired.protocol !== 'spi' || busOfPins(context, wired.pins, 'spi') !== null) return null;
    const old = before.parts.find(p => p.id === placed.id);
    const was = old && busWiring(before, context, old);
    const values = Object.values(wired.pins);
    if (was && BUS_WIRES.spi.every(wire => was.pins[wire] === wired.pins[wire])) return null;
    const {manifest} = context;
    const takesSpi = value => manifest.pins.some((pin, i) => (pin.capabilities || []).includes('spi') &&
        String(typeof pin.id === 'undefined' ? i : pin.id) === value);
    if (new Set(values).size < values.length || !values.every(takesSpi)) return null;
    const enabled = enabledBuses(context, 'spi');
    const own = setup ? setup.values[setup.link.link.bus] : null;
    const shared = setups.some(s => s !== setup && s.link.link.bus && s.values[s.link.link.bus] === own &&
        busOfPart(context.catalogue[s.link.link.part] || {pins: {}})?.protocol === 'spi');
    const change = {type: 'enable', protocol: 'spi', pins: wired.pins};
    if (own && /^\d+$/.test(own) && !shared) return Object.assign(change, {number: own});
    const count = (manifest.engines && manifest.engines.spi && manifest.engines.spi.count) || 0;
    for (let n = 1; n <= count; n++) {
        if (!enabled[n]) return Object.assign(change, {number: String(n)});
    }
    return null;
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
 *     `{type: 'enable', protocol, number, pins}` (the enable block of a bus: its pins, made when there is none),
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
            const {bus} = setup.link.link;
            const enable = bus ? enableChange(before, diagram, context, placed, setups, setup) : null;
            if (enable) {
                out.push(enable);
                if (enable.number !== setup.values[bus]) changes[bus] = enable.number;
            }
            if (Object.keys(changes).length) out.push({type: 'set', block: placed.block, values: changes});
            return;
        }
        if (old) return;
        const link = links.find(l => isLinked(l, placed));
        if (!link) return;
        const values = valuesOfPart(diagram, context, placed, link);
        const change = {type: 'create', instance: placed.id, link, values};
        const enable = link.link.bus ? enableChange(before, diagram, context, placed, setups, null) : null;
        if (enable) {
            out.push(enable);
            values[link.link.bus] = enable.number;
        }
        // A copy of a numbered part (expander 1) becomes the next number no other part of the pack has.
        const param = link.link.key && link.link.params && link.link.params[link.link.key];
        const definition = param && context.catalogue[placed.part] && context.catalogue[placed.part].params &&
            context.catalogue[placed.part].params[param];
        if (definition && definition.type === 'number') {
            const taken = new Set(diagram.parts
                .filter(p => p !== placed && isLinked(link, p))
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
 * The arguments that a change of revision in the setup blocks leaves wrong: a pin that may be left out, and that the
 * new part does not have, is `None`.
 * @param {object} diagram - the diagram, already changed
 * @param {object} context - `catalogue`
 * @param {Map<string, object>} before - the setup blocks' values when last in step, by block id
 * @param {Array.<object>} setups - the setup blocks now (`readSetups`)
 * @returns {Array.<object>} `{type: 'set', block, values}`
 */
const revisionChanges = (diagram, context, before, setups) => {
    const out = [];
    setups.forEach(setup => {
        const {variant, supply = [], pins = {}} = setup.link.link;
        const was = before.get(setup.id);
        if (!variant || (was && was[variant] === setup.values[variant])) return;
        const placed = diagram.parts.find(p => p.block === setup.id);
        const part = placed && context.catalogue[placed.part];
        if (!part) return;
        const wrong = supply.filter(name => !part.pins[pins[name]] && setup.values[name] !== null &&
            setup.values[name] !== 'None');
        if (wrong.length) {
            out.push({type: 'set', block: setup.id, values: Object.fromEntries(wrong.map(name => [name, 'None']))});
        }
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
    const linked = new Set(links.flatMap(partsOf));
    const out = new Set();
    diagram.parts.forEach(placed => {
        if (placed.extension || !linked.has(placed.part)) return;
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
    BUS_WIRES,
    applyValues,
    blockChangesForDiagram,
    blockType,
    busOfPart,
    busOfPins,
    busPins,
    diagramForBlocks,
    greyedBlocks,
    greyedNote,
    greyReasons,
    isLinked,
    keyOf,
    linkToParts,
    linksOf,
    padOfValue,
    partsOf,
    revisionChanges,
    readArgument,
    readSetups,
    rewire,
    underHat,
    unusedParts,
    valuesOfPart,
    wirePower,
    writeArgument
};
