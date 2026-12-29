/**
 * OpenBlock / MakerBlocks: the computer's microphone as React state: on only while a program runs whose simulated
 * microphone is set to it (docs/design-simulation.md).
 */
import {useEffect, useRef, useState} from 'react';

import LiveMicrophone from './live-microphone';

const HEARING = ['level-microphone', 'microphone', 'sound-sensor'];

/**
 * @param {?object} circuit - the simulated hardware
 * @param {object} simulation - of `useSimulation`
 * @param {object} simulation.view - what the run shows
 * @param {number} simulation.speed - simulated seconds per real one
 * @param {function(string, object): void} simulation.feed - gives a device something to hear
 * @returns {string} `off`, `asking`, `on`, or why it is not on: `insecure`, `refused`, `missing`
 */
const useMicrophone = (circuit, {view, speed, feed}) => {
    const [status, setStatus] = useState('off');
    const isRunning = view.status === 'starting' || view.status === 'running';
    const listeners = circuit ? circuit.devices.filter(({id, is}) =>
        HEARING.includes(is) && view.states[id] && view.states[id].source === 'live').map(({id}) => id) : [];
    // A sound needs its own time, and a paused program hears nothing.
    const hearing = useRef([]);
    hearing.current = speed === 1 && !view.paused ? listeners : [];
    const isNeeded = isRunning && listeners.length > 0;
    useEffect(() => {
        if (!isNeeded) return;
        const microphone = new LiveMicrophone((live, rate) => {
            hearing.current.forEach(id => feed(id, {live, rate}));
        });
        let isOver = false;
        setStatus('asking');
        microphone.open().then(result => {
            if (!isOver) setStatus(result);
        });
        return () => {
            isOver = true;
            microphone.close();
            setStatus('off');
        };
    }, [feed, isNeeded]);
    return status;
};

export {HEARING, useMicrophone as default};
