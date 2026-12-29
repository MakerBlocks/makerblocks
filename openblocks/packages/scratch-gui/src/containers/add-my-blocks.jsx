/**
 * OpenBlock / MakerBlocks: "+ Add from archive" of the My Blocks category (docs/design-my-blocks-archive.md). Reads the
 * archive, keeps the choices, and hands what is to be added to the workspace's owner.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useMemo, useRef, useState} from 'react';

import AddMyBlocksComponent from '../components/my-blocks-archive/add-my-blocks.jsx';
import {errorMessages} from '../components/my-blocks-archive/messages';
import log from '../lib/log';
import {
    AddressError, SIZE_LIMIT, fetchArchive, recentAddresses, rememberAddress
} from '../lib/my-blocks-archive/archive-url';
import {allChosen, chooseAll, firstChoices, givenChoice, importRows, toggled} from '../lib/my-blocks-archive/choices';

const AddMyBlocks = ({vm, onAdd, onClose}) => {
    const [address, setAddress] = useState('');
    const [recent, setRecent] = useState(() => recentAddresses(window.localStorage));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const [opened, setOpened] = useState(null); // {archive, here, name}
    const [choices, setChoices] = useState({});
    const running = useRef(new AbortController()); // what is being read or added, stopped when the dialog closes
    useEffect(() => () => running.current.abort(), []);

    const failed = useCallback((problem, otherwise) => {
        log.warn('My Blocks archive:', problem);
        setError(errorMessages[problem.code] ? {code: problem.code, status: problem.status} : {code: otherwise});
    }, []);

    const open = useCallback(async (name, read, onRead) => {
        const controller = new AbortController();
        running.current = controller;
        setBusy(true);
        setError(null);
        try {
            const archive = await vm.readMyBlocks(await read(controller.signal));
            if (controller.signal.aborted) return;
            if (onRead) onRead();
            const {here} = vm.planMyBlocks(archive, {});
            setOpened({archive, here, name});
            setChoices(firstChoices(archive.entries, here));
        } catch (problem) {
            if (controller.signal.aborted) return;
            failed(problem, 'not-a-project');
        }
        setBusy(false);
    }, [failed, vm]);
    const handleOpenFile = useCallback(file => open(file.name, () => {
        if (file.size > SIZE_LIMIT) throw new AddressError('too-big');
        return file.arrayBuffer();
    }), [open]);
    const handleOpenAddress = useCallback(typed => {
        setAddress(typed);
        const kept = typed.trim();
        return open(kept, signal => fetchArchive(kept, {signal}),
            () => setRecent(rememberAddress(window.localStorage, kept)));
    }, [open]);
    const handleOther = useCallback(() => {
        setOpened(null);
        setError(null);
    }, []);

    const target = vm.editingTarget;
    const rows = useMemo(() => (opened ? importRows(
        opened.archive.entries,
        chosen => vm.planMyBlocks(opened.archive, chosen),
        choices,
        (name, type) => Boolean(target.lookupVariableByNameAndType(name, type))
    ) : []), [choices, opened, target, vm]);
    const all = Boolean(opened) && allChosen(opened.archive.entries, opened.here, choices);
    const handleToggle = useCallback(row => setChoices(toggled(row, choices)), [choices]);
    const handleChoose = useCallback((id, how) => setChoices(givenChoice(choices, id, how)), [choices]);
    const handleToggleAll = useCallback(() =>
        setChoices(all ? {} : chooseAll(opened.archive.entries, opened.here, choices)), [all, choices, opened]);

    const handleAdd = useCallback(async () => {
        const {signal} = running.current;
        setBusy(true);
        setError(null);
        try {
            const prepared = await vm.prepareMyBlocks(opened.archive, choices);
            if (!signal.aborted) onAdd(prepared);
        } catch (problem) {
            if (signal.aborted) return;
            failed(problem, 'add');
            setBusy(false);
        }
    }, [choices, failed, onAdd, opened, vm]);

    return (
        <AddMyBlocksComponent
            busy={busy}
            contents={opened && {
                intoStage: target.isStage,
                list: {
                    all,
                    canChooseAll: all || rows.some(row => row.entry.fits && !row.disabled && !row.clash),
                    rows,
                    onChoose: handleChoose,
                    onToggle: handleToggle,
                    onToggleAll: handleToggleAll
                },
                name: opened.name,
                sprite: target.getName(),
                onOther: handleOther
            }}
            count={rows.filter(row => row.ticked).length}
            error={error}
            source={{
                address,
                recent,
                onAddressChange: setAddress,
                onOpenAddress: handleOpenAddress,
                onOpenFile: handleOpenFile
            }}
            onAdd={handleAdd}
            onClose={onClose}
        />
    );
};

AddMyBlocks.propTypes = {
    onAdd: PropTypes.func.isRequired, // puts `vm.prepareMyBlocks` on the workspace and closes the dialog
    onClose: PropTypes.func.isRequired,
    vm: PropTypes.shape({
        editingTarget: PropTypes.object,
        planMyBlocks: PropTypes.func,
        prepareMyBlocks: PropTypes.func,
        readMyBlocks: PropTypes.func
    }).isRequired
};

export default AddMyBlocks;
