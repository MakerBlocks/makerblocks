/**
 * OpenBlock / MakerBlocks: the computer's own microphone as what a simulated one hears (docs/design-simulation.md). Its
 * samples go to the simulator and nowhere else.
 */

/** Samples in a piece: about 20 ms. */
const PIECE = 1024;
const PROCESSOR = `registerProcessor('makerblocks-microphone', class extends AudioWorkletProcessor {
    constructor () {
        super();
        this.kept = new Float32Array(${PIECE});
        this.count = 0;
    }
    process ([[samples]]) {
        for (const sample of samples || []) {
            this.kept[this.count++] = sample;
            if (this.count < this.kept.length) continue;
            this.port.postMessage(this.kept.slice());
            this.count = 0;
        }
        return true;
    }
});`;

/** The microphone while it is on: `open` it, and `close` it to let it go. */
class LiveMicrophone {
    /**
     * @param {function(Float32Array, number): void} onPiece - gets the samples and how many there are a second
     */
    constructor (onPiece) {
        this.onPiece = onPiece;
        this.isClosed = false;
        this.stream = null;
        this.context = null;
    }

    /**
     * Ask the person for the microphone and listen to it.
     * @returns {Promise<string>} `on`, `off` when it was closed meanwhile, or why there is none: `insecure` the page is
     * not on https, `refused`, `missing`
     */
    async open () {
        const devices = navigator.mediaDevices;
        if (!devices || !devices.getUserMedia || typeof AudioWorkletNode === 'undefined') return 'insecure';
        try {
            // Without the browser's volume control: a loudness is to be measured.
            const audio = {echoCancellation: true, autoGainControl: false, noiseSuppression: false};
            const stream = await devices.getUserMedia({audio});
            this.stream = stream;
            if (this.isClosed) {
                this.close();
                return 'off';
            }
            const context = new AudioContext();
            this.context = context;
            const url = URL.createObjectURL(new Blob([PROCESSOR], {type: 'text/javascript'}));
            await context.audioWorklet.addModule(url).finally(() => URL.revokeObjectURL(url));
            if (this.isClosed) return 'off';
            const node = new AudioWorkletNode(context, 'makerblocks-microphone', {numberOfOutputs: 0});
            node.port.onmessage = ({data}) => {
                if (!this.isClosed) this.onPiece(data, context.sampleRate);
            };
            context.createMediaStreamSource(stream).connect(node);
            await context.resume();
            return this.isClosed ? 'off' : 'on';
        } catch (error) {
            this.close();
            return error.name === 'NotAllowedError' || error.name === 'SecurityError' ? 'refused' : 'missing';
        }
    }

    /** Switch it off: the browser's own sign goes too. */
    close () {
        this.isClosed = true;
        if (this.stream) this.stream.getTracks().forEach(track => track.stop());
        this.stream = null;
        if (this.context) this.context.close().catch(() => {});
        this.context = null;
    }
}

export default LiveMicrophone;
