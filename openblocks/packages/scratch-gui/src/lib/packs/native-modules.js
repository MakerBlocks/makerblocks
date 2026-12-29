/**
 * OpenBlock / MakerBlocks: the C++ of a MakeCode extension, built in the browser into the native modules (.mpy) its
 * driver imports, for the MakerBlocks micro:bit firmware (V2) of one ABI, or for an ESP32 board whose MakerBlocks
 * firmware has the CODAL-shaped runtime (MakerBlocks ESP ABI; the clang.wasm of the board's chip). The compiler and
 * the firmware's headers are downloaded once (clang-toolchain.js); the build runs in a Web Worker (about a second
 * per module). The same C++ built for the simulator runs in the Simulation tab, whatever the board.
 */
import {loadClangWasm, loadFirmwareInfo, loadHeaderBundle, loadSimulatorFiles} from './clang-toolchain';

/** The extension's files the C++ build reads. */
const CPP_FILE = /\.(cpp|c|h)$/i;

const cppOf = files => Object.fromEntries(Object.entries(files).filter(([name]) => CPP_FILE.test(name)));

/**
 * The downloads of a build reported as one.
 * @param {Function} onProgress - called with `{stage: 'download', received, total}`
 * @returns {function(string): function(number, number): void} the progress function of each part
 */
const downloads = onProgress => {
    const parts = {};
    return part => {
        parts[part] = [0, 0];
        return (received, total) => {
            parts[part] = [received, total];
            const sum = index => Object.values(parts).reduce((all, sizes) => all + sizes[index], 0);
            onProgress({stage: 'download', received: sum(0), total: sum(1)});
        };
    };
};

const runInWorker = args => import(/* webpackChunkName: "native-build-worker" */ './native-build-worker')
    .then(({runNativeBuild}) => runNativeBuild(args));

/**
 * Build every native module an import's driver imports.
 * @param {object} options - `report` (the import report: `nativeModules`), `files` (the extension's files),
 * `abi` (the firmware's), `target` (`nativeTarget` of firmware-abi.js; an ESP32 board's has `kind` `esp`),
 * `board` (the selected board's registry entry: `manifest`, `baseUrl`), `onProgress`
 * (`{stage: 'download', received, total}` then `{stage: 'build', module, index, count}`), `deps` (tests:
 * `loadClangWasm`, `loadHeaderBundle`, `loadFirmwareInfo`, `run`)
 * @returns {Promise<Array<object>>} one entry per module: `{module, abi, mpy, size, functions, missing, warnings}`
 * when built (`missing`: functions the driver calls that the module does not have; for an ESP32 board also
 * `board`, `arch` and `entries`, the function table entries the firmware must have), `{module, error, log}` when
 * not (`log`: the compiler's messages)
 */
const buildNativeModules = async options => {
    const {report, files, abi, board} = options;
    const target = options.target && options.target.kind === 'esp' ? options.target : null;
    const deps = options.deps || {};
    const onProgress = options.onProgress || (() => {});
    const cpp = cppOf(files);
    const jobs = report.nativeModules.map(native => ({module: native.module, cpp}));
    const progressOf = downloads(onProgress);
    const [wasm, headers, firmware] = await Promise.all([
        (deps.loadClangWasm || loadClangWasm)({
            backend: target ? target.backend : 'arm',
            onProgress: progressOf('compiler')
        }),
        (deps.loadHeaderBundle || loadHeaderBundle)({
            abi,
            target,
            firmware: board && board.manifest ? board.manifest.firmware : null,
            boardBaseUrl: board ? board.baseUrl : null,
            onProgress: progressOf('headers')
        }),
        (deps.loadFirmwareInfo || loadFirmwareInfo)(abi, {target})
    ]);
    const run = deps.run || runInWorker;
    const results = await run({
        wasm,
        headers,
        firmware,
        jobs,
        onProgress: ({module, index}) => onProgress({stage: 'build', module, index, count: jobs.length})
    });
    return results.map(result => {
        if (result.error) return {module: result.module, error: result.error.message, log: result.error.log || ''};
        const wanted = (report.nativeModules.find(native => native.module === result.module) || {functions: []})
            .functions;
        return {
            module: result.module,
            abi,
            ...(target ? {board: target.boardId, arch: target.arch} : {}),
            ...(target && result.tableEntries ? {entries: result.tableEntries} : {}),
            mpy: result.mpy,
            size: result.mpy.length,
            functions: result.functions,
            missing: wanted.filter(fn => !result.functions.includes(fn)),
            warnings: result.warnings
        };
    });
};

/**
 * Build the same C++ for the simulator.
 * @param {object} options - `report`, `files` and `onProgress` as above (its `build` has `simulator`), `deps` (tests:
 * `loadClangWasm`, `loadSimulatorFiles`, `run`)
 * @returns {Promise<Array<object>>} one entry per module: `{module, wasm, functions, failed, ...}` as
 * `buildSimulatorModule` of `@makerblocks/native-build` returns it, `{module, error, log}` when nothing compiled
 */
const buildSimulatorModules = async ({report, files, deps = {}, onProgress = () => {}}) => {
    const cpp = cppOf(files);
    const jobs = report.nativeModules.map(native => ({module: native.module, cpp}));
    const progressOf = downloads(onProgress);
    const [wasm, {info, headers}] = await Promise.all([
        (deps.loadClangWasm || loadClangWasm)({backend: 'wasm', onProgress: progressOf('compiler')}),
        (deps.loadSimulatorFiles || loadSimulatorFiles)({onProgress: progressOf('headers')})
    ]);
    const results = await (deps.run || runInWorker)({
        wasm,
        headers,
        simulator: info,
        jobs,
        onProgress: ({module, index}) =>
            onProgress({stage: 'build', simulator: true, module, index, count: jobs.length})
    });
    return results.map(result => (result.error ?
        {module: result.module, error: result.error.message, log: result.error.log || ''} : result));
};

export {buildNativeModules, buildSimulatorModules};
