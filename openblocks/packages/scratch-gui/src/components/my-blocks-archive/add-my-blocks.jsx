/**
 * OpenBlock / MakerBlocks: the "Add from archive" dialog (docs/design-my-blocks-archive.md): first the archive, from a
 * file or a web address, then the My Blocks it holds.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useRef} from 'react';
import {defineMessages, FormattedMessage, useIntl} from 'react-intl';

import Modal from '../../containers/modal.jsx';
import ArchiveError from './archive-error.jsx';
import MyBlockList from './my-block-list.jsx';

import styles from './my-blocks-archive.css';

const messages = defineMessages({
    title: {
        id: 'gui.makerblocks.myBlocks.addTitle',
        defaultMessage: 'Add My Blocks from an archive',
        description: 'Title of the dialog that copies My Blocks out of a project file'
    },
    address: {
        id: 'gui.makerblocks.myBlocks.address',
        defaultMessage: 'Web address of the file',
        description: 'Label of the field for the web address of an archive of My Blocks'
    }
});

const RecentAddress = ({address, onOpen}) => {
    const handleClick = useCallback(() => onOpen(address), [address, onOpen]);
    return (
        <li>
            <button
                className={styles.recent}
                title={address}
                type="button"
                onClick={handleClick}
            >
                {address}
            </button>
        </li>
    );
};

RecentAddress.propTypes = {
    address: PropTypes.string.isRequired,
    onOpen: PropTypes.func.isRequired
};

const ChooseArchive = ({address, busy, error, recent, onAddressChange, onOpenAddress, onOpenFile}) => {
    const intl = useIntl();
    const fileInput = useRef(null);
    const handleFileClick = useCallback(() => fileInput.current.click(), []);
    const handleFile = useCallback(event => {
        const [file] = event.target.files;
        event.target.value = '';
        if (file) onOpenFile(file);
    }, [onOpenFile]);
    const handleChange = useCallback(event => onAddressChange(event.target.value), [onAddressChange]);
    const handleSubmit = useCallback(event => {
        event.preventDefault();
        onOpenAddress(address);
    }, [address, onOpenAddress]);
    return (
        <React.Fragment>
            <p className={styles.intro}>
                <FormattedMessage
                    defaultMessage="Open a project (.sb3) or a sprite (.sprite3), then pick the My Blocks you want from it." // eslint-disable-line @stylistic/max-len
                    description="Start of the dialog that copies My Blocks out of a project file"
                    id="gui.makerblocks.myBlocks.addIntro"
                />
            </p>
            <div>
                <button
                    className={styles.okButton}
                    disabled={busy}
                    type="button"
                    onClick={handleFileClick}
                >
                    <FormattedMessage
                        defaultMessage="Open a file"
                        description="Button that chooses an archive of My Blocks from the computer"
                        id="gui.makerblocks.myBlocks.openFile"
                    />
                </button>
                <input
                    accept=".sb3,.sprite3"
                    className={styles.fileInput}
                    data-testid="my-blocks-file"
                    ref={fileInput}
                    tabIndex="-1"
                    type="file"
                    onChange={handleFile}
                />
            </div>
            <form
                className={styles.addressForm}
                onSubmit={handleSubmit}
            >
                <label
                    className={styles.addressLabel}
                    htmlFor="my-blocks-address"
                >
                    <FormattedMessage {...messages.address} />
                </label>
                <div className={styles.addressRow}>
                    <input
                        className={styles.address}
                        disabled={busy}
                        id="my-blocks-address"
                        placeholder="https://"
                        spellCheck="false"
                        type="text"
                        value={address}
                        onChange={handleChange}
                    />
                    <button
                        className={styles.button}
                        disabled={busy || !address.trim()}
                        type="submit"
                    >
                        <FormattedMessage
                            defaultMessage="Open"
                            description="Button that reads an archive of My Blocks from the web address typed"
                            id="gui.makerblocks.myBlocks.open"
                        />
                    </button>
                </div>
            </form>
            {recent.length > 0 && (
                <nav aria-label={intl.formatMessage(messages.address)}>
                    <h3 className={styles.spriteName}>
                        <FormattedMessage
                            defaultMessage="Used before"
                            description="Heading over the web addresses of archives that were opened before"
                            id="gui.makerblocks.myBlocks.recent"
                        />
                    </h3>
                    <ul
                        className={styles.recents}
                        data-testid="my-blocks-recent"
                    >
                        {recent.map(known => (
                            <RecentAddress
                                address={known}
                                key={known}
                                onOpen={onOpenAddress}
                            />
                        ))}
                    </ul>
                </nav>
            )}
            {busy && (
                <p role="status">
                    <FormattedMessage
                        defaultMessage="Reading the archive…"
                        description="Shown while an archive of My Blocks is read"
                        id="gui.makerblocks.myBlocks.reading"
                    />
                </p>
            )}
            {error && <ArchiveError {...error} />}
        </React.Fragment>
    );
};

ChooseArchive.propTypes = {
    address: PropTypes.string.isRequired,
    busy: PropTypes.bool,
    error: PropTypes.shape({code: PropTypes.string, status: PropTypes.number}),
    onAddressChange: PropTypes.func.isRequired,
    onOpenAddress: PropTypes.func.isRequired,
    onOpenFile: PropTypes.func.isRequired,
    recent: PropTypes.arrayOf(PropTypes.string).isRequired
};

const ArchiveContents = ({busy, error, intoStage, list, name, sprite, onOther}) => (
    <React.Fragment>
        <div className={styles.archive}>
            <span
                className={styles.archiveName}
                title={name}
            >
                {name}
            </span>
            <button
                className={styles.link}
                disabled={busy}
                type="button"
                onClick={onOther}
            >
                <FormattedMessage
                    defaultMessage="Choose another archive"
                    description="Goes back from an archive's My Blocks to the choice of the file"
                    id="gui.makerblocks.myBlocks.other"
                />
            </button>
        </div>
        {list.rows.length ? (
            <React.Fragment>
                <p className={styles.intro}>
                    {intoStage ? (
                        <FormattedMessage
                            defaultMessage="The blocks you pick are added to the stage. Costumes and sounds are not copied." // eslint-disable-line @stylistic/max-len
                            description="Over the list of an archive's My Blocks, when the stage is selected"
                            id="gui.makerblocks.myBlocks.intoStage"
                        />
                    ) : (
                        <FormattedMessage
                            defaultMessage="The blocks you pick are added to {sprite}. Costumes and sounds are not copied." // eslint-disable-line @stylistic/max-len
                            description="Over the list of an archive's My Blocks; {sprite} is the selected sprite's name" // eslint-disable-line @stylistic/max-len
                            id="gui.makerblocks.myBlocks.intoSprite"
                            values={{sprite: <b>{sprite}</b>}}
                        />
                    )}
                </p>
                <MyBlockList {...list} />
            </React.Fragment>
        ) : (
            <p data-testid="my-blocks-none">
                <FormattedMessage
                    defaultMessage="There are no My Blocks in this archive."
                    description="The project file opened holds no My Blocks"
                    id="gui.makerblocks.myBlocks.none"
                />
            </p>
        )}
        {error && <ArchiveError {...error} />}
    </React.Fragment>
);

ArchiveContents.propTypes = {
    busy: PropTypes.bool,
    error: PropTypes.shape({code: PropTypes.string}),
    intoStage: PropTypes.bool,
    list: PropTypes.shape({rows: PropTypes.arrayOf(PropTypes.object)}).isRequired,
    name: PropTypes.string,
    onOther: PropTypes.func.isRequired,
    sprite: PropTypes.string
};

const AddMyBlocks = ({busy, contents, count, error, source, onAdd, onClose}) => {
    const intl = useIntl();
    return (
        <Modal
            className={styles.modalContent}
            contentLabel={intl.formatMessage(messages.title)}
            id="makerblocksAddMyBlocks"
            onRequestClose={onClose}
        >
            <div
                className={styles.body}
                data-testid="add-my-blocks"
            >
                {contents ? (
                    <ArchiveContents
                        busy={busy}
                        error={error}
                        {...contents}
                    />
                ) : (
                    <ChooseArchive
                        busy={busy}
                        error={error}
                        {...source}
                    />
                )}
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
                {contents && contents.list.rows.length > 0 && (
                    <button
                        className={styles.okButton}
                        data-testid="my-blocks-add"
                        disabled={busy || count === 0}
                        type="button"
                        onClick={onAdd}
                    >
                        <FormattedMessage
                            defaultMessage="{count, plural, one {Add # block} other {Add # blocks}}"
                            description="Button that adds the ticked My Blocks to the project"
                            id="gui.makerblocks.myBlocks.add"
                            values={{count}}
                        />
                    </button>
                )}
            </div>
        </Modal>
    );
};

AddMyBlocks.propTypes = {
    busy: PropTypes.bool,
    contents: PropTypes.shape(ArchiveContents.propTypes),
    count: PropTypes.number.isRequired,
    error: PropTypes.shape({code: PropTypes.string, status: PropTypes.number}),
    onAdd: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
    source: PropTypes.shape(ChooseArchive.propTypes)
};

export default AddMyBlocks;
