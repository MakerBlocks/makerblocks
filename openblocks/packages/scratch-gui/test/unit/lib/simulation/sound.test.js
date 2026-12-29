import SimulationSound from '../../../../src/lib/simulation/sound';

/** A sound card whose time the test sets, and which remembers what it was given. */
class Card {
    constructor () {
        this.currentTime = 0;
        this.sampleRate = 48000;
        this.state = 'running';
        this.played = [];
        this.gains = [];
        this.close = jest.fn(() => Promise.resolve());
    }
    createGain () {
        const node = {gain: {value: 1, setValueAtTime: jest.fn(), linearRampToValueAtTime: jest.fn()}};
        node.connect = node.disconnect = jest.fn();
        this.gains.push(node);
        return node;
    }
    createBuffer (channels, length, rate) {
        return {
            length,
            rate,
            copyToChannel (samples) {
                this.samples = Array.from(samples);
            }
        };
    }
    createBufferSource () {
        const source = {connect: jest.fn(), start: at => this.played.push({at, samples: source.buffer.samples})};
        return source;
    }
}

const piece = (t, length = 960) => ({is: 'sound', device: 'b', t, samples: new Float32Array(length).fill(0.5)});

describe('the sound of the simulator', () => {
    const start = () => {
        window.AudioContext = Card;
        const sound = new SimulationSound();
        sound.open();
        return {sound, card: sound.context};
    };
    afterEach(() => {
        delete window.AudioContext;
    });

    test('pieces follow each other without a gap, a little later than they came', () => {
        const {sound, card} = start();
        card.currentTime = 2;
        sound.play(piece(500));
        card.currentTime = 2.031;
        sound.play(piece(520));
        card.currentTime = 2.035;
        sound.play(piece(540));
        expect(card.played.map(({at}) => at.toFixed(4))).toEqual(['2.0800', '2.1000', '2.1200']);
        // only the beginning swells
        expect(card.played.map(({samples}) => samples[0])).toEqual([0, 0.5, 0.5]);
    });

    test('a piece that comes too late begins anew; a silence in the program stays one', () => {
        const {sound, card} = start();
        sound.play(piece(0));
        card.currentTime = 1;
        sound.play(piece(20));
        sound.play(piece(140));
        expect(card.played.map(({at}) => at.toFixed(3))).toEqual(['0.080', '1.080', '1.200']);
        expect(card.played.map(({samples}) => samples[0])).toEqual([0, 0, 0]);
    });

    test('Stop is silent at once; so are other speeds, and there is no sound before a click', () => {
        const {sound, card} = start();
        sound.play(piece(0));
        sound.hush();
        expect(card.gains[0].gain.linearRampToValueAtTime).toHaveBeenCalledWith(0, 0.006);
        sound.setSpeed(0.5);
        sound.play(piece(20));
        expect(card.played).toHaveLength(1);
        expect(sound.recentOf('b')[2047]).toBe(0.5);
        expect(sound.recentOf('other')).toBe(null);
        sound.setSpeed(1);
        sound.setMuted(true);
        sound.play(piece(40));
        expect(card.gains[1].gain.value).toBe(0);
        sound.close();
        expect(card.close).toHaveBeenCalled();
        const closed = new SimulationSound();
        expect(() => closed.play(piece(0))).not.toThrow();
    });
});
