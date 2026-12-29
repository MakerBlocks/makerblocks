/**
 * OpenBlock / MakerBlocks: the computer's own camera as what a simulated one sees (docs/design-simulation.md). Its
 * pictures go to the simulator and nowhere else.
 */

/** The camera while it is on: `open` it, take `video` as its picture, and `close` it to let it go. */
class LiveCamera {
    constructor () {
        this.isClosed = false;
        this.stream = null;
        this.video = document.createElement('video');
        Object.assign(this.video, {muted: true, playsInline: true});
    }

    /**
     * Ask the person for the camera and look through it.
     * @returns {Promise<string>} `on`, `off` when it was closed meanwhile, or why there is none: `insecure` the page is
     * not on https, `refused`, `missing`
     */
    async open () {
        const devices = navigator.mediaDevices;
        if (!devices || !devices.getUserMedia) return 'insecure';
        try {
            this.stream = await devices.getUserMedia({video: {width: {ideal: 1280}, height: {ideal: 720}}});
            if (this.isClosed) {
                this.close();
                return 'off';
            }
            this.video.srcObject = this.stream;
            await this.video.play();
            return this.isClosed ? 'off' : 'on';
        } catch (error) {
            if (this.isClosed) return 'off';
            this.close();
            return error.name === 'NotAllowedError' || error.name === 'SecurityError' ? 'refused' : 'missing';
        }
    }

    /** Switch it off: the browser's own sign goes too. */
    close () {
        this.isClosed = true;
        if (this.stream) this.stream.getTracks().forEach(track => track.stop());
        this.stream = null;
        this.video.srcObject = null;
    }
}

export default LiveCamera;
