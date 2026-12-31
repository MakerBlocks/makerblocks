/**
 * OpenBlock / MakerBlocks: the simulator's sound as React state (docs/design-simulation.md).
 */
import {useCallback, useEffect, useMemo, useRef} from 'react';

import {usePreference} from '../wiring/preferences';
import SimulationSound from './sound';

/** The behaviours of devices that make a sound. */
const SOUNDING = ['amplifier', 'bluetooth-adapter', 'sounder'];

/**
 * @returns {object} `player` (a SimulationSound, the same one always), `isMuted`, `onMute(isMuted)` and
 * `samplesOf(deviceId)`; whether it is muted is remembered in this browser
 */
const useSound = () => {
    const ref = useRef(null);
    if (!ref.current) ref.current = new SimulationSound();
    const player = ref.current;
    const [isMuted, setIsMuted] = usePreference('simulationMuted', false);
    useEffect(() => player.setMuted(isMuted), [isMuted, player]);
    useEffect(() => () => player.close(), [player]);
    const samplesOf = useCallback(device => player.recentOf(device), [player]);
    return useMemo(() => ({player, isMuted, onMute: setIsMuted, samplesOf}), [isMuted, player, samplesOf]);
};

export {SOUNDING, useSound as default};
