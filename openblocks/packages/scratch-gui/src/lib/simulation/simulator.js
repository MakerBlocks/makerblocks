/**
 * OpenBlock / MakerBlocks: the page's side of the simulator: a Web Worker per run.
 */
/* global __webpack_public_path__ */

/**
 * Run a program in a worker of its own.
 * @param {object} run - `{circuit, program, files, speed}` (`ToWorker` of @makerblocks/simulator)
 * @param {function(object): void} onMessage - called with each message of the worker (`FromWorker`); `{is: 'ended',
 * error}` also when the worker itself fails
 * @returns {{send: function(object): void, stop: function(): void}} `send` a message; `stop` ends it at once
 */
const startSimulation = (run, onMessage) => {
    const worker = new Worker(new URL('./simulator.worker.js', import.meta.url));
    worker.onmessage = event => onMessage(event.data);
    worker.onerror = event => {
        worker.terminate();
        onMessage({is: 'ended', t: 0, error: event.message || 'the simulator stopped', reset: false});
    };
    // eslint-disable-next-line camelcase
    worker.postMessage({publicPath: new URL(__webpack_public_path__ || './', document.baseURI).href});
    worker.postMessage(Object.assign({do: 'run'}, run));
    return {
        send: message => worker.postMessage(message),
        stop: () => worker.terminate()
    };
};

export default startSimulation;
