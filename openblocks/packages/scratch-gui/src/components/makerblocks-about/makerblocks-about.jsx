/**
 * OpenBlock / MakerBlocks: the About box (the mock-up approved on 2026-12-13), mounted once in the menu bar and opened
 * from the Settings menu (`MakerBlocksAboutMenuItem`).
 */
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useState} from 'react';
import {FormattedMessage, defineMessage, useIntl} from 'react-intl';

import Modal from '../../containers/modal.jsx';
import {MenuItem} from '../menu/menu.jsx';
import {
    EDITOR_BUILD,
    aboutLinks,
    boardSoftware,
    editorVersion,
    onOpenAbout,
    openAbout
} from '../../lib/makerblocks-about';
import characterIcon from '../../../static/favicon.svg';

import infoIcon from '../menu-bar/icon--info.svg';
import menuStyles from '../menu-bar/settings-menu.css';
import styles from './makerblocks-about.css';

const titleMessage = defineMessage({
    id: 'gui.makerblocksAbout.title',
    defaultMessage: 'About',
    description: 'Title of the About box'
});

const MakerBlocksAbout = ({build, vm}) => {
    const intl = useIntl();
    const [open, setOpen] = useState(false);
    useEffect(() => onOpenAbout(() => setOpen(true)), []);
    const handleClose = useCallback(() => setOpen(false), []);
    if (!open) return null;
    const {kind, version} = editorVersion(build);
    const links = aboutLinks(build);
    const boards = boardSoftware(vm);
    return (
        <Modal
            className={styles.modalContent}
            contentLabel={intl.formatMessage(titleMessage)}
            id="makerblocksAbout"
            onRequestClose={handleClose}
        >
            <div
                className={styles.body}
                data-testid="makerblocks-about"
            >
                <div className={styles.heading}>
                    <img
                        alt=""
                        className={styles.character}
                        src={characterIcon}
                    />
                    <div>
                        <div className={styles.name}>{'MakerBlocks'}</div>
                        <div className={styles.subtitle}>
                            {kind === 'development' ? (
                                <FormattedMessage
                                    defaultMessage="Development build {commit} · a block editor for maker boards, based on Scratch" // eslint-disable-line @stylistic/max-len
                                    description="The About box, for an editor built before the first release: the commit it was built from (a short hash) and what it is" // eslint-disable-line @stylistic/max-len
                                    id="gui.makerblocksAbout.development"
                                    values={{commit: version}}
                                />
                            ) : (
                                <FormattedMessage
                                    defaultMessage="Version {version} · a block editor for maker boards, based on Scratch" // eslint-disable-line @stylistic/max-len
                                    description="The About box: the editor's version (a release tag such as v2.0.0, or after it the number of later changes and the commit, such as v2.0.0 + 3 · 5e1f0aa) and what it is" // eslint-disable-line @stylistic/max-len
                                    id="gui.makerblocksAbout.version"
                                    values={{version}}
                                />
                            )}
                        </div>
                    </div>
                </div>
                {boards.length > 0 && (
                    <div className={styles.boards}>
                        <div className={styles.boardsTitle}>
                            <FormattedMessage
                                defaultMessage="Board software in this version"
                                description="The About box: heading of the list of firmware images"
                                id="gui.makerblocksAbout.boards"
                            />
                        </div>
                        {boards.map(board => (
                            <div key={board.name}>
                                {`${board.name} · image ${board.version}${
                                    board.apiVersion ? ` · board API ${board.apiVersion}` : ''}`}
                            </div>
                        ))}
                    </div>
                )}
                <div className={styles.links}>
                    <a
                        href={links.source}
                        rel="noopener noreferrer"
                        target="_blank"
                    >
                        <FormattedMessage
                            defaultMessage="Source code (AGPL-3.0)"
                            description="The About box: link to the source code"
                            id="gui.makerblocksAbout.source"
                        />
                    </a>
                    <a
                        href={links.releaseNotes}
                        rel="noopener noreferrer"
                        target="_blank"
                    >
                        {kind === 'development' ? (
                            <FormattedMessage
                                defaultMessage="Changes in this build"
                                description="The About box, for an editor built before the first release: link to the list of changes it was built from" // eslint-disable-line @stylistic/max-len
                                id="gui.makerblocksAbout.changes"
                            />
                        ) : (
                            <FormattedMessage
                                defaultMessage="What's new in {version}"
                                description="The About box: link to the release notes (or, after a release, the changes since it)" // eslint-disable-line @stylistic/max-len
                                id="gui.makerblocksAbout.releaseNotes"
                                values={{version}}
                            />
                        )}
                    </a>
                    <a
                        href={links.guide}
                        rel="noopener noreferrer"
                        target="_blank"
                    >
                        <FormattedMessage
                            defaultMessage="User guide"
                            description="The About box: link to the user guide"
                            id="gui.makerblocksAbout.guide"
                        />
                    </a>
                    <a
                        href={links.issues}
                        rel="noopener noreferrer"
                        target="_blank"
                    >
                        <FormattedMessage
                            defaultMessage="Report a problem"
                            description="The About box: link to report an issue"
                            id="gui.makerblocksAbout.issues"
                        />
                    </a>
                </div>
                <div className={styles.note}>
                    <FormattedMessage
                        defaultMessage="Not affiliated with the Scratch Foundation or with the makers of the boards. Scratch is a project of the Scratch Foundation." // eslint-disable-line @stylistic/max-len
                        description="The About box: the trademark note"
                        id="gui.makerblocksAbout.note"
                    />
                </div>
            </div>
        </Modal>
    );
};

MakerBlocksAbout.propTypes = {
    build: PropTypes.shape({
        tag: PropTypes.string,
        ahead: PropTypes.number,
        commit: PropTypes.string
    }),
    vm: PropTypes.shape({runtime: PropTypes.object})
};

MakerBlocksAbout.defaultProps = {
    build: EDITOR_BUILD
};

/** The Settings menu's "About MakerBlocks" item. */
export const MakerBlocksAboutMenuItem = () => (
    <MenuItem
        data-testid="makerblocks-about-item"
        onClick={openAbout}
    >
        <div className={menuStyles.option}>
            <img
                alt=""
                src={infoIcon}
                style={{width: 24}}
            />
            <FormattedMessage
                defaultMessage="About MakerBlocks"
                description="Settings menu item opening the About box"
                id="gui.makerblocksAbout.menuItem"
            />
        </div>
    </MenuItem>
);

export default MakerBlocksAbout;
