/**
 * OpenBlock / MakerBlocks: what a simulated program needs beside itself (docs/design-simulation.md).
 */
import {BUILT_IN_MODULES, NATIVE_ABI} from '@makerblocks/simulator';

/**
 * The drivers of a program for the simulator.
 * @param {Array<object>} drivers - `vm.programDrivers(code)`
 * @param {object} packs - the runtime's pack registry
 * @returns {{files: object, natives: object, missing: Array<string>, outdated: Array<string>}} name -> text; module ->
 * its C++ built for the simulator; the modules that cannot run here: made for the board's processor only, or not
 * fetched; and the extensions with C++ that was not built for this simulator
 */
const simulationFiles = (drivers, packs) => {
    const files = {};
    const natives = {};
    const missing = [];
    const outdated = [];
    drivers.forEach(({path, text}) => {
        if (typeof text === 'string') files[path.replace(/^\//, '')] = text;
    });
    new Set(drivers.map(({pack}) => pack)).forEach(id => {
        const entry = packs.get(id);
        if (!entry || !entry.nativeBlocks.length) return;
        if (!entry.simulated || entry.simulated.abi !== NATIVE_ABI) {
            outdated.push(entry.pack.name);
            return;
        }
        entry.simulated.modules.forEach(({module, wasm, functions}) => {
            natives[module] = {wasm, functions};
        });
    });
    drivers.forEach(({module, text}) => {
        if (typeof text !== 'string' && !natives[module] && !BUILT_IN_MODULES.includes(module)) missing.push(module);
    });
    return {files, natives, missing, outdated};
};

export default simulationFiles;
