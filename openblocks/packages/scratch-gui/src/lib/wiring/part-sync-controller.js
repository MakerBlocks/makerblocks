/**
 * OpenBlock / MakerBlocks: keeps the setup blocks of the Code tab and their parts on the Wiring tab in step
 * (`part-sync.js` says what changes; this applies it). It listens to the Blockly workspace and to the diagram in
 * Redux, works out the change on the other side, and greys out the blocks and the parts that are not in use.
 *
 * Both sides are compared with what they were when last in step, so a change it makes itself comes back as no
 * change. A project or a sprite that is loaded is taken as it is: nothing is placed or removed for it.
 */
import {bundledPartsFor, bundledRules, diagramCatalogue, parsePartReference} from '@makerblocks/boards';

import {variantState} from '../boards/variants';
import {BOARD_INSTANCE, diagramToSave, ensureBoard} from './diagram';
import {
    BUS_WIRES, UNUSED, blockChangesForDiagram, diagramForBlocks, greyReasons, greyedNote, linkToParts, linksOf,
    isLinked, partsOf, readArgument, readSetups, revisionChanges, unusedParts, writeArgument
} from './part-sync';
import {setBlockNote} from '../makerblocks-block-notes';

/**
 * Every part reference (`@instance:pin`) a block's own fields and its shadows' fields hold.
 * @param {object} block - a Blockly block
 * @returns {Array.<string>} the references
 */
const referencesOf = block => {
    const out = [];
    const take = b => b.inputList.forEach(input => input.fieldRow.forEach(field => {
        const value = field.getValue && field.getValue();
        if (typeof value === 'string' && parsePartReference(value)) out.push(value);
    }));
    take(block);
    block.inputList.forEach(input => {
        const target = input.connection && input.connection.targetBlock();
        if (target && target.isShadow()) take(target);
    });
    return out;
};

/** What the enable blocks call a bus's wires, where it is not the wire's own name. */
const WIRE_ARGUMENTS = {sck: ['sck', 'clk']};

/**
 * The board's blocks that enable a bus.
 * @param {object} board - the board registry entry (`manifest`, `blocks`, `deviceId`)
 * @returns {Array.<object>} per block: `type`, `protocol`, `number` (the bus number's argument), `wires` (wire -> its
 *     argument) and `holders` (argument -> how it is held)
 */
const enableBlocks = board => {
    const out = [];
    (board.blocks.categories || []).forEach(category => {
        category.blocks.forEach(block => {
            // `{provides: 'spi', number: 'N'}`: the protocol, and the argument with the bus number.
            const {provides: protocol, number} = (block !== '---' && block.engine) || {};
            if (!protocol || !BUS_WIRES[protocol]) return;
            const args = Object.keys(block.arguments || {});
            const wires = {};
            BUS_WIRES[protocol].forEach(wire => {
                wires[wire] = args.find(a => (WIRE_ARGUMENTS[wire] || [wire]).includes(a.toLowerCase()));
            });
            if (!Object.values(wires).every(Boolean)) return;
            const holder = name => {
                const argument = block.arguments[name];
                const menu = argument.menu && category.menus ? category.menus[argument.menu] : null;
                if (argument.menu && !(menu && menu.acceptReporters)) return {kind: 'field', field: null};
                return {kind: 'shadow', field: argument.menu || (argument.type === 'number' ? 'NUM' : 'TEXT')};
            };
            const holders = {};
            [number, ...Object.values(wires)].forEach(name => {
                holders[name] = holder(name);
            });
            out.push({
                type: `${board.deviceId}_${category.id}_${block.opcode}`,
                protocol,
                number,
                wires,
                holders
            });
        });
    });
    return out;
};

/**
 * The buses the program sets up with an enable block.
 * @param {object} workspace - the Blockly workspace
 * @param {object} board - the board registry entry
 * @returns {{i2c: object, spi: object}} per protocol: bus number -> its pins (wire -> menu value)
 */
const enabledBuses = (workspace, board) => {
    const out = {i2c: {}, spi: {}};
    enableBlocks(board).forEach(({type, protocol, number, wires, holders}) => {
        workspace.getBlocksByType(type, false).forEach(b => {
            const n = readArgument(b, number, holders[number]);
            const pins = {};
            Object.entries(wires).forEach(([wire, name]) => {
                pins[wire] = readArgument(b, name, holders[name]);
            });
            if (n !== null && Object.values(pins).every(value => value !== null)) out[protocol][n] = pins;
        });
    });
    return out;
};

/**
 * The bus numbers whose enable block is new or has other pins.
 * @param {{i2c: object, spi: object}} before - the buses when last in step
 * @param {{i2c: object, spi: object}} now - the buses now
 * @returns {{i2c: Array.<string>, spi: Array.<string>}} per protocol, the bus numbers
 */
const movedBuses = (before, now) => {
    const out = {};
    Object.keys(now).forEach(protocol => {
        out[protocol] = Object.keys(now[protocol]).filter(n => {
            const was = before[protocol][n];
            return !was || Object.entries(now[protocol][n]).some(([wire, value]) => was[wire] !== value);
        });
    });
    return out;
};

class PartSyncController {
    /**
     * @param {object} options - what it works with
     * @param {object} options.ScratchBlocks - the Blockly module
     * @param {object} options.vm - the VM
     * @param {function(): ?object} options.getBoard - the board registry entry in use, or null
     * @param {function(): object} options.getDiagram - the diagram in Redux
     * @param {function(object): void} options.changeDiagram - one undo step on the Wiring tab
     * @param {function(object): void} options.settleDiagram - a change of the diagram without an undo step
     * @param {function(Array.<string>): void} options.setUnusedParts - the parts to grey out on the Wiring tab
     * @param {function(): ?string} options.getToolboxXML - the palette's XML (a new setup block's default shadows)
     */
    constructor (options) {
        Object.assign(this, options);
        this.workspace = null;
        this.diagram = null;
        this.before = new Map();
        this.buses = {i2c: {}, spi: {}};
        this.graveyard = new Map();
        this.blockGraveyard = new Map();
        this.greyed = new Set();
        this.unused = '';
        this.listener = event => this.onEvent(event);
        // Parts placed on the Wiring tab whose pack is still loading: their setup blocks come once it is there.
        this.pending = new Set();
        this.onPackAdded = () => this.createPending(0);
    }

    /**
     * The diagram now. Redux hands a change to the editor's props only when it next renders, so a change made
     * here is what counts until the props have it.
     * @returns {?object} the diagram
     */
    current () {
        const diagram = this.getDiagram();
        if (this.dispatched && diagram === this.dispatchedOver) return this.dispatched;
        return diagram;
    }

    /**
     * Hands a changed diagram to Redux (and the VM, which saves it: the Wiring tab may be closed).
     * @param {object} diagram - the new diagram
     * @param {boolean} undoable - one undo step on the Wiring tab, else a quiet adjustment
     */
    publish (diagram, undoable) {
        this.dispatchedOver = this.getDiagram();
        this.dispatched = diagram;
        this.diagram = diagram;
        if (undoable) this.changeDiagram(diagram);
        else this.settleDiagram(diagram);
        this.vm.setWiring(diagramToSave(diagram));
    }

    /**
     * Starts listening to a workspace.
     * @param {object} workspace - the Blockly workspace
     */
    attach (workspace) {
        this.workspace = workspace;
        workspace.addChangeListener(this.listener);
        this.vm.on('PACK_ADDED', this.onPackAdded);
    }

    detach () {
        if (this.workspace) this.workspace.removeChangeListener(this.listener);
        this.vm.removeListener('PACK_ADDED', this.onPackAdded);
        this.workspace = null;
        clearTimeout(this.retry);
    }

    /**
     * What the board and its packs say: the links and the context the diagram changes need.
     * @returns {?object} `{board, links, context}`, or null without a board
     */
    state () {
        const board = this.getBoard();
        if (!board || !this.workspace || !this.current()) return null;
        const entries = this.vm.runtime.packs ? this.vm.runtime.packs.forBoard(board.id) : [];
        const links = linksOf(entries, board.deviceId);
        const {variant} = variantState(this.vm, board.deviceId);
        const catalogue = diagramCatalogue(this.current(), bundledPartsFor(board.manifest, variant));
        const buses = enabledBuses(this.workspace, board);
        const context = {
            catalogue,
            manifest: board.manifest,
            enabledI2c: buses.i2c,
            enabledSpi: buses.spi,
            movedBuses: movedBuses(this.buses, buses),
            graveyard: this.graveyard
        };
        return {board, links, buses, context};
    }

    /**
     * A workspace or a project was loaded: what it has now is in step, whatever it is.
     */
    loaded () {
        const state = this.state();
        if (!state) return;
        const setups = readSetups(this.workspace, state.links);
        this.before = new Map(setups.map(s => [s.id, s.values]));
        this.buses = state.buses;
        this.diagram = this.current();
        this.link(state, setups);
        this.regrey(state);
    }

    /**
     * Joins the setup blocks that have no part to the parts of their kind that have no setup block (a project or
     * a kit loaded): a quiet change of the diagram, no undo step.
     * @param {object} state - links and context
     * @param {Array.<object>} setups - the setup blocks
     */
    link (state, setups) {
        const diagram = this.current();
        const linked = linkToParts(diagram, state.context, setups, setups);
        if (linked !== diagram) this.publish(linked, false);
    }

    onEvent (event) {
        if (event.isUiEvent || this.applying) return;
        // What follows from the change is undone with it.
        this.eventGroup = event.group || '';
        if (this.scheduled) return;
        this.scheduled = true;
        // Blockly fires a drag as several events: the change is read once they are all in.
        setTimeout(() => {
            this.scheduled = false;
            this.blocksChanged();
        });
    }

    /**
     * The program changed: the diagram follows.
     */
    blocksChanged () {
        const state = this.state();
        if (!state) return;
        const setups = readSetups(this.workspace, state.links);
        let diagram = this.current();
        const board = state.board;
        // The board is placed when the Wiring tab first opens; a part wired before that needs it now.
        if (setups.some(s => !this.before.has(s.id)) && !diagram.parts.some(p => p.id === BOARD_INSTANCE) &&
            state.context.catalogue[board.id]) {
            diagram = ensureBoard(diagram, state.context.catalogue, board.id, bundledRules());
        }
        const next = diagramForBlocks(diagram, state.context, this.before, setups);
        const revised = revisionChanges(next, state.context, this.before, setups);
        this.before = new Map(setups.map(s => [s.id, s.values]));
        this.buses = state.buses;
        if (next === this.current()) this.diagram = next;
        else this.publish(next, true);
        if (revised.length) this.apply(revised, state, this.eventGroup);
        this.regrey(state);
    }

    /**
     * The diagram changed (on the Wiring tab, or an undo there): the program follows.
     * @param {string} source - where the diagram came from (`project`, `auto`, `user`)
     * @param {?object} previous - the diagram before, when nothing here has seen one yet
     */
    diagramChanged (source, previous) {
        const diagram = this.current();
        if (diagram === this.diagram) return;
        if (!this.diagram) this.diagram = previous || null;
        const state = this.state();
        if (!state) {
            this.diagram = diagram;
            return;
        }
        if (source !== 'user' || !this.diagram) {
            // A project loaded, or the board placed: taken as it is, its parts joined to their setup blocks.
            this.diagram = diagram;
            this.link(state, readSetups(this.workspace, state.links));
            this.regrey(state);
            return;
        }
        const setups = readSetups(this.workspace, state.links);
        const before = this.diagram;
        const changes = blockChangesForDiagram(before, diagram, state.context, state.links, setups);
        this.diagram = diagram;
        // A part of a pack that is not loaded yet (the Wiring tab loads it once the part is placed).
        diagram.parts.forEach(placed => {
            const part = state.context.catalogue[placed.part];
            if (!placed.block && !placed.extension && part && part.pack &&
                !before.parts.some(p => p.id === placed.id) &&
                !state.links.some(l => partsOf(l).includes(placed.part))) this.pending.add(placed.id);
        });
        if (changes.length) this.apply(changes, state);
        this.regrey(state);
    }

    /**
     * Gives the parts that waited for their pack their setup blocks, once the pack and its blocks are there.
     * @param {number} tries - how often it has waited for the blocks so far
     */
    createPending (tries) {
        clearTimeout(this.retry);
        if (!this.pending.size) return;
        const state = this.state();
        if (!state) return;
        const diagram = this.current();
        const waiting = diagram.parts.filter(p => this.pending.has(p.id) && !p.block);
        const ready = waiting.filter(p => state.links.some(l => isLinked(l, p) &&
            this.ScratchBlocks.Blocks[l.setupType] && this.paletteBlock(l.setupType)));
        if (ready.length < waiting.length && tries < 50) {
            // The palette gets the pack's blocks a moment after the pack.
            this.retry = setTimeout(() => this.createPending(tries + 1), 100);
            return;
        }
        this.pending.clear();
        const ids = new Set(waiting.map(p => p.id));
        const without = Object.assign({}, diagram, {parts: diagram.parts.filter(p => !ids.has(p.id))});
        const setups = readSetups(this.workspace, state.links);
        const changes = blockChangesForDiagram(without, diagram, state.context, state.links, setups)
            .filter(change => change.type === 'create' && this.ScratchBlocks.Blocks[change.link.setupType]);
        this.diagram = diagram;
        if (changes.length) this.apply(changes, state);
        this.regrey(state);
    }

    /**
     * Makes the block changes on the workspace, as one undo step of the Code tab.
     * @param {Array.<object>} changes - from `blockChangesForDiagram`
     * @param {object} state - links and context
     * @param {string} [undoGroup] - the undo step it belongs to; else one of its own
     */
    apply (changes, state, undoGroup = '') {
        const {ScratchBlocks, workspace} = this;
        const group = undoGroup || ScratchBlocks.utils.idGenerator.genUid();
        ScratchBlocks.Events.setGroup(group);
        let diagram = this.diagram;
        try {
            changes.forEach(change => {
                if (change.type === 'remove') {
                    const block = workspace.getBlockById(change.block);
                    if (!block) return;
                    this.blockGraveyard.set(change.block, ScratchBlocks.Xml.blockToDom(block, true));
                    block.dispose(true);
                } else if (change.type === 'restore') {
                    const dom = this.blockGraveyard.get(change.block);
                    if (dom) {
                        ScratchBlocks.Xml.domToBlock(dom, workspace);
                        this.blockGraveyard.delete(change.block);
                    }
                } else if (change.type === 'set') {
                    const block = workspace.getBlockById(change.block);
                    const link = state.links.find(l => block && l.setupType === block.type);
                    if (!block || !link) return;
                    Object.entries(change.values).forEach(([name, value]) => {
                        if (link.args[name]) writeArgument(block, name, link.args[name], value);
                    });
                } else if (change.type === 'enable') {
                    this.enableBus(change, state);
                } else if (change.type === 'create') {
                    const id = this.createSetup(change, state);
                    if (id) {
                        diagram = Object.assign({}, diagram, {
                            parts: diagram.parts.map(p => (p.id === change.instance ?
                                Object.assign({}, p, {block: id},
                                    change.config ? {config: Object.assign({}, p.config, change.config)} : {}) :
                                p))
                        });
                    }
                }
            });
        } finally {
            ScratchBlocks.Events.setGroup(false);
        }
        this.before = new Map(readSetups(workspace, state.links).map(s => [s.id, s.values]));
        this.buses = enabledBuses(workspace, state.board);
        if (diagram !== this.diagram) this.publish(diagram, false);
    }

    /**
     * Gives a bus's enable block the pins a part is wired to; without one it puts one in the program, first in the
     * script the setup blocks are in.
     * @param {object} change - `{protocol, number, pins}`
     * @param {object} state - links and context
     */
    enableBus (change, state) {
        const {ScratchBlocks, workspace} = this;
        const enable = enableBlocks(state.board).find(e => e.protocol === change.protocol);
        if (!enable) return;
        const write = (block, name, value) => writeArgument(block, name, enable.holders[name], value);
        let block = workspace.getBlocksByType(enable.type, false)
            .find(b => readArgument(b, enable.number, enable.holders[enable.number]) === change.number);
        if (!block) {
            const dom = this.paletteBlock(enable.type);
            if (!dom) return;
            block = ScratchBlocks.Xml.domToBlock(dom, workspace);
            write(block, enable.number, change.number);
            const setup = readSetups(workspace, state.links).find(s => s.active);
            const hat = setup ? workspace.getBlockById(setup.id).getRootBlock() : this.beginHats(state)[0];
            if (hat && block.previousConnection) {
                hat.nextConnection.connect(block.previousConnection);
            } else {
                const {x, y} = this.freeSpot();
                block.moveBy(x, y);
            }
        }
        Object.entries(change.pins).forEach(([wire, value]) => write(block, enable.wires[wire], value));
    }

    /**
     * Puts a setup block in the program for a part placed on the diagram: at the end of the first "when board
     * starts" script, or under a new one.
     * @param {object} change - `{instance, link, values}`
     * @param {object} state - links and context
     * @returns {?string} the new block's id
     */
    createSetup (change, state) {
        const {ScratchBlocks, workspace} = this;
        // The block with its default shadows, as the palette has it.
        const dom = this.paletteBlock(change.link.setupType);
        let block;
        if (dom) {
            block = ScratchBlocks.Xml.domToBlock(dom, workspace);
        } else {
            block = workspace.newBlock(change.link.setupType);
            block.initSvg();
            block.render();
        }
        return block ? this.placeSetup(block, change, state) : null;
    }

    /**
     * A block as the palette offers it (the toolbox's XML), with its default shadows.
     * @param {string} type - the block type
     * @returns {?Element} a copy of the block's XML, or null when the palette does not have it
     */
    paletteBlock (type) {
        const toolbox = this.getToolboxXML ? this.getToolboxXML() : null;
        if (!toolbox) return null;
        const dom = this.ScratchBlocks.utils.xml.textToDom(toolbox);
        const found = Array.from(dom.getElementsByTagName('block')).find(b => b.getAttribute('type') === type);
        if (!found) return null;
        const copy = found.cloneNode(true);
        ['x', 'y', 'id'].forEach(name => copy.removeAttribute(name));
        return copy;
    }

    placeSetup (block, change, state) {
        Object.entries(change.values).forEach(([name, value]) => {
            if (change.link.args[name]) writeArgument(block, name, change.link.args[name], value);
        });
        const at = this.setupConnection(state);
        if (at && block.previousConnection) {
            // A block already there moves down under the new one.
            at.connect(block.previousConnection);
        } else {
            const {x, y} = this.freeSpot();
            block.moveBy(x, y);
        }
        return block.id;
    }

    /**
     * Where a new setup block goes: in the "when board starts" script that has setup blocks already, else in the
     * top one, after the last setup block of the script, else straight under the hat: before the blocks that use
     * the part, and never after a loop that does not end.
     * @param {object} state - links and context
     * @returns {?object} the connection to plug it into, or null when no script starts with the board
     */
    setupConnection (state) {
        const hats = this.beginHats(state);
        if (!hats.length) return null;
        const setupTypes = new Set(state.links.map(l => l.setupType));
        const lastSetup = hat => {
            let last = null;
            for (let b = hat.getNextBlock(); b; b = b.getNextBlock()) {
                if (setupTypes.has(b.type)) last = b;
            }
            return last;
        };
        const withSetups = hats.find(hat => lastSetup(hat));
        const after = withSetups ? lastSetup(withSetups) : hats[0];
        return after.nextConnection;
    }

    /**
     * The "when board starts" hats of the workspace that run, from the top.
     * @param {object} state - links and context
     * @returns {Array.<object>} the hat blocks
     */
    beginHats (state) {
        const opcodes = (state.board.blocks.hats || []).filter(h => h.python && h.python.hat &&
            h.python.hat.kind === 'begin').map(h => h.opcode);
        const hats = [];
        opcodes.forEach(opcode => hats.push(...this.workspace.getBlocksByType(opcode, false)
            .filter(b => !b.isInFlyout && (typeof b.isEnabled !== 'function' || b.isEnabled()))));
        const at = b => b.getRelativeToSurfaceXY();
        return hats.sort((a, b) => (at(a).y - at(b).y) || (at(a).x - at(b).x));
    }

    freeSpot () {
        const tops = this.workspace.getTopBlocks(false);
        if (!tops.length) return {x: 40, y: 40};
        const bottom = Math.max(...tops.map(b => {
            const xy = b.getRelativeToSurfaceXY();
            return xy.y + b.getHeightWidth().height;
        }));
        return {x: 40, y: bottom + 40};
    }

    /**
     * Greys out the blocks and parts that are not in use (`greyReasons`, `unusedParts`), says why in the blocks'
     * tooltips and tells the VM, so that they do nothing while the program runs in the editor either.
     * @param {object} state - links and context
     */
    regrey (state) {
        const {ScratchBlocks, workspace} = this;
        const diagram = this.current();
        const setups = readSetups(workspace, state.links);
        const code = this.vm.wiringCode ? this.vm.wiringCode() : null;
        const partOfReference = ref => {
            if (code) {
                const expanderPin = code.expanderPins.find(p => p.ref === ref);
                if (expanderPin) return expanderPin.instance;
                const pin = code.pins.find(p => p.ref === ref);
                if (pin && pin.expanderPin) {
                    const expander = code.expanderPins.find(p => p.ref === pin.expanderPin);
                    if (expander) return expander.instance;
                }
            }
            const reference = parsePartReference(ref);
            return reference ? reference.instance : null;
        };
        const blocks = [];
        workspace.getAllBlocks(false).forEach(block => {
            if (block.isShadow()) return;
            const link = state.links.find(l => Object.hasOwn(l.uses, block.type));
            let key = null;
            if (link) {
                const holder = link.uses[block.type];
                key = holder ? readArgument(block, link.link.key, holder) : '';
            }
            blocks.push({id: block.id, type: block.type, key, refs: referencesOf(block)});
        });
        const reasons = greyReasons(diagram, state.links, setups, blocks, partOfReference);
        const greyed = new Set(reasons.keys());
        const say = this.vm.runtime && this.vm.runtime.sayText ? this.vm.runtime.sayText : (text => text);
        // What each greyed block gives while the program runs in the editor (as in the uploaded program).
        const kinds = {};
        const wasRecording = ScratchBlocks.Events.isEnabled();
        if (wasRecording) ScratchBlocks.Events.disable();
        try {
            workspace.getAllBlocks(false).forEach(block => {
                if (block.isShadow()) return;
                const reason = reasons.get(block.id);
                const grey = Boolean(reason);
                if (grey !== block.hasDisabledReason(UNUSED)) block.setDisabledReason(grey, UNUSED);
                setBlockNote(block, 'unused', reason ? greyedNote(reason, diagram, say) : null);
                if (reason) kinds[block.id] = greyedKind(block);
            });
        } finally {
            if (wasRecording) ScratchBlocks.Events.enable();
        }
        if (this.vm.setGreyedBlocks && this.vm.editingTarget) {
            this.vm.setGreyedBlocks(this.vm.editingTarget.id, kinds);
        }
        this.greyed = greyed;
        const unused = [...unusedParts(diagram, state.links, setups)].sort();
        if (unused.join(',') !== this.unused) {
            this.unused = unused.join(',');
            this.setUnusedParts(unused);
        }
    }
}

/**
 * What a greyed-out block gives while it runs: nothing (a statement), false (a condition) or 0.
 * @param {object} block - a Blockly block
 * @returns {string} `statement`, `boolean` or `value`
 */
const greyedKind = block => {
    if (!block.outputConnection) return 'statement';
    const check = block.outputConnection.getCheck ? block.outputConnection.getCheck() : null;
    return check && check.includes('Boolean') ? 'boolean' : 'value';
};

/**
 * How many blocks of a workspace are greyed out (`part-sync.js`): the upload says so before it goes on.
 * @param {object} workspace - the Blockly workspace
 * @returns {number} the count
 */
const greyedCount = workspace => (workspace ?
    workspace.getAllBlocks(false).filter(b => b.hasDisabledReason && b.hasDisabledReason(UNUSED)).length : 0);

export {PartSyncController, enableBlocks, enabledBuses, greyedCount};
