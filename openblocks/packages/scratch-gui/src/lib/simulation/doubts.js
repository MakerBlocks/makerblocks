/**
 * OpenBlock / MakerBlocks: the blocks of imported MakeCode extensions whose C++ may not do in the simulator what it
 * does on the board, and why (docs/design-simulation.md). Said on the block, in the import report and on the Simulation
 * tab.
 * It is worked out from what the C++ calls, so a block without a doubt is one with nothing known against it.
 */
import {doubtsOf, NATIVE_ABI} from '@makerblocks/simulator';

const NOT_BUILT = 'Does not work in the simulation: the extension\'s C++ it runs was not built for the simulator. To ' +
    'run it there, import the extension again.';
const DOES_NOT_COMPILE = 'Does not work in the simulation: the extension\'s C++ it runs does not compile for the ' +
    'simulator.';
const lacks = names => `May not work in the simulation: the extension's C++ it runs uses ${names.join(', ')}, which ` +
    'the simulator does not have.';
const REGISTERS = 'May behave differently in the simulation: the extension\'s C++ it runs uses the chip\'s pins ' +
    'directly, so its timing may be off.';
const CALLS_BACK = 'May behave differently in the simulation: the extension\'s C++ it runs calls other blocks, which ' +
    'run there only when it is done.';

/**
 * The doubts about a block.
 * @param {Array<object>} functions - the C++ functions it may reach, undefined for one that was not built
 * @returns {Array<string>} sentences in English (the language packs have them), the worst first
 */
const sentencesOf = functions => {
    const doubts = doubtsOf(functions);
    return [
        doubts.isUnbuilt && DOES_NOT_COMPILE,
        doubts.lacks.length > 0 && lacks(doubts.lacks),
        doubts.usesRegisters && REGISTERS,
        doubts.callsBack && CALLS_BACK
    ].filter(Boolean);
};

/**
 * The blocks of an extension there are doubts about.
 * @param {object} entry - its pack: `blocks`, `nativeBlocks`, `simulated`
 * @param {string} [deviceId] - the board's device, which the types of its blocks begin with
 * @returns {Array<{type: string, name: string, sentences: Array<string>}>} the block's type in the workspace, its text
 * in the palette with "…" for what is chosen or typed, and the doubts
 */
const doubtfulBlocks = ({blocks, nativeBlocks, simulated}, deviceId = '') => {
    if (!nativeBlocks || !nativeBlocks.length) return [];
    const isBuilt = Boolean(simulated) && simulated.abi === NATIVE_ABI;
    const functions = new Map(isBuilt ? simulated.modules.flatMap(module =>
        module.functions.map(fn => [`${module.module}.${fn.python}`, fn])) : []);
    const about = (type, {opcode, text}) => ({
        type,
        name: String(text || opcode).replace(/\[\w+\]/g, '…'),
        sentences: isBuilt ? sentencesOf((simulated.calls[opcode] || []).map(name => functions.get(name))) : [NOT_BUILT]
    });
    return blocks.categories
        .flatMap(category => category.blocks.map(block => [`${deviceId}_${category.id}_${block.opcode}`, block]))
        .concat((blocks.hats || []).map(hat => [hat.opcode, hat]))
        .filter(([, block]) => nativeBlocks.includes(block.opcode))
        .map(([type, block]) => about(type, block))
        .filter(({sentences}) => sentences.length);
};

/**
 * The blocks of the board in use there are doubts about, those of all its packs.
 * @param {object} vm - the VM
 * @returns {Array<{type: string, name: string, sentences: Array<string>}>} as `doubtfulBlocks`
 */
const doubtfulBlocksOf = vm => {
    const {capabilities, packs} = vm.runtime;
    const board = capabilities && capabilities.board && capabilities.board();
    if (!board || !packs || !packs.forBoard) return [];
    return packs.forBoard(board.id).flatMap(entry => doubtfulBlocks(entry, board.deviceId));
};

/**
 * Blocks with the same doubt together.
 * @param {Array<{name: string, sentences: Array<string>}>} blocks - of `doubtfulBlocks`
 * @returns {Array<{sentence: string, names: Array<string>}>} each doubt once
 */
const byDoubt = blocks => {
    const doubts = new Map();
    blocks.forEach(({name, sentences}) => sentences.forEach(sentence => {
        doubts.set(sentence, (doubts.get(sentence) || new Set()).add(name));
    }));
    return [...doubts].map(([sentence, names]) => ({sentence, names: [...names]}));
};

export {byDoubt, doubtfulBlocks, doubtfulBlocksOf, NOT_BUILT};
