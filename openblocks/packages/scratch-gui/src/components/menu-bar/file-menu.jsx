import React, {useCallback} from 'react';
import styles from './menu-bar.css';
import classNames from 'classnames';
import PropTypes from 'prop-types';
import {connect} from 'react-redux';

import fileIcon from './icon--file.svg';
import {useIntl, FormattedMessage, defineMessage, defineMessages} from 'react-intl';
import MenuBarMenu from './menu-bar-menu.jsx';
import {MenuItem, MenuSection} from '../menu/menu.jsx';
import SB3Downloader from '../../containers/sb3-downloader.jsx';
import dropdownCaret from './dropdown-caret.svg';
import useMenuNavigation from '../../hooks/use-menu-navigation';

import sharedMessages from '../../lib/shared-messages';
import log from '../../lib/log';

import {saveProjectAsCopy} from '../../reducers/project-state';
import {editCode, toggleLock} from '../../reducers/code';
import {choosePythonFile, rememberPythonName, savePythonFile} from '../../lib/makerblocks-python-file';

const fileMenu = defineMessage({
    id: 'gui.aria.fileMenu',
    defaultMessage: 'File menu',
    description: 'accessibility label for file menu'
});

// MakerBlocks: the code panel's own file items
const pythonMessages = defineMessages({
    load: {
        id: 'gui.makerblocks.code.loadPython',
        defaultMessage: 'Load Python code from your computer',
        description: 'File menu item (upload mode, code panel shown): put a .py file into the code editor'
    },
    save: {
        id: 'gui.makerblocks.code.savePython',
        defaultMessage: 'Save Python code to your computer',
        description: 'File menu item (upload mode, code panel shown): download the code editor\'s code as a .py file'
    },
    saveAs: {
        id: 'gui.makerblocks.code.saveAs',
        defaultMessage: 'Save the Python code as:',
        description: 'Asks for the file name when saving the code editor\'s code (browsers without a save dialog)'
    },
    fileType: {
        id: 'gui.makerblocks.code.fileType',
        defaultMessage: 'Python code',
        description: 'The .py file type, as the browser\'s save dialog names it'
    },
    replaceEdits: {
        id: 'gui.makerblocks.code.replaceEdits',
        defaultMessage: 'Replace the code in the editor with this file? Your changes to the code will be lost.',
        description: 'Asked when a Python file is loaded while the code editor holds code the person changed'
    }
});

const FileMenu = ({
    isRtl,
    canSave,
    canCreateCopy,
    canRemix,
    onClickNew,
    onClickSave,
    onClickSaveAsCopy,
    onClickRemix,
    onStartSelectingFileUpload,
    getSaveToComputerHandler,
    remixMessage,
    depth,
    codeEditorValue,
    isCodeEdited,
    isCodeEditorLocked,
    onLoadPythonCode,
    projectTitle,
    showPythonItems
}) => {
    const intl = useIntl();

    // MakerBlocks: the code goes into the editor unlocked, so that it stays (see lib/makerblocks-python-file.js)
    const handleLoadPython = useCallback(() => {
        choosePythonFile().then(file => {
            if (file === null) return;
            if (!isCodeEditorLocked && isCodeEdited &&
                !window.confirm(intl.formatMessage(pythonMessages.replaceEdits))) { // eslint-disable-line no-alert
                return;
            }
            onLoadPythonCode(file.code, isCodeEditorLocked);
            rememberPythonName(file.name);
        });
    }, [intl, isCodeEdited, isCodeEditorLocked, onLoadPythonCode]);
    // asks for the file's name, offering the last one used (see lib/makerblocks-python-file.js)
    const handleSavePython = useCallback(() => savePythonFile(codeEditorValue, projectTitle, {
        promptMessage: intl.formatMessage(pythonMessages.saveAs),
        description: intl.formatMessage(pythonMessages.fileType)
    }).catch(error => log.warn('saving the Python code failed', error)), [codeEditorValue, intl, projectTitle]);

    const {
        menuRef,
        isExpanded,
        handleKeyDown,
        handleKeyDownOpenMenu,
        handleOnOpen,
        handleOnClose
    } = useMenuNavigation({
        depth,
        isRtl
    });

    const saveNowMessage = (
        <FormattedMessage
            defaultMessage="Save now"
            description="Menu bar item for saving now"
            id="gui.menuBar.saveNow"
        />
    );
    const createCopyMessage = (
        <FormattedMessage
            defaultMessage="Save as a copy"
            description="Menu bar item for saving as a copy"
            id="gui.menuBar.saveAsCopy"
        />
    );
    const newProjectMessage = (
        <FormattedMessage
            defaultMessage="New"
            description="Menu bar item for creating a new project"
            id="gui.menuBar.new"
        />
    );

    return (
        <button
            className={classNames(styles.menuBarItem, styles.hoverable, {
                [styles.active]: isExpanded()
            })}
            onClick={handleOnOpen}
            aria-label={intl.formatMessage(fileMenu)}
            aria-expanded={isExpanded()}
            ref={menuRef}
            onKeyDown={handleKeyDown}
        >
            <img src={fileIcon} />
            <span className={styles.collapsibleLabel}>
                <FormattedMessage
                    defaultMessage="File"
                    description="Text for file dropdown menu"
                    id="gui.menuBar.file"
                />
            </span>
            <img src={dropdownCaret} />
            <MenuBarMenu
                className={classNames(styles.menuBarMenu)}
                open={isExpanded()}
                place={isRtl ? 'left' : 'right'}
                onRequestClose={handleOnClose}
            >
                <MenuSection>
                    <MenuItem
                        onClick={onClickNew}
                        isDataMenuItem
                        onParentKeyDown={handleKeyDownOpenMenu}
                    >
                        {newProjectMessage}
                    </MenuItem>
                </MenuSection>
                {(canSave || canCreateCopy || canRemix) && (
                    <MenuSection>
                        {canSave && (
                            <MenuItem
                                onClick={onClickSave}
                                isDataMenuItem
                                onParentKeyDown={handleKeyDownOpenMenu}
                            >
                                {saveNowMessage}
                            </MenuItem>
                        )}
                        {canCreateCopy && (
                            <MenuItem
                                onClick={onClickSaveAsCopy}
                                isDataMenuItem
                                onParentKeyDown={handleKeyDownOpenMenu}
                            >
                                {createCopyMessage}
                            </MenuItem>
                        )}
                        {canRemix && (
                            <MenuItem
                                onClick={onClickRemix}
                                isDataMenuItem
                                onParentKeyDown={handleKeyDownOpenMenu}
                            >
                                {remixMessage}
                            </MenuItem>
                        )}
                    </MenuSection>
                )}
                <MenuSection>
                    <MenuItem
                        onClick={onStartSelectingFileUpload}
                        isDataMenuItem
                        onParentKeyDown={handleKeyDownOpenMenu}
                    >
                        {intl.formatMessage(sharedMessages.loadFromComputerTitle)}
                    </MenuItem>
                    <SB3Downloader>{(className, downloadProjectCallback) => (
                        <MenuItem
                            className={className}
                            onClick={getSaveToComputerHandler(downloadProjectCallback)}
                            isDataMenuItem
                            onParentKeyDown={handleKeyDownOpenMenu}
                        >
                            <FormattedMessage
                                defaultMessage="Save to your computer"
                                description="Menu bar item for downloading a project to your computer" // eslint-disable-line @stylistic/max-len
                                id="gui.menuBar.downloadToComputer"
                            />
                        </MenuItem>
                    )}</SB3Downloader>
                </MenuSection>
                {showPythonItems && (
                    <MenuSection>
                        <MenuItem
                            onClick={handleLoadPython}
                            isDataMenuItem
                            onParentKeyDown={handleKeyDownOpenMenu}
                        >
                            {intl.formatMessage(pythonMessages.load)}
                        </MenuItem>
                        <MenuItem
                            onClick={handleSavePython}
                            isDataMenuItem
                            onParentKeyDown={handleKeyDownOpenMenu}
                        >
                            {intl.formatMessage(pythonMessages.save)}
                        </MenuItem>
                    </MenuSection>
                )}
            </MenuBarMenu>
        </button>
    );
};

FileMenu.propTypes = {
    isRtl: PropTypes.bool,
    canSave: PropTypes.bool.isRequired,
    canCreateCopy: PropTypes.bool.isRequired,
    canRemix: PropTypes.bool.isRequired,
    onStartSelectingFileUpload: PropTypes.func.isRequired,
    onClickSave: PropTypes.func,
    onClickSaveAsCopy: PropTypes.func,
    onClickRemix: PropTypes.func,
    onClickNew: PropTypes.func.isRequired,
    getSaveToComputerHandler: PropTypes.func.isRequired,
    remixMessage: PropTypes.node,
    depth: PropTypes.number,
    codeEditorValue: PropTypes.string,
    isCodeEdited: PropTypes.bool,
    isCodeEditorLocked: PropTypes.bool,
    onLoadPythonCode: PropTypes.func,
    projectTitle: PropTypes.string,
    showPythonItems: PropTypes.bool
};

const mapStateToProps = state => ({
    isRtl: state.locales.isRtl,
    // MakerBlocks: the Python items while the code panel shows in upload mode
    showPythonItems: state.scratchGui.programMode?.isRealtimeMode === false &&
        Boolean(state.scratchGui.code?.isCodePanelVisible),
    codeEditorValue: state.scratchGui.code?.codeEditorValue ?? '',
    isCodeEdited: state.scratchGui.code?.isCodeEdited ?? false,
    isCodeEditorLocked: state.scratchGui.code?.isCodeEditorLocked ?? true,
    projectTitle: state.scratchGui.projectTitle
});

const mapDispatchToProps = dispatch => ({
    onClickSaveAsCopy: () => dispatch(saveProjectAsCopy()),
    onLoadPythonCode: (code, locked) => {
        if (locked) dispatch(toggleLock());
        dispatch(editCode(code));
    }
});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(FileMenu);
