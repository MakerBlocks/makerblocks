/**
 * OpenBlock / MakerBlocks: the warning about a board that nobody has tried yet (manifest status "wip"), shown when the
 * board is loaded, however that happens: chosen in the device library, detected on the cable, or named by a project.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useState} from 'react';
import {FormattedMessage, useIntl} from 'react-intl';

import Modal from './modal.jsx';
import {isWarned, rememberWarned, untestedMessages} from '../lib/boards/untested-board';

import styles from '../components/makerblocks-board-switch/board-switch-summary.css';

const UntestedBoardWarning = ({vm}) => {
    const intl = useIntl();
    const [board, setBoard] = useState(null);
    useEffect(() => {
        const look = ({deviceId}) => {
            const entry = vm.runtime.boards && vm.runtime.boards.get(deviceId);
            const isUntested = Boolean(entry && entry.manifest.status === 'wip');
            setBoard(isUntested && !isWarned(deviceId) ? {deviceId, name: entry.manifest.name} : null);
        };
        vm.on('DEVICE_EXTENSION_ADDED', look);
        return () => vm.removeListener('DEVICE_EXTENSION_ADDED', look);
    }, [vm]);
    const handleClose = useCallback(() => {
        rememberWarned(board.deviceId);
        setBoard(null);
    }, [board]);
    if (!board) return null;
    return (
        <Modal
            className={styles.modalContent}
            contentLabel={intl.formatMessage(untestedMessages.title, {board: board.name})}
            id="makerblocksUntestedBoard"
            onRequestClose={handleClose}
        >
            <div
                className={styles.body}
                data-testid="untested-board"
            >
                <div className={styles.problem}>
                    <FormattedMessage {...untestedMessages.warning} />
                </div>
                <div className={styles.buttons}>
                    <button
                        className={styles.primary}
                        data-testid="untested-board-understood"
                        onClick={handleClose}
                    >
                        <FormattedMessage {...untestedMessages.understood} />
                    </button>
                </div>
            </div>
        </Modal>
    );
};

UntestedBoardWarning.propTypes = {
    vm: PropTypes.shape({
        on: PropTypes.func.isRequired,
        removeListener: PropTypes.func.isRequired,
        runtime: PropTypes.object.isRequired
    }).isRequired
};

export default UntestedBoardWarning;
