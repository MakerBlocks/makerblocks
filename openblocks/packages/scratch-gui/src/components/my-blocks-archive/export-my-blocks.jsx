/** OpenBlock / MakerBlocks: the "Export My Blocks" dialog (docs/design-my-blocks-archive.md). */
import PropTypes from 'prop-types';
import React from 'react';
import {defineMessages, FormattedMessage, useIntl} from 'react-intl';

import Modal from '../../containers/modal.jsx';
import ArchiveError from './archive-error.jsx';
import MyBlockList from './my-block-list.jsx';

import styles from './my-blocks-archive.css';

const messages = defineMessages({
    title: {
        id: 'gui.makerblocks.myBlocks.exportTitle',
        defaultMessage: 'Export My Blocks',
        description: 'Title of the dialog that saves My Blocks in a file for other projects'
    }
});

const ExportMyBlocks = ({busy, count, error, list, onClose, onSave}) => {
    const intl = useIntl();
    const hasBlocks = list.rows.length > 0;
    return (
        <Modal
            className={styles.modalContent}
            contentLabel={intl.formatMessage(messages.title)}
            id="makerblocksExportMyBlocks"
            onRequestClose={onClose}
        >
            <div
                className={styles.body}
                data-testid="export-my-blocks"
            >
                {hasBlocks ? (
                    <React.Fragment>
                        <p className={styles.intro}>
                            <FormattedMessage
                                defaultMessage="Pick the blocks to save in a file (.sb3). “Add from archive” takes them from there into other projects. Costumes and sounds are not saved." // eslint-disable-line @stylistic/max-len
                                description="Start of the dialog that saves My Blocks in a file. “Add from archive” is the button gui.makerblocks.myBlocks.addButton" // eslint-disable-line @stylistic/max-len
                                id="gui.makerblocks.myBlocks.exportIntro"
                            />
                        </p>
                        <MyBlockList {...list} />
                    </React.Fragment>
                ) : (
                    <p data-testid="my-blocks-none">
                        <FormattedMessage
                            defaultMessage="This project has no My Blocks yet. Make one with “Make a Block”, then you can export it here." // eslint-disable-line @stylistic/max-len
                            description="The export dialog of a project without My Blocks. “Make a Block” is Scratch's button in the My Blocks category" // eslint-disable-line @stylistic/max-len
                            id="gui.makerblocks.myBlocks.exportNone"
                        />
                    </p>
                )}
                {error && <ArchiveError {...error} />}
            </div>
            <div className={styles.footer}>
                <button
                    className={styles.button}
                    type="button"
                    onClick={onClose}
                >
                    <FormattedMessage
                        defaultMessage="Cancel"
                        description="Button in prompt for cancelling the dialog"
                        id="gui.prompt.cancel"
                    />
                </button>
                {hasBlocks && (
                    <button
                        className={styles.okButton}
                        data-testid="my-blocks-save"
                        disabled={busy || count === 0}
                        type="button"
                        onClick={onSave}
                    >
                        <FormattedMessage
                            defaultMessage="{count, plural, one {Save # block} other {Save # blocks}}"
                            description="Button that saves the ticked My Blocks in a file"
                            id="gui.makerblocks.myBlocks.save"
                            values={{count}}
                        />
                    </button>
                )}
            </div>
        </Modal>
    );
};

ExportMyBlocks.propTypes = {
    busy: PropTypes.bool,
    count: PropTypes.number.isRequired,
    error: PropTypes.shape({code: PropTypes.string}),
    list: PropTypes.shape({rows: PropTypes.arrayOf(PropTypes.object)}).isRequired,
    onClose: PropTypes.func.isRequired,
    onSave: PropTypes.func.isRequired
};

export default ExportMyBlocks;
