/**
 * OpenBlock / MakerBlocks: the simulator's Web Worker (`@makerblocks/simulator/worker`; docs/design-simulation.md). The
 * page's first message is `{publicPath}` (absolute): webpack resolves a worker's chunks against the worker's own
 * address, which sits in the chunks folder. What comes before the simulator is loaded waits for it.
 */
/* global __webpack_public_path__: writable */

const early = [];

self.onmessage = async first => {
    // eslint-disable-next-line camelcase
    __webpack_public_path__ = first.data.publicPath;
    self.onmessage = event => early.push(event);
    const {serveSimulator} = await import(/* webpackChunkName: "simulator" */ '@makerblocks/simulator/worker');
    serveSimulator(self);
    early.splice(0).forEach(event => self.onmessage(event));
};
