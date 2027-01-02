/**
 * OpenBlock / MakerBlocks: the Simulation tab's link to the rest of the editor (docs/design-simulation.md): the
 * hardware is the chosen board with the wiring diagram's parts and the board's settings, the program is the one of
 * the code panel, with the drivers an upload would bring. Leaving the tab ends the run. Where the parts sit in the 3D
 * view is kept with the project.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';
import {useIntl} from 'react-intl';
import {connect} from 'react-redux';
import VM from '@scratch/scratch-vm';
import {
    buildNets,
    bundledPartsFor,
    bundledRules,
    getBundledBoard,
    i2cAddress,
    loadBundledIndex
} from '@makerblocks/boards';
import {
    MODULES, SIMULATED_BOARDS, UNSEEN_PARTS, buildCircuit, fitAssembly, forRun, modulesWith, scattered,
    stateAtRest
} from '@makerblocks/simulator';

import pieceName from '../components/simulation-tab/piece-names';
import SimulationTabComponent from '../components/simulation-tab/simulation-tab.jsx';
import {useBoardVariant} from '../lib/boards/variants';
import errorBoundaryHOC from '../lib/error-boundary-hoc.jsx';
import {translateText} from '../lib/makerblocks-l10n';
import {pinPlanReasons} from '../lib/makerblocks-pin-plan';
import CameraEyes from '../lib/simulation/camera-eyes';
import {byDoubt, doubtfulBlocksOf, NOT_BUILT} from '../lib/simulation/doubts';
import {decodePictures} from '../lib/simulation/pictures';
import simulationFiles from '../lib/simulation/simulation-files';
import projectSoundFiles from '../lib/simulation/project-sounds';
import useCamera from '../lib/simulation/use-camera';
import useMicrophone from '../lib/simulation/use-microphone';
import useSimulation from '../lib/simulation/use-simulation';
import useSound from '../lib/simulation/use-sound';
import {ensureBoard, layoutOf, withoutBoard} from '../lib/wiring/diagram';
import {CATALOGUES_KEY, buildLibrary} from '../lib/wiring/library';
import {usePreference} from '../lib/wiring/preferences';
import {changeAssembly, changeKeys, redoAssembly, undoAssembly} from '../reducers/assembly';
import {openDeviceLibrary} from '../reducers/modals';

const SUPPORTED = SIMULATED_BOARDS.map(id => getBundledBoard(id).manifest.name);
const NONE = [];
/** Millimetres between two pads of a wiring diagram, and the height of a part nobody has made a module for. */
const PITCH = 2.54;
const BOX_HEIGHT = 6;

/**
 * A plain box for a part without a module, as large as its drawing on the Wiring tab.
 * @param {object} part - the part's definition
 * @returns {object} a module of @makerblocks/simulator
 */
const boxOf = part => {
    const {width, height} = layoutOf(part);
    const size = [Math.max(6, width * PITCH), BOX_HEIGHT, Math.max(6, height * PITCH)];
    const shape = [{box: size, at: [0, BOX_HEIGHT / 2, 0], color: '#a9b4c4'}];
    return {size, shape, spots: {}, modules: {}};
};

const SimulationTab = props => {
    const {assembly, canRedo, canUndo, code, deviceId, diagram, isRealtimeMode, keys, onAssembly, onChooseBoard,
        onKeys, onRedo, onUndo, source, vm} = props;
    const intl = useIntl();
    const [catalogues] = usePreference(CATALOGUES_KEY, NONE);
    const {variant} = useBoardVariant(vm, deviceId);
    const board = deviceId ? vm.runtime.boards.get(vm.runtime.analysisRealDeviceId(deviceId)) : null;
    const manifest = board ? board.manifest : null;
    const wiring = useMemo(() => {
        if (!manifest || !SIMULATED_BOARDS.includes(manifest.id)) return null;
        const {catalogue} = buildLibrary(bundledPartsFor(manifest, variant), loadBundledIndex(), catalogues,
            diagram.definitions, intl.locale);
        // a board without pins to wire to is no part of the diagram; one chosen before it may still be there
        const wired = catalogue[manifest.id] ?
            ensureBoard(diagram, catalogue, manifest.id, bundledRules([])) :
            withoutBoard(diagram);
        return {catalogue, wired};
    }, [catalogues, diagram, intl.locale, manifest, variant]);
    const circuit = useMemo(() => {
        if (!wiring) return null;
        const {catalogue, wired} = wiring;
        const settings = Object.fromEntries(vm.boardSettings().settings.map(({id, value}) => [id, value]));
        return buildCircuit(manifest.id, {
            parts: wired.parts,
            nets: buildNets(wired, catalogue),
            addressOf: part => (catalogue[part.part] ? i2cAddress(catalogue[part.part], part.config) : null)
        }, settings);
    }, [manifest, vm, wiring]);
    // `code` is made of the blocks: other blocks, other doubts
    const doubts = useMemo(() => {
        if (!code) return NONE;
        const used = new Set(vm.runtime.capabilities.usedOpcodes());
        return byDoubt(doubtfulBlocksOf(vm).filter(({type}) => used.has(type)))
            .filter(({sentence}) => sentence !== NOT_BUILT)
            .map(({sentence, names}) => ({sentence: translateText(sentence, intl.locale), names}));
    }, [code, intl.locale, vm]);
    const {models} = assembly;
    const things = useMemo(() => {
        if (!wiring) return {boxes: {}, plugs: NONE, wired: NONE, moduleOf: null, nameOf: null};
        const {catalogue} = wiring;
        const parts = wiring.wired.parts.filter(({part}) => catalogue[part] && !UNSEEN_PARTS.has(part));
        if (!catalogue[manifest.id]) parts.unshift({id: 'board', name: manifest.name, part: manifest.id});
        const boxes = Object.fromEntries(parts.filter(({part}) => !MODULES[part])
            .map(({part}) => [part, boxOf(catalogue[part])]));
        const names = Object.fromEntries(parts.map(({id, name, part}) => [id,
            part === manifest.id ? manifest.name : name]));
        return {
            boxes,
            plugs: wiring.wired.plugs || NONE,
            wired: parts.map(({id, part}) => ({id, use: part})),
            moduleOf: modulesWith(boxes, models),
            nameOf: (id, use) => names[id] || pieceName(intl, use, id.slice(id.indexOf('+') + 1), models)
        };
    }, [intl, manifest, models, wiring]);
    const world = useMemo(() => ({
        assembly: things.moduleOf ?
            fitAssembly(assembly, things.wired, things.moduleOf, things.plugs) : assembly,
        canRedo,
        canUndo,
        moduleOf: things.moduleOf,
        nameOf: things.nameOf
    }), [assembly, canRedo, canUndo, things]);
    const saved = useMemo(() => (Object.keys(keys).length ? Object.assign({}, assembly, {keys}) : assembly),
        [assembly, keys]);
    useEffect(() => {
        if (source === 'user' && vm.runtime.assembly !== saved) vm.setAssembly(saved);
    }, [saved, source, vm]);
    const [isIn3d, setIsIn3d] = usePreference('simulation3d', true);
    const [left, setLeft] = useState({missing: NONE, outdated: NONE});
    const [refused, setRefused] = useState(null);
    const sound = useSound();
    const [eyes] = useState(() => new CameraEyes());
    const simulation = useSimulation(sound.player, eyes);
    const {view, speed, now, run, stop, goBack, pause, setSpeed, set, feed} = simulation;
    // the sheet of an e-paper board and the glass of a screen are there before anything is on them
    const resting = useMemo(() => Object.fromEntries((circuit ? circuit.devices : [])
        .map(device => [device.id, stateAtRest(device)]).filter(([, state]) => state)), [circuit]);
    const shown = useMemo(() => Object.assign({}, view, {states: Object.assign({}, resting, view.states)}),
        [resting, view]);
    const microphone = useMicrophone(circuit, simulation);
    const camera = useCamera(eyes, circuit, world, simulation);
    const runAsked = useRef(0);
    const handleRun = useCallback(() => {
        // What stops an upload stops a run: a block whose part has no wire to the board has no pin to use.
        const problems = pinPlanReasons().map(text => translateText(text, intl.locale));
        setRefused(problems.length ? {circuit, code, problems} : null);
        if (problems.length) return;
        // in the click: a browser gives no sound card later
        sound.player.open();
        const drivers = simulationFiles(vm.programDrivers(code), vm.runtime.packs);
        setLeft(drivers);
        const start = ([files, pictures]) => run({
            circuit,
            program: code,
            files: Object.assign({}, drivers.files, files),
            natives: drivers.natives,
            world: {assembly: forRun(scattered(world.assembly)), modules: things.boxes, pictures: pictures || {}}
        });
        const loading = [projectSoundFiles(vm, deviceId, code), decodePictures(world.assembly)];
        const asked = ++runAsked.current;
        if (loading.some(Boolean)) {
            Promise.all(loading).then(loaded => asked === runAsked.current && start(loaded));
        } else {
            start([]);
        }
    }, [circuit, code, deviceId, intl.locale, run, sound.player, things, vm, world]);
    // a new part, an undo: what moved was the world before it
    useEffect(() => goBack, [goBack, world.assembly]);
    // a run still being prepared does not start after the tab is left
    useEffect(() => () => {
        runAsked.current = -1;
    }, []);
    // The problems hold until the wiring or the program changes.
    const problems = refused && refused.circuit === circuit && refused.code === code ? refused.problems : NONE;
    return (
        <SimulationTabComponent
            boardName={manifest ? manifest.name : null}
            camera={camera}
            circuit={circuit}
            doubts={doubts}
            eyes={eyes}
            isIn3d={isIn3d}
            isOlderVersion={variant === 'v1'}
            isRealtimeMode={isRealtimeMode}
            keys={keys}
            microphone={microphone}
            missing={left.missing}
            outdated={left.outdated}
            now={now}
            problems={problems}
            sound={sound}
            speed={speed}
            supported={SUPPORTED}
            view={shown}
            world={world}
            onAssembly={onAssembly}
            onBack={goBack}
            onChooseBoard={onChooseBoard}
            onFeed={feed}
            onIn3d={setIsIn3d}
            onKeys={onKeys}
            onPause={pause}
            onRedo={onRedo}
            onRun={handleRun}
            onSet={set}
            onSpeed={setSpeed}
            onStop={stop}
            onUndo={onUndo}
        />
    );
};

SimulationTab.propTypes = {
    assembly: PropTypes.shape({
        items: PropTypes.arrayOf(PropTypes.object),
        models: PropTypes.objectOf(PropTypes.object),
        version: PropTypes.number
    }).isRequired,
    canRedo: PropTypes.bool.isRequired,
    canUndo: PropTypes.bool.isRequired,
    code: PropTypes.string.isRequired,
    deviceId: PropTypes.string,
    diagram: PropTypes.shape({
        definitions: PropTypes.objectOf(PropTypes.object),
        parts: PropTypes.arrayOf(PropTypes.object),
        wires: PropTypes.arrayOf(PropTypes.object)
    }).isRequired,
    isRealtimeMode: PropTypes.bool,
    keys: PropTypes.objectOf(PropTypes.string).isRequired,
    onAssembly: PropTypes.func.isRequired,
    onChooseBoard: PropTypes.func.isRequired,
    onKeys: PropTypes.func.isRequired,
    onRedo: PropTypes.func.isRequired,
    onUndo: PropTypes.func.isRequired,
    source: PropTypes.string.isRequired,
    vm: PropTypes.instanceOf(VM).isRequired
};

const mapStateToProps = state => ({
    assembly: state.scratchGui.assembly.assembly,
    canRedo: state.scratchGui.assembly.future.length > 0,
    canUndo: state.scratchGui.assembly.past.length > 0,
    code: state.scratchGui.code.codeEditorValue,
    deviceId: state.scratchGui.device.deviceId,
    diagram: state.scratchGui.wiring.diagram,
    isRealtimeMode: state.scratchGui.programMode ? state.scratchGui.programMode.isRealtimeMode : false,
    keys: state.scratchGui.assembly.keys,
    source: state.scratchGui.assembly.source
});

const mapDispatchToProps = dispatch => ({
    onAssembly: assembly => dispatch(changeAssembly(assembly)),
    onChooseBoard: () => dispatch(openDeviceLibrary()),
    onKeys: keys => dispatch(changeKeys(keys)),
    onRedo: () => dispatch(redoAssembly()),
    onUndo: () => dispatch(undoAssembly())
});

export default errorBoundaryHOC('Simulation Tab')(
    connect(mapStateToProps, mapDispatchToProps)(SimulationTab)
);
