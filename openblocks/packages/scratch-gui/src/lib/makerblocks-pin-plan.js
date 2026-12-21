/**
 * OpenBlock / MakerBlocks: the pin plan of the workspace (docs/design-engines-and-packs.md decision 5). Every block
 * that claims a header pin or refers to an engine ("enable I2C #1 SDA [IO6] SCL [IO7]", "set digital pin [IO6]",
 * "BMP280 on I2C [#2]", "play tone") is read from the Blockly workspace; `computePinPlan` (@makerblocks/boards) says
 * which blocks conflict (a pin owned by two engines, an engine nobody enabled, a sound block without an output).
 * The result feeds the badge machinery (a conflicting block shows ✗ with the reason as its tooltip) and the upload
 * gate (`pinPlanReasons`).
 *
 * What the board says about a pin (its note: the BOOT button, the bootloader's serial port, the battery's power
 * hold; `pinAdvice`) and what the wiring diagram has on it are warnings: the block shows ⚠ with them in its
 * tooltip, the pin's dropdown turns orange (red for an error), and choosing such a pin in a dropdown says why in a
 * toast (`announcePinAdvice`). Errors among them stop the upload like any other problem of the plan.
 *
 * The project's wiring diagram is part of the plan (docs/design-wiring.md decision 36, `computeWiredPinPlan`): a
 * block that names a placed part claims the pin the part is wired to, and a bus the wires imply is an engine
 * without an enable block. `wiringForGenerator` hands the same reading to the Python generator.
 */
import {
    adviceLevel, computeWiredPinPlan, expanderPinCode, parsePartReference, pinAdvice, pinOfValue, planMeta,
    wiredPartNames, wiredPinAdvice
} from '@makerblocks/boards';

import {announcePinAdvice} from './makerblocks-toast';

let currentPlan = null;
let currentMeta = null;
let metaSource = null;

/**
 * The board the VM has loaded, from its registry.
 * @param {object} vm - the VM
 * @returns {?object} the board registry entry
 */
const boardOf = vm => {
    const checker = vm && vm.runtime && vm.runtime.capabilities;
    return checker && typeof checker.board === 'function' ? checker.board() : null;
};

/**
 * The plan metadata of the board's blocks and of its packs' blocks, cached per (board, packs) combination.
 * @param {object} vm - the VM
 * @param {object} board - the board registry entry
 * @returns {object} opcode -> PlanBlockMeta
 */
const metaFor = (vm, board) => {
    const packs = vm.runtime.packs ? vm.runtime.packs.forBoard(board.id) : [];
    const deviceId = board.deviceId || board.manifest.deviceId;
    const key = [deviceId, board.blocks, ...packs.map(p => p.blocks)];
    if (metaSource && metaSource.length === key.length && metaSource.every((v, i) => v === key[i])) return currentMeta;
    const meta = planMeta(board.blocks, deviceId);
    packs.forEach(pack => Object.assign(meta, planMeta(pack.blocks, deviceId)));
    currentMeta = meta;
    metaSource = key;
    return meta;
};

/**
 * The text of an argument of a block instance: a field of the block, the field of the shadow block in its input,
 * or null when a non-shadow reporter feeds the input.
 * @param {object} block - a Blockly block
 * @param {string} name - the argument name
 * @returns {?string} the text
 */
const argumentText = (block, name) => {
    const field = block.getField(name);
    if (field) return String(field.getValue());
    const input = block.getInput(name);
    if (!input || !input.connection) return null;
    const target = input.connection.targetBlock();
    if (!target) return null;
    if (!target.isShadow()) return null;
    const fields = [];
    target.inputList.forEach(inp => inp.fieldRow.forEach(f => {
        if (f.name) fields.push(f);
    }));
    return fields.length ? String(fields[0].getValue()) : null;
};

/**
 * The workspace's blocks as the plan reads them.
 * @param {object} workspace - the main workspace
 * @param {object} meta - opcode -> PlanBlockMeta
 * @returns {Array<object>} PlanBlock entries for the blocks the plan knows
 */
const planBlocksOf = (workspace, meta) => {
    const out = [];
    workspace.getAllBlocks(false).forEach(block => {
        if (block.isShadow()) return;
        const m = meta[block.type];
        if (!m) return;
        const fields = {};
        const names = new Set([...Object.keys(m.pins), ...Object.keys(m.engines)]);
        if (m.provides) names.add(m.provides.number);
        names.forEach(name => {
            fields[name] = argumentText(block, name);
        });
        out.push({id: block.id, type: block.type, fields});
    });
    return out;
};

/**
 * Recompute the plan of a workspace.
 * @param {object} workspace - the main workspace
 * @param {object} vm - the VM
 * @returns {?object} the plan, or null without a board
 */
const computeWorkspacePlan = (workspace, vm) => {
    const board = boardOf(vm);
    if (!board || !workspace || typeof workspace.getAllBlocks !== 'function') {
        currentPlan = null;
        return null;
    }
    const meta = metaFor(vm, board);
    currentPlan = computeWiredPinPlan(planBlocksOf(workspace, meta), meta, board.manifest, vm.wiringCode());
    return currentPlan;
};

/**
 * What the wiring contributes to the program of a workspace, for the generator (`generator.wiring`): the board
 * pin behind every part a pin menu can name, the enable blocks the wiring stands in for, and the packs' code
 * for the pins an I/O expander adds (`expanderPinCode`).
 * @param {object} workspace - the workspace being generated
 * @param {object} vm - the VM
 * @returns {?{pins: object, engines: Array<object>, expanderPins: object}} the reading, or null without a board
 */
const wiringForGenerator = (workspace, vm) => {
    const board = boardOf(vm);
    if (!board || !workspace || typeof workspace.getAllBlocks !== 'function') return null;
    const code = vm.wiringCode();
    const meta = metaFor(vm, board);
    const plan = computeWiredPinPlan(planBlocksOf(workspace, meta), meta, board.manifest, code);
    const pins = {};
    code.pins.forEach(pin => {
        pins[pin.ref] = pin.boardPin;
    });
    const engines = plan.wired
        .filter(engine => engine.block)
        .map(engine => ({type: engine.block.type, fields: engine.block.fields}));
    const providers = {};
    (vm.runtime.packs ? vm.runtime.packs.forBoard(board.id) : []).forEach(pack => {
        if (pack.blocks && pack.blocks.pinProvider) providers[pack.id] = pack.blocks.pinProvider;
    });
    return {pins, engines, expanderPins: expanderPinCode(code, plan.wired, providers)};
};

/**
 * Show what the dropdowns of a workspace hold as the menus name it now: a block that names a placed part reads
 * "Servo 1 (IO6)" once the diagram is there, and the part's new name after it was renamed; a block that holds a
 * pin reads what is wired to it ("IO6 (Servo 1)"); another version of the board (micro:bit V1 or V2) says other
 * things about its pins. A dropdown keeps the list it was built with until it is opened, so the lists of every
 * dropdown that is filled when it opens are made again here.
 * @param {object} workspace - the main workspace
 */
const refreshDropdownTexts = workspace => {
    workspace.getAllBlocks(false).forEach(block => {
        block.inputList.forEach(input => input.fieldRow.forEach(field => {
            if (typeof field.isOptionListDynamic !== 'function' || !field.isOptionListDynamic()) return;
            field.getOptions(false);
            field.doValueUpdate_(field.getValue());
            field.forceRerender();
        }));
    });
};

/**
 * The warnings of a block in the current plan: what the board says about its pins, and what is wired to them.
 * @param {string} blockId - a block id
 * @returns {Array<string>} warnings (empty when none)
 */
const pinPlanWarnings = blockId => (currentPlan && currentPlan.warnings && currentPlan.warnings[blockId]) || [];

/**
 * The problems of a block in the current plan.
 * @param {string} blockId - a block id
 * @returns {Array<string>} problems (empty when none)
 */
const pinPlanIssues = blockId => (currentPlan && currentPlan.issues[blockId]) || [];

/**
 * Why the upload cannot start because of the pin plan: one line per conflicting block.
 * @returns {Array<string>} reasons (empty when the plan is clean)
 */
const pinPlanReasons = () => {
    if (!currentPlan) return [];
    const texts = [];
    Object.values(currentPlan.issues).forEach(list => list.forEach(text => {
        if (!texts.includes(text)) texts.push(text);
    }));
    return texts;
};

/** The current plan (tests and diagnostics). */
const currentPinPlan = () => currentPlan;

/**
 * Forget the plan (a new workspace, a board change).
 */
const resetPinPlan = () => {
    currentPlan = null;
    currentMeta = null;
    metaSource = null;
};

const originalTooltips = new WeakMap();

/**
 * Show a block's plan problems and warnings as its tooltip, or restore its own tooltip when it has none.
 * @param {object} block - a Blockly block
 * @param {Array<string>} issues - its problems
 * @param {function(string): string} say - a text in the app's language (the VM's language pack)
 * @param {Array<string>} [warnings] - its warnings
 */
const applyIssueTooltip = (block, issues, say, warnings = []) => {
    if (typeof block.setTooltip !== 'function') return;
    if (issues.length || warnings.length) {
        if (!originalTooltips.has(block)) originalTooltips.set(block, block.tooltip);
        const parts = [];
        if (issues.length) parts.push(`${say('✗ Cannot upload:')}\n${issues.map(say).join('\n')}`);
        if (warnings.length) parts.push(`${say('⚠ Check the pins:')}\n${warnings.map(say).join('\n')}`);
        block.setTooltip(parts.join('\n\n'));
    } else if (originalTooltips.has(block)) {
        block.setTooltip(originalTooltips.get(block));
        originalTooltips.delete(block);
    }
};

/**
 * What a pin argument of a block is told about the pin it holds now: the board's note on the pin, whether the pin
 * can do what the block's menu asks, and (for a board pin rather than a part) the parts wired to it.
 * @param {object} manifest - the board's manifest
 * @param {object} code - the wiring diagram as the Code tab reads it (`vm.wiringCode()`)
 * @param {object} meta - the block's PlanBlockMeta
 * @param {string} name - the argument
 * @param {?string} value - the value it holds (a pin's menu value or a part reference)
 * @returns {Array<{level: string, text: string}>} the advice, empty for none
 */
const argumentAdvice = (manifest, code, meta, name, value) => {
    if (value === null || value === '' || value === 'None') return [];
    const use = meta.pins[name];
    if (parsePartReference(value)) {
        const part = code.pins.find(p => p.ref === value);
        return part && part.boardPin !== null ? pinAdvice(manifest, part.boardPin, use) : [];
    }
    const advice = pinAdvice(manifest, value, use);
    if (meta.provides) return advice;
    const pin = pinOfValue(manifest, value);
    const wired = wiredPinAdvice(pin ? pin.name : value, wiredPartNames(code).get(value) || []);
    return wired ? advice.concat([wired]) : advice;
};

/** The class a pin dropdown takes for each level of advice (css/makerblocks-badges.raw.css). */
const DROPDOWN_CLASSES = {
    warning: 'makerblocks-pin-warning',
    error: 'makerblocks-pin-error'
};

/**
 * The SVG of the dropdown that holds an argument: the menu's shadow block in the argument's input, or the field
 * on the block itself.
 * @param {object} block - a Blockly block
 * @param {string} name - the argument
 * @returns {?Element} the element to colour
 */
const dropdownElement = (block, name) => {
    const fieldOf = typeof block.getField === 'function' ? block.getField(name) : null;
    if (fieldOf && typeof fieldOf.getSvgRoot === 'function') return fieldOf.getSvgRoot();
    const input = typeof block.getInput === 'function' ? block.getInput(name) : null;
    const target = input && input.connection && input.connection.targetBlock();
    return target && target.isShadow() && typeof target.getSvgRoot === 'function' ? target.getSvgRoot() : null;
};

/**
 * Colour the pin dropdowns of a workspace by the advice for the pin each holds: orange for a warning, red for an
 * error, as before for a pin with nothing to say.
 * @param {object} workspace - the main workspace
 * @param {object} vm - the VM
 */
const colourPinDropdowns = (workspace, vm) => {
    const board = boardOf(vm);
    if (!board || !workspace || typeof workspace.getAllBlocks !== 'function') return;
    const meta = metaFor(vm, board);
    const code = vm.wiringCode();
    workspace.getAllBlocks(false).forEach(block => {
        if (block.isShadow() || !meta[block.type]) return;
        Object.keys(meta[block.type].pins).forEach(name => {
            const element = dropdownElement(block, name);
            if (!element || !element.classList) return;
            const level = adviceLevel(argumentAdvice(board.manifest, code, meta[block.type], name,
                argumentText(block, name)));
            Object.keys(DROPDOWN_CLASSES).forEach(key => {
                element.classList.toggle(DROPDOWN_CLASSES[key], key === level);
            });
        });
    });
};

/**
 * The block and argument a field change is about: a dropdown in a menu's shadow block belongs to the argument of
 * the block that holds the shadow; a dropdown on a block is the argument of its name.
 * @param {object} workspace - the main workspace
 * @param {object} event - a Blockly change event
 * @returns {?{block: object, name: string}} the block and the argument, or null
 */
const changedArgument = (workspace, event) => {
    const block = workspace.getBlockById(event.blockId);
    if (!block) return null;
    if (!block.isShadow()) return {block, name: event.name};
    const parent = block.getParent();
    if (!parent) return null;
    const input = parent.inputList.find(i => i.connection && i.connection.targetBlock() === block);
    return input ? {block: parent, name: input.name} : null;
};

/**
 * Say why a pin just chosen in a dropdown needs care: a toast with the advice, every time such a pin is chosen.
 * @param {object} workspace - the main workspace
 * @param {object} vm - the VM
 * @param {object} event - the change event of the dropdown
 * @returns {boolean} whether a toast was announced
 */
const announceChosenPin = (workspace, vm, event) => {
    const board = boardOf(vm);
    if (!board || event.oldValue === event.newValue) return false;
    const found = changedArgument(workspace, event);
    const meta = found && metaFor(vm, board)[found.block.type];
    if (!meta || !Object.prototype.hasOwnProperty.call(meta.pins, found.name)) return false;
    const advice = argumentAdvice(board.manifest, vm.wiringCode(), meta, found.name, String(event.newValue));
    if (!advice.length) return false;
    const say = vm.runtime.sayText || (text => text);
    announcePinAdvice({level: adviceLevel(advice), texts: advice.map(a => say(a.text))});
    return true;
};

/**
 * Keep the plan of a workspace current: recomputed (debounced) after every change of the main workspace and on
 * every capability event, then `onPlan` is told so the badges can refresh.
 * @param {object} ScratchBlocks - scratch-blocks module
 * @param {object} workspace - the main workspace
 * @param {object} vm - the VM
 * @param {function} onPlan - called with the plan after every recomputation
 * @returns {function} detach
 */
const installPinPlan = (ScratchBlocks, workspace, vm, onPlan) => {
    if (!workspace || !vm || !vm.runtime) return () => {};
    let scheduled = null;
    const recompute = () => {
        scheduled = null;
        const plan = computeWorkspacePlan(workspace, vm);
        if (plan) {
            const say = vm.runtime.sayText || (text => text);
            workspace.getAllBlocks(false).forEach(block =>
                applyIssueTooltip(block, pinPlanIssues(block.id), say, pinPlanWarnings(block.id)));
            colourPinDropdowns(workspace, vm);
        }
        onPlan(plan);
    };
    const schedule = () => {
        if (scheduled) return;
        scheduled = setTimeout(recompute, 0);
    };
    const listener = event => {
        if (event.type === ScratchBlocks.Events.UI) return;
        if (event.type === ScratchBlocks.Events.BLOCK_CHANGE && event.element === 'field') {
            announceChosenPin(workspace, vm, event);
        }
        schedule();
    };
    workspace.addChangeListener(listener);
    const events = ['CAPABILITY_UPDATE', 'PACK_ADDED', 'PACK_REMOVED', 'PERIPHERAL_CONNECTED', 'WIRING_CHANGED'];
    events.forEach(name => vm.on(name, schedule));
    const rereadDropdowns = () => refreshDropdownTexts(workspace);
    vm.on('WIRING_CHANGED', rereadDropdowns);
    vm.on('BOARD_VARIANT_CHANGED', rereadDropdowns);
    schedule();
    return () => {
        workspace.removeChangeListener(listener);
        events.forEach(name => vm.removeListener(name, schedule));
        vm.removeListener('WIRING_CHANGED', rereadDropdowns);
        vm.removeListener('BOARD_VARIANT_CHANGED', rereadDropdowns);
        if (scheduled) clearTimeout(scheduled);
        resetPinPlan();
    };
};

export {
    announceChosenPin,
    argumentAdvice,
    argumentText,
    colourPinDropdowns,
    computeWorkspacePlan,
    currentPinPlan,
    installPinPlan,
    pinPlanIssues,
    pinPlanReasons,
    pinPlanWarnings,
    planBlocksOf,
    refreshDropdownTexts,
    resetPinPlan,
    wiringForGenerator
};
