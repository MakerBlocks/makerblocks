/**
 * OpenBlock / MakerBlocks: what the simulated cameras see as React state (docs/design-simulation.md). The computer's
 * own camera is on only while a program runs whose simulated camera is set to it.
 */
import {useEffect, useState} from 'react';

/**
 * @param {object} eyes - the CameraEyes that `useSimulation` got too
 * @param {?object} circuit - the simulated hardware
 * @param {object} world - `assembly` and `moduleOf` of the 3D world
 * @param {object} simulation - of `useSimulation`
 * @param {object} simulation.view - what the run shows
 * @param {number} simulation.speed - simulated seconds per real one
 * @returns {string} the computer's camera: `off`, `asking`, `on`, or why it is not on: `insecure`, `refused`, `missing`
 */
const useCamera = (eyes, circuit, {assembly, moduleOf}, {view, speed}) => {
    const [status, setStatus] = useState('off');
    const cameras = circuit ? circuit.devices.filter(({is}) => is === 'camera').map(({id}) => id) : [];
    const isThere = cameras.length > 0;
    const isRunning = view.status === 'starting' || view.status === 'running';
    const isNeeded = isRunning && cameras.some(id => view.states[id] && view.states[id].source === 'live');
    useEffect(() => {
        if (isThere) eyes.setWorld(assembly, moduleOf);
    }, [assembly, eyes, isThere, moduleOf]);
    useEffect(() => {
        eyes.play(isRunning && !view.paused ? speed : 0);
    }, [eyes, isRunning, speed, view.paused]);
    useEffect(() => {
        if (!isNeeded) return;
        let isOver = false;
        setStatus('asking');
        eyes.openLive().then(result => {
            if (!isOver) setStatus(result);
        });
        return () => {
            isOver = true;
            eyes.closeLive();
            setStatus('off');
        };
    }, [eyes, isNeeded]);
    useEffect(() => {
        if (isThere) return () => eyes.close();
    }, [eyes, isThere]);
    return status;
};

export default useCamera;
