/**
 * OpenBlock / MakerBlocks: chooses the part an imported extension works (`PartChoiceWindow`) and puts it on the wiring
 * diagram, wired as far as that is known (lib/wiring/extension-part.js).
 */
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useMemo, useState} from 'react';
import {useIntl} from 'react-intl';
import {connect} from 'react-redux';
import VM from '@scratch/scratch-vm';
import {bundledPartsFor, bundledRules, loadBundledIndex} from '@makerblocks/boards';
import {MODULES} from '@makerblocks/simulator';

import PartChoiceWindow from '../components/pack-library/part-choice-window.jsx';
import {useBoardVariant} from '../lib/boards/variants';
import {closestParts, evidenceOf} from '../lib/wiring/closest-parts';
import {diagramToSave, ensureBoard} from '../lib/wiring/diagram';
import {PLAIN_BLOCK, partOfExtension, placeForExtension} from '../lib/wiring/extension-part';
import {buildLibrary} from '../lib/wiring/library';
import {loadListing} from '../lib/wiring/listing';
import {buildPartsIndex, targetOfBoard} from '../lib/wiring/parts-search';
import {changeWiring} from '../reducers/wiring';

const NONE = [];
/** The extension's own name: the importer adds where it came from. */
const nameOf = record => record.pack.name.replace(/ \(imported from MakeCode\)$/, '');
const isSimulated = part => part !== PLAIN_BLOCK && part in MODULES;

const PartChoice = ({deviceId, diagram, onChangeWiring, onClose, pack, vm}) => {
    const intl = useIntl();
    const {variant} = useBoardVariant(vm, deviceId);
    const {manifest} = vm.runtime.boards.get(vm.runtime.analysisRealDeviceId(deviceId));
    const [listing, setListing] = useState();
    useEffect(() => {
        let isOpen = true;
        loadListing().then(loaded => isOpen && setListing(loaded));
        return () => {
            isOpen = false;
        };
    }, []);
    const {catalogue, collections} = useMemo(() => buildLibrary(bundledPartsFor(manifest, variant), loadBundledIndex(),
        NONE, diagram.definitions, intl.locale), [diagram.definitions, intl.locale, manifest, variant]);
    const record = vm.runtime.packs.get(pack);
    const evidence = useMemo(() => evidenceOf(record, listing), [listing, record]);
    const options = useMemo(() => {
        const target = targetOfBoard(manifest);
        const index = buildPartsIndex({catalogue, collections, listing, target});
        return closestParts(evidence, index, isSimulated, target).concat({
            part: PLAIN_BLOCK, name: catalogue[PLAIN_BLOCK].name, reason: 'plain'
        });
    }, [catalogue, collections, evidence, listing, manifest]);
    const placed = partOfExtension(diagram, pack);
    const [picked, setPicked] = useState(null);
    const chosen = picked || (placed ? placed.part : options[0].part);
    const handleAdd = useCallback(() => {
        const rules = bundledRules([]);
        const {diagram: next, id} = placeForExtension(ensureBoard(diagram, catalogue, manifest.id, rules),
            {catalogue, manifest}, {part: chosen, pack, name: nameOf(record), usesI2c: evidence.usesI2c});
        onChangeWiring(next);
        // the Wiring tab saves a change only once it was opened
        vm.setWiring(diagramToSave(next));
        onClose(next.parts.find(part => part.id === id).name);
    }, [catalogue, chosen, diagram, evidence, manifest, onChangeWiring, onClose, pack, record, vm]);
    const handleClose = useCallback(() => onClose(null), [onClose]);
    // `undefined` until the listing is there, or is known to be missing
    if (typeof listing === 'undefined') return null;
    return (
        <PartChoiceWindow
            chosen={chosen}
            current={placed ? placed.part : null}
            name={nameOf(record)}
            options={options}
            onAdd={handleAdd}
            onChoose={setPicked}
            onClose={handleClose}
        />
    );
};

PartChoice.propTypes = {
    deviceId: PropTypes.string.isRequired,
    diagram: PropTypes.shape({
        definitions: PropTypes.objectOf(PropTypes.object),
        parts: PropTypes.arrayOf(PropTypes.object)
    }).isRequired,
    onChangeWiring: PropTypes.func.isRequired,
    /** Called with the name of the part put on the diagram, or null */
    onClose: PropTypes.func.isRequired,
    /** The extension's pack */
    pack: PropTypes.string.isRequired,
    vm: PropTypes.instanceOf(VM).isRequired
};

const mapStateToProps = state => ({
    deviceId: state.scratchGui.device.deviceId,
    diagram: state.scratchGui.wiring.diagram
});
const mapDispatchToProps = dispatch => ({
    onChangeWiring: diagram => dispatch(changeWiring(diagram))
});

export default connect(mapStateToProps, mapDispatchToProps)(PartChoice);
