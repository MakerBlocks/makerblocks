/**
 * OpenBlock / MakerBlocks: the Simulation tab's link to the rest of the editor (docs/design-simulation.md): the
 * hardware is the chosen board with the wiring diagram's parts and the board's settings, the program is the one of
 * the code panel, with the drivers an upload would bring. Leaving the tab ends the run.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useMemo, useState} from 'react';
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
import {SIMULATED_BOARDS, buildCircuit} from '@makerblocks/simulator';

import SimulationTabComponent from '../components/simulation-tab/simulation-tab.jsx';
import {useBoardVariant} from '../lib/boards/variants';
import errorBoundaryHOC from '../lib/error-boundary-hoc.jsx';
import simulationFiles from '../lib/simulation/simulation-files';
import useSimulation from '../lib/simulation/use-simulation';
import {ensureBoard} from '../lib/wiring/diagram';
import {CATALOGUES_KEY, buildLibrary} from '../lib/wiring/library';
import {usePreference} from '../lib/wiring/preferences';
import {openDeviceLibrary} from '../reducers/modals';

const SUPPORTED = SIMULATED_BOARDS.map(id => getBundledBoard(id).manifest.name);
const NONE = [];

const SimulationTab = ({code, deviceId, diagram, isRealtimeMode, onChooseBoard, vm}) => {
    const intl = useIntl();
    const [catalogues] = usePreference(CATALOGUES_KEY, NONE);
    const {variant} = useBoardVariant(vm, deviceId);
    const board = deviceId ? vm.runtime.boards.get(vm.runtime.analysisRealDeviceId(deviceId)) : null;
    const manifest = board ? board.manifest : null;
    const circuit = useMemo(() => {
        if (!manifest || !SIMULATED_BOARDS.includes(manifest.id)) return null;
        const {catalogue} = buildLibrary(bundledPartsFor(manifest, variant), loadBundledIndex(), catalogues,
            diagram.definitions, intl.locale);
        const wired = ensureBoard(diagram, catalogue, manifest.id, bundledRules([]));
        const settings = Object.fromEntries(vm.boardSettings().settings.map(({id, value}) => [id, value]));
        return buildCircuit(manifest.id, {
            parts: wired.parts,
            nets: buildNets(wired, catalogue),
            addressOf: part => (catalogue[part.part] ? i2cAddress(catalogue[part.part], part.config) : null)
        }, settings);
    }, [catalogues, diagram, intl.locale, manifest, variant, vm]);
    const [missing, setMissing] = useState(NONE);
    const {view, speed, now, run, stop, pause, setSpeed, set} = useSimulation();
    const handleRun = useCallback(() => {
        const drivers = simulationFiles(vm.programDrivers(code));
        setMissing(drivers.missing);
        run({circuit, program: code, files: drivers.files});
    }, [circuit, code, run, vm]);
    return (
        <SimulationTabComponent
            boardName={manifest ? manifest.name : null}
            circuit={circuit}
            isRealtimeMode={isRealtimeMode}
            missing={missing}
            now={now}
            speed={speed}
            supported={SUPPORTED}
            view={view}
            onChooseBoard={onChooseBoard}
            onPause={pause}
            onRun={handleRun}
            onSet={set}
            onSpeed={setSpeed}
            onStop={stop}
        />
    );
};

SimulationTab.propTypes = {
    code: PropTypes.string.isRequired,
    deviceId: PropTypes.string,
    diagram: PropTypes.shape({
        definitions: PropTypes.objectOf(PropTypes.object),
        parts: PropTypes.arrayOf(PropTypes.object),
        wires: PropTypes.arrayOf(PropTypes.object)
    }).isRequired,
    isRealtimeMode: PropTypes.bool,
    onChooseBoard: PropTypes.func.isRequired,
    vm: PropTypes.instanceOf(VM).isRequired
};

const mapStateToProps = state => ({
    code: state.scratchGui.code.codeEditorValue,
    deviceId: state.scratchGui.device.deviceId,
    diagram: state.scratchGui.wiring.diagram,
    isRealtimeMode: state.scratchGui.programMode ? state.scratchGui.programMode.isRealtimeMode : false
});

const mapDispatchToProps = dispatch => ({
    onChooseBoard: () => dispatch(openDeviceLibrary())
});

export default errorBoundaryHOC('Simulation Tab')(
    connect(mapStateToProps, mapDispatchToProps)(SimulationTab)
);
