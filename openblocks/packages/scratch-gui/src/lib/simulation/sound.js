/**
 * OpenBlock / MakerBlocks: plays what the buzzers and loudspeakers of the simulator sound like
 * (docs/design-simulation.md). The worker sends pieces with their simulated time; each is put on the sound card's own
 * clock, a little later than it came, so that one ends exactly where the next begins.
 */
import {SOUND_RATE} from '@makerblocks/simulator';

/** Seconds between a piece's arrival and its sound: room for a page that is busy for a moment. */
const LEAD = 0.08;
/** Seconds ahead at which the simulated time and the sound card's have come apart. */
const TOO_FAR = 0.4;
/** Seconds a sound takes to come or go where it is cut. */
const FADE = 0.006;
/** Samples kept for the picture of a sound, and how long that picture is of now, in milliseconds. */
const SHOWN = 2048;
const FRESH = 150;

/** The sound of the Simulation tab. One per tab; `open` it in a click. */
class SimulationSound {
    constructor () {
        this.context = null;
        this.output = null;
        this.isMuted = false;
        this.speed = 1;
        // The sound card's time at which the simulated time 0 is, null until a piece comes.
        this.zero = null;
        // Device id -> the sound card's time at which its last piece ends.
        this.ends = {};
        // Device id -> {samples, at}: its last sound, for the picture.
        this.recent = {};
    }

    /** Get the sound card, which a browser gives only after a click. */
    open () {
        if (this.context) {
            if (this.context.state === 'suspended') this.context.resume().catch(() => {});
            return;
        }
        const Context = window.AudioContext || window.webkitAudioContext;
        if (!Context) return;
        try {
            // The browser converts this rate to the sound card's, without a seam between two pieces.
            this.context = new Context({sampleRate: SOUND_RATE});
        } catch (error) {
            this.context = new Context();
        }
    }

    /**
     * @param {object} piece - a `sound` message of the worker
     */
    play ({device, samples, t}) {
        this.keep(device, samples);
        if (!this.context || this.context.state !== 'running' || this.speed !== 1) return;
        const {currentTime, sampleRate} = this.context;
        let at = this.zero === null ? -1 : this.zero + (t / 1000);
        if (at < currentTime + 0.004 || at > currentTime + TOO_FAR) {
            this.zero = currentTime + LEAD - (t / 1000);
            at = currentTime + LEAD;
        }
        at = Math.round(at * sampleRate) / sampleRate;
        const buffer = this.context.createBuffer(1, samples.length, SOUND_RATE);
        const isJoined = Math.abs(at - (this.ends[device] || 0)) < 2.5 / SOUND_RATE;
        if (!isJoined) {
            const fade = Math.min(samples.length, FADE * SOUND_RATE);
            for (let i = 0; i < fade; i++) samples[i] *= i / fade;
        }
        buffer.copyToChannel(samples, 0);
        const source = this.context.createBufferSource();
        source.buffer = buffer;
        source.connect(this.way());
        source.start(isJoined ? this.ends[device] : at);
        this.ends[device] = (isJoined ? this.ends[device] : at) + (samples.length / SOUND_RATE);
    }

    /**
     * The way to the sound card, new after a silence.
     * @returns {GainNode} what a piece goes into
     */
    way () {
        if (!this.output) {
            this.output = this.context.createGain();
            this.output.gain.value = this.isMuted ? 0 : 1;
            this.output.connect(this.context.destination);
        }
        return this.output;
    }

    keep (device, samples) {
        const before = this.recent[device] ? this.recent[device].samples : new Float32Array(SHOWN);
        const kept = new Float32Array(SHOWN);
        const joined = Math.min(SHOWN, samples.length);
        kept.set(before.subarray(joined));
        kept.set(samples.subarray(samples.length - joined), SHOWN - joined);
        this.recent[device] = {samples: kept, at: performance.now()};
    }

    /**
     * What a device sounded like a moment ago.
     * @param {string} device - its id
     * @returns {?Float32Array} the last samples, or null in silence
     */
    recentOf (device) {
        const recent = this.recent[device];
        return recent && performance.now() - recent.at < FRESH ? recent.samples : null;
    }

    /** Silence at once: what is on its way is dropped. */
    hush () {
        this.zero = null;
        this.ends = {};
        this.recent = {};
        const {context, output} = this;
        this.output = null;
        if (!context || !output) return;
        output.gain.setValueAtTime(output.gain.value, context.currentTime);
        output.gain.linearRampToValueAtTime(0, context.currentTime + FADE);
        setTimeout(() => output.disconnect(), 50);
    }

    /**
     * @param {number} speed - simulated seconds per real one; there is a sound at 1 only
     */
    setSpeed (speed) {
        if (speed !== this.speed) this.hush();
        this.speed = speed;
    }

    /**
     * @param {boolean} isMuted - whether nothing is to be heard
     */
    setMuted (isMuted) {
        this.isMuted = isMuted;
        if (!this.context || !this.output) return;
        const {gain} = this.output;
        gain.setValueAtTime(gain.value, this.context.currentTime);
        gain.linearRampToValueAtTime(isMuted ? 0 : 1, this.context.currentTime + FADE);
    }

    /** Give the sound card back. */
    close () {
        this.hush();
        if (this.context) this.context.close().catch(() => {});
        this.context = null;
    }
}

export default SimulationSound;
