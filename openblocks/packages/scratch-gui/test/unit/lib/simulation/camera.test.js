import {MODULES, cameraView} from '@makerblocks/simulator';

import CameraEyes from '../../../../src/lib/simulation/camera-eyes';
import {angleOfPart, middleOf, shortColours} from '../../../../src/lib/simulation/camera-picture';
import {paintColours} from '../../../../src/lib/simulation/colour-screen';
import LiveCamera from '../../../../src/lib/simulation/live-camera';
import {eyeAt, posesAt} from '../../../../src/lib/simulation/scene-items';

// jsdom has no WebGL: what a browser without it does
jest.mock('../../../../src/lib/simulation/world-scene', () => ({
    __esModule: true,
    default: class {
        constructor () {
            throw new Error('Error creating WebGL context.');
        }
    }
}));

const rounded = numbers => numbers.map(n => Math.round(n * 100) / 100 || 0);

describe('the picture of a simulated camera', () => {
    test('a program gets the middle of the view', () => {
        const view = {width: 1640, height: 1232, angle: 48.8};
        expect(middleOf(view, {width: 320, height: 1232})).toEqual({x: 660, y: 0, width: 320, height: 1232});
        expect(angleOfPart(view, {width: 320, height: 1232})).toBeCloseTo(48.8);
        const wide = {width: 1640, height: 616};
        expect(middleOf(view, wide)).toEqual({x: 0, y: 308, width: 1640, height: 616});
        // half as high is less than half the angle's tangent
        expect(angleOfPart(view, wide)).toBeCloseTo(25.55, 1);
        expect(cameraView(3)).toMatchObject({width: 1920, height: 1080});
    });

    test('its colours are the firmware’s, and a screen shows them again', () => {
        const colours = shortColours(Uint8ClampedArray.of(255, 0, 0, 255, 0, 255, 0, 255, 7, 3, 7, 255, 8, 4, 8, 255));
        expect([...colours]).toEqual([0xf800, 0x07e0, 0, 0x0821]);
        const data = new Uint8ClampedArray(12);
        paintColours(data, {light: 1, picture: colours.subarray(0, 3), clear: 0});
        expect([...data]).toEqual([255, 0, 0, 255, 0, 255, 0, 255, 0, 0, 0, 0]);
    });

    test('it is taken from where the camera is and looks', () => {
        const half = Math.SQRT1_2;
        const assembly = {
            version: 1,
            items: [{id: 'cam', use: 'raspberry-pi-camera', place: {at: [100, 0, 0], turn: [0, half, 0, half]}}]
        };
        const moduleOf = use => MODULES[use];
        const eyeWith = world => {
            const eye = eyeAt('cam', assembly, moduleOf,
                posesAt(assembly, moduleOf, {states: {}, now: 0, world}));
            return Object.values(eye).map(rounded);
        };
        expect(eyeWith(null)).toEqual([[105.9, 11.5, 0], [1, 0, 0], [0, 1, 0]]);
        // a program moved it, and it lies on its back
        expect(eyeWith({poses: {cam: {at: [0, 0, 0], turn: [-half, 0, 0, half]}}}))
            .toEqual([[0, 5.9, -11.5], [0, 1, 0], [0, 0, -1]]);
        expect(eyeAt('other', assembly, moduleOf, new Map())).toBeNull();
    });
});

describe('what a program gets when it takes a picture', () => {
    const context = {
        canvas: {width: 8, height: 6},
        fillRect: jest.fn(),
        drawImage: jest.fn(),
        getImageData: (x, y, width, height) => ({data: new Uint8ClampedArray(width * height * 4)})
    };
    let getContext;
    beforeEach(() => {
        getContext = jest.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue(context);
        jest.useFakeTimers();
    });
    afterEach(() => {
        jest.useRealTimers();
        getContext.mockRestore();
        delete navigator.mediaDevices;
    });
    const view = cameraView(2);
    const wanted = {id: 4, width: 8, height: 6};

    test('without 3D and without a file a black one, at once', async () => {
        const eyes = new CameraEyes();
        for (const source of ['world', 'picture', 'live']) {
            const onFrame = jest.fn();
            await eyes.take('cam', {source, view, wanted}, {}, onFrame);
            expect(onFrame).toHaveBeenCalledTimes(1);
            expect(onFrame).toHaveBeenCalledWith({id: 4, pixels: new Uint16Array(48)});
        }
        expect(context.drawImage).not.toHaveBeenCalled();
    });

    test('while the person is asked for the camera, signs that it still comes', async () => {
        let refuse = null;
        const getUserMedia = () => new Promise((_, reject) => {
            refuse = () => reject(Object.assign(new Error('no'), {name: 'NotAllowedError'}));
        });
        Object.defineProperty(navigator, 'mediaDevices', {configurable: true, value: {getUserMedia}});
        const eyes = new CameraEyes();
        const opened = eyes.openLive();
        const onFrame = jest.fn();
        const taken = eyes.take('cam', {source: 'live', view, wanted}, {}, onFrame);
        await jest.advanceTimersByTimeAsync(2500);
        expect(onFrame.mock.calls).toEqual([[{id: 4}], [{id: 4}]]);
        refuse();
        expect(await opened).toBe('refused');
        await taken;
        expect(onFrame).toHaveBeenLastCalledWith({id: 4, pixels: new Uint16Array(48)});
    });
});

describe("the computer's camera", () => {
    beforeEach(() => {
        jest.spyOn(HTMLMediaElement.prototype, 'play').mockImplementation(() => Promise.resolve());
    });
    afterEach(() => {
        jest.restoreAllMocks();
        delete navigator.mediaDevices;
    });
    const setUp = getUserMedia => Object.defineProperty(navigator, 'mediaDevices',
        {configurable: true, value: {getUserMedia}});
    const makeStream = () => {
        const track = {stop: jest.fn()};
        return {track, getTracks: () => [track]};
    };

    test('is let go when it closes, also when it was allowed after that', async () => {
        const stream = makeStream();
        setUp(jest.fn(() => Promise.resolve(stream)));
        const camera = new LiveCamera();
        expect(await camera.open()).toBe('on');
        expect(camera.video.srcObject).toBe(stream);
        camera.close();
        expect(stream.track.stop).toHaveBeenCalledTimes(1);
        const late = makeStream();
        setUp(jest.fn(() => Promise.resolve(late)));
        const other = new LiveCamera();
        const opened = other.open();
        other.close();
        expect(await opened).toBe('off');
        expect(late.track.stop).toHaveBeenCalledTimes(1);
    });

    test('says why there is none', async () => {
        expect(await new LiveCamera().open()).toBe('insecure');
        const failing = name => jest.fn(() => Promise.reject(Object.assign(new Error(name), {name})));
        setUp(failing('NotAllowedError'));
        expect(await new LiveCamera().open()).toBe('refused');
        setUp(failing('NotFoundError'));
        expect(await new LiveCamera().open()).toBe('missing');
    });
});
