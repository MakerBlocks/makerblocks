/**
 * OpenBlock / MakerBlocks: a run of the simulator as React state. Messages come up to a hundred times a second; they
 * are gathered and shown once per frame.
 */
import {useCallback, useEffect, useRef, useState} from 'react';

import startSimulation from './simulator';

/** Characters the console keeps, as the hardware console does. */
const MOST_PRINTED = 32768;

/** Points of a pen's line that are kept. */
const MOST_DRAWN = 8000;

const NOTHING_YET = {
    status: 'stopped',
    paused: false,
    states: {},
    text: '',
    error: null,
    floating: [],
    blocked: [],
    world: null,
    drawn: {}
};

/**
 * What a run shows after more messages of the worker.
 * @param {object} view - what it showed
 * @param {Array<object>} messages - `FromWorker` messages in order
 * @returns {object} what it shows now
 */
const viewAfter = (view, messages) => {
    const next = Object.assign({}, view, {states: Object.assign({}, view.states)});
    messages.forEach(message => {
        if (message.is === 'running') next.status = 'running';
        if (message.is === 'states') Object.assign(next.states, message.states);
        if (message.is === 'world') {
            next.world = message;
            Object.entries(message.drawn).forEach(([pen, points]) => {
                const line = (next.drawn[pen] || []).concat(points).slice(-MOST_DRAWN);
                next.drawn = Object.assign({}, next.drawn, {[pen]: line});
            });
        }
        if (message.is === 'print') next.text = (next.text + message.text).slice(-MOST_PRINTED);
        if (message.is === 'blocked') next.blocked = next.blocked.concat({host: message.host, why: message.why});
        if (message.is === 'floating') next.floating = next.floating.concat(message.gpio);
        if (message.is === 'ended') {
            next.status = message.reset ? 'reset' : 'ended';
            next.error = message.error;
        }
    });
    return next;
};

/** What is over when the hand leaves it. */
const MOMENTARY = ['pressed', 'touch', 'keys', 'stick'];

/**
 * @param {object} sound - a SimulationSound: gets the sound of the run, and is silent when the run is
 * @param {object} eyes - CameraEyes: takes the pictures that a camera of the run wants
 * @returns {object} `view` (`{status: 'stopped'|'starting'|'running'|'ended'|'reset', paused, states, text, error,
 * floating, blocked, world, drawn}`; `blocked` has the web servers the program got nothing from, each `{host, why}`;
 * `world` is where everything in the world got to, null while it is as it was built; `drawn` has the lines of the
 * pens), `speed`, `now()` the simulated time in milliseconds, and
 * `run({circuit, program, files, natives, world})`, `stop()`, `goBack()` stops and puts everything back where it was
 * built, `pause(paused)`, `setSpeed(speed)`, `set(device, change)`, and `feed(device, change)` for what lasts a moment:
 * it is neither shown nor there in the next run
 */
const useSimulation = (sound, eyes) => {
    const [view, setView] = useState(NOTHING_YET);
    const [speed, setSpeedShown] = useState(1);
    const simulation = useRef(null);
    const waiting = useRef([]);
    const frame = useRef(null);
    // What the person set, by device: a knob stays where it was turned from one run to the next.
    const inputs = useRef({});
    const hasMoved = useRef(false);
    // The simulated time of the last message, and when that was.
    const clock = useRef({t: 0, at: 0, rate: 0});

    const now = useCallback(() => {
        const {t, at, rate} = clock.current;
        return t + ((performance.now() - at) * rate);
    }, []);
    const setClock = useCallback((t, rate) => {
        clock.current = {t, at: performance.now(), rate};
    }, []);

    const stop = useCallback(() => {
        if (simulation.current) simulation.current.stop();
        simulation.current = null;
        sound.hush();
        if (frame.current !== null) cancelAnimationFrame(frame.current);
        frame.current = null;
        const messages = waiting.current.splice(0);
        setClock(now(), 0);
        setView(before => Object.assign(viewAfter(before, messages), {status: 'stopped', paused: false}));
    }, [now, setClock, sound]);

    const goBack = useCallback(() => {
        if (!hasMoved.current) return;
        hasMoved.current = false;
        stop();
        setView(before => Object.assign({}, before, {
            world: null, drawn: {}, states: Object.assign({}, inputs.current)
        }));
    }, [stop]);

    const run = useCallback(({circuit, program, files, natives, world}) => {
        if (simulation.current) simulation.current.stop();
        sound.hush();
        waiting.current = [];
        setClock(0, 0);
        setView(Object.assign({}, NOTHING_YET, {status: 'starting', states: Object.assign({}, inputs.current)}));
        // What a camera sees now; the program waits for its picture, so it cannot wait for a frame of the browser.
        let seen = Object.assign({}, NOTHING_YET, {states: Object.assign({}, inputs.current)});
        const taken = {};
        const lookAt = message => {
            if (message.is !== 'states' && message.is !== 'world') return;
            seen = Object.assign(viewAfter(seen, [message]), {now: message.t});
            Object.entries(message.states || {}).forEach(([device, state]) => {
                if (!state.wanted || taken[device] === state.wanted.id) return;
                taken[device] = state.wanted.id;
                eyes.take(device, state, seen, picture => {
                    if (simulation.current === mine) mine.send({do: 'set', device, change: {frame: picture}});
                });
            });
        };
        const mine = startSimulation({circuit, program, files, natives, speed, world}, message => {
            if (simulation.current !== mine) return;
            if (message.is === 'sound') {
                sound.play(message);
                return;
            }
            lookAt(message);
            const {rate} = clock.current;
            if (message.is === 'running') setClock(0, Number.isFinite(speed) ? speed : 1);
            else setClock(message.t, message.is === 'ended' ? 0 : rate);
            if (message.is === 'world') hasMoved.current = true;
            waiting.current.push(message);
            if (frame.current !== null) return;
            frame.current = requestAnimationFrame(() => {
                frame.current = null;
                const messages = waiting.current.splice(0);
                setView(before => viewAfter(before, messages));
            });
        });
        simulation.current = mine;
        Object.entries(inputs.current).forEach(([device, change]) => mine.send({do: 'set', device, change}));
    }, [eyes, setClock, sound, speed]);

    const pause = useCallback(paused => {
        if (!simulation.current) return;
        simulation.current.send({do: 'pause', paused});
        if (paused) sound.hush();
        setClock(now(), paused ? 0 : (Number.isFinite(speed) ? speed : 1));
        setView(before => Object.assign({}, before, {paused}));
    }, [now, setClock, sound, speed]);

    const setSpeed = useCallback(next => {
        setSpeedShown(next);
        sound.setSpeed(next);
        if (!simulation.current) return;
        simulation.current.send({do: 'speed', speed: next});
        if (clock.current.rate > 0) setClock(now(), Number.isFinite(next) ? next : 1);
    }, [now, setClock, sound]);

    const set = useCallback((device, change) => {
        // a button and a touch screen are let go with the hand, a knob stays
        if (!MOMENTARY.some(key => key in change)) {
            inputs.current[device] = Object.assign({}, inputs.current[device], change);
        }
        if (simulation.current) simulation.current.send({do: 'set', device, change});
        setView(before => Object.assign({}, before, {
            states: Object.assign({}, before.states, {[device]: Object.assign({}, before.states[device], change)})
        }));
    }, []);

    const feed = useCallback((device, change) => {
        if (simulation.current) simulation.current.send({do: 'set', device, change});
    }, []);

    useEffect(() => () => {
        if (simulation.current) simulation.current.stop();
        if (frame.current !== null) cancelAnimationFrame(frame.current);
    }, []);

    return {view, speed, now, run, stop, goBack, pause, setSpeed, set, feed};
};

export {useSimulation as default, viewAfter};
