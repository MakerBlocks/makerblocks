/**
 * OpenBlock / MakerBlocks: a sound file as what a simulated microphone hears.
 */

/** Samples a second: a simulated microphone reads as many. */
const RATE = 16000;
const MOST_SECONDS = 60;

/**
 * @param {File} file - a sound the browser can play
 * @returns {Promise<{samples: Float32Array, rate: number}>} its first minute, all channels mixed; rejects for a file
 * that is no sound
 */
const readSoundFile = async file => {
    const buffer = await new OfflineAudioContext(1, 1, RATE).decodeAudioData(await file.arrayBuffer());
    const samples = new Float32Array(Math.min(buffer.length, RATE * MOST_SECONDS));
    for (let channel = 0; channel < buffer.numberOfChannels; channel++) {
        const from = buffer.getChannelData(channel);
        for (let i = 0; i < samples.length; i++) samples[i] += from[i] / buffer.numberOfChannels;
    }
    return {samples, rate: RATE};
};

export default readSoundFile;
