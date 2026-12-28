/**
 * OpenBlock / MakerBlocks: the files a simulated program needs beside itself (docs/design-simulation.md).
 */

/**
 * The drivers of a program as files for the simulator.
 * @param {Array<object>} drivers - `vm.programDrivers(code)`
 * @returns {{files: object, missing: Array<string>}} name -> text, and the modules that cannot run here: compiled for
 * the board's processor, or not fetched
 */
const simulationFiles = drivers => {
    const files = {};
    const missing = [];
    drivers.forEach(({path, module, text}) => {
        if (typeof text === 'string') files[path.replace(/^\//, '')] = text;
        else missing.push(module);
    });
    return {files, missing};
};

export default simulationFiles;
