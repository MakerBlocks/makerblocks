/**
 * OpenBlock / MakerBlocks: "Export" of the My Blocks category (docs/design-my-blocks-archive.md): saves the chosen My
 * Blocks of the project, and those they use, as an .sb3.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useMemo, useState} from 'react';
import {defineMessages, useIntl} from 'react-intl';

import ExportMyBlocksComponent from '../components/my-blocks-archive/export-my-blocks.jsx';
import log from '../lib/log';
import {saveFileAs} from '../lib/makerblocks-save-as';
import {allChosen, chooseAll, exportRows, exportable, toggled} from '../lib/my-blocks-archive/choices';

const messages = defineMessages({
    saveAs: {
        id: 'gui.makerblocks.myBlocks.saveAs',
        defaultMessage: 'Save the blocks as:',
        description: 'Asks for the file name when exporting My Blocks (browsers without a save dialog)'
    },
    fileName: {
        id: 'gui.makerblocks.myBlocks.fileName',
        defaultMessage: 'My Blocks',
        description: 'The file name offered when exporting My Blocks, without the ending'
    },
    fileType: {
        id: 'gui.makerblocks.project.fileType',
        defaultMessage: 'MakerBlocks project',
        description: 'The .sb3 file type, as the browser\'s save dialog names it'
    }
});
const NONE_HERE = new Set();

const ExportMyBlocks = ({vm, onClose}) => {
    const intl = useIntl();
    const [entries] = useState(() => exportable(vm.listMyBlocks()));
    const [choices, setChoices] = useState(() => chooseAll(entries, NONE_HERE, {}));
    const [busy, setBusy] = useState(false);
    const [error, setError] = useState(null);
    const rows = useMemo(() => exportRows(entries, choices), [choices, entries]);
    const all = allChosen(entries, NONE_HERE, choices);
    const handleToggle = useCallback(row => setChoices(toggled(row, choices)), [choices]);
    const handleToggleAll = useCallback(() =>
        setChoices(all ? {} : chooseAll(entries, NONE_HERE, {})), [all, entries]);
    const handleSave = useCallback(async () => {
        setBusy(true);
        setError(null);
        try {
            const name = await saveFileAs({
                suggestedName: intl.formatMessage(messages.fileName),
                fallbackName: 'my-blocks',
                extension: '.sb3',
                mimeType: 'application/x.scratch.sb3',
                description: intl.formatMessage(messages.fileType),
                promptMessage: intl.formatMessage(messages.saveAs),
                content: () => vm.exportMyBlocks(Object.keys(choices))
            });
            if (name) {
                onClose();
                return;
            }
        } catch (problem) {
            log.warn('My Blocks archive:', problem);
            setError({code: 'save'});
        }
        setBusy(false);
    }, [choices, intl, onClose, vm]);
    return (
        <ExportMyBlocksComponent
            busy={busy}
            count={rows.filter(row => row.ticked).length}
            error={error}
            list={{
                all,
                canChooseAll: rows.length > 0,
                rows,
                onToggle: handleToggle,
                onToggleAll: handleToggleAll
            }}
            onClose={onClose}
            onSave={handleSave}
        />
    );
};

ExportMyBlocks.propTypes = {
    onClose: PropTypes.func.isRequired,
    vm: PropTypes.shape({
        exportMyBlocks: PropTypes.func,
        listMyBlocks: PropTypes.func
    }).isRequired
};

export default ExportMyBlocks;
