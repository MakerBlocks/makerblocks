import LiveMicrophone from '../../../../src/lib/simulation/live-microphone';

describe("the computer's microphone", () => {
    const makeStream = () => {
        const track = {stop: jest.fn()};
        return {track, getTracks: () => [track]};
    };
    const setUp = getUserMedia => {
        Object.defineProperty(navigator, 'mediaDevices', {configurable: true, value: {getUserMedia}});
        window.AudioWorkletNode = class {
            constructor (context) {
                this.port = {};
                context.nodes.push(this);
            }
        };
        const contexts = [];
        window.AudioContext = class {
            constructor () {
                this.nodes = [];
                this.sampleRate = 44100;
                this.audioWorklet = {addModule: jest.fn(() => Promise.resolve())};
                this.createMediaStreamSource = jest.fn(() => ({connect: jest.fn()}));
                this.resume = jest.fn(() => Promise.resolve());
                this.close = jest.fn(() => Promise.resolve());
                contexts.push(this);
            }
        };
        URL.createObjectURL = jest.fn(() => 'blob:x');
        URL.revokeObjectURL = jest.fn();
        return contexts;
    };
    afterEach(() => {
        delete navigator.mediaDevices;
        delete window.AudioContext;
        delete window.AudioWorkletNode;
        delete URL.createObjectURL;
        delete URL.revokeObjectURL;
    });

    test('gives its samples while it is open, and is let go when it closes', async () => {
        const stream = makeStream();
        const contexts = setUp(jest.fn(() => Promise.resolve(stream)));
        const onPiece = jest.fn();
        const microphone = new LiveMicrophone(onPiece);
        expect(await microphone.open()).toBe('on');
        const [node] = contexts[0].nodes;
        const samples = new Float32Array(4);
        node.port.onmessage({data: samples});
        expect(onPiece).toHaveBeenCalledWith(samples, 44100);
        microphone.close();
        expect(stream.track.stop).toHaveBeenCalledTimes(1);
        expect(contexts[0].close).toHaveBeenCalledTimes(1);
        node.port.onmessage({data: samples});
        expect(onPiece).toHaveBeenCalledTimes(1);
    });

    test('allowed after it was closed again: it does not stay on', async () => {
        const stream = makeStream();
        let allow = null;
        const contexts = setUp(() => new Promise(resolve => {
            allow = resolve;
        }));
        const microphone = new LiveMicrophone(jest.fn());
        const opened = microphone.open();
        microphone.close();
        allow(stream);
        expect(await opened).toBe('off');
        expect(stream.track.stop).toHaveBeenCalledTimes(1);
        expect(contexts).toHaveLength(0);
    });

    test('says why there is none', async () => {
        expect(await new LiveMicrophone(jest.fn()).open()).toBe('insecure');
        const failing = name => jest.fn(() => Promise.reject(Object.assign(new Error(name), {name})));
        setUp(failing('NotAllowedError'));
        expect(await new LiveMicrophone(jest.fn()).open()).toBe('refused');
        setUp(failing('NotFoundError'));
        expect(await new LiveMicrophone(jest.fn()).open()).toBe('missing');
    });
});
