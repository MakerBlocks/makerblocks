/**
 * OpenBlock / MakerBlocks: the Board information window, opened from Settings > Board settings: what the connected
 * board said (docs/design-connect-flow.md decision 6): where it is found without its cable, the board / editor version
 * table of the connect dialog and the board's features.
 */
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useState} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';
import {connect} from 'react-redux';

import Modal from '../../containers/modal.jsx';
import {onOpenBoardInfo} from '../../lib/board-info';
import {reachNow, useBoardLink} from '../../lib/board-link';
import {openChangeFirmware} from '../../lib/boards/firmware-types';
import {versionColumns} from '../../lib/connect-flow';
import {useCapabilities} from '../../lib/makerblocks-capabilities';
import BoardLink from '../board-link/board-link.jsx';
import {VersionTable} from '../connection-modal/board-steps.jsx';
import styles from './board-info.css';

const messages = defineMessages({
    boardInfo: {
        defaultMessage: 'Board information',
        description: 'Title of the window that shows what the connected board said: its versions and features',
        id: 'gui.hardwareHeader.boardInfo'
    }
});

/**
 * The selected board's profile in the VM registry.
 * @param {object} vm - the VM
 * @param {string} deviceId - the device id
 * @returns {?object} the registry entry
 */
const boardOf = (vm, deviceId) => {
    const boards = vm && vm.runtime && vm.runtime.boards;
    return boards && boards.get && deviceId ? boards.get(deviceId) : null;
};

/**
 * The window, mounted once in the menu bar.
 * @param {object} props - `deviceId`, `peripheralName` (the connected board, null while offline), `vm`
 * @returns {?React.ReactElement} the window while open and a board is connected
 */
const BoardInfoBase = ({deviceId, peripheralName, vm}) => {
    const intl = useIntl();
    const {compatibility} = useCapabilities(vm);
    const reach = reachNow(useBoardLink(vm));
    const [open, setOpen] = useState(false);
    const connected = Boolean(peripheralName && compatibility);
    useEffect(() => onOpenBoardInfo(() => setOpen(true)), []);
    // a board that goes away takes the window with it: it does not come back by itself with the next one
    useEffect(() => {
        if (!connected) setOpen(false);
    }, [connected]);
    const handleClose = useCallback(() => setOpen(false), []);
    const handleFirmware = useCallback(() => {
        setOpen(false);
        openChangeFirmware();
    }, []);
    if (!open || !connected) return null;
    const board = boardOf(vm, deviceId);
    const columns = versionColumns(compatibility, board ? board.manifest.firmware || null : null,
        board ? board.manifest.name : null);
    const features = compatibility.features || [];
    return (
        <Modal
            className={styles.modalContent}
            contentLabel={intl.formatMessage(messages.boardInfo)}
            id="makerblocksBoardInfo"
            onRequestClose={handleClose}
        >
            <div
                className={styles.body}
                data-testid="board-info"
            >
                <div className={styles.title}>{compatibility.boardName || compatibility.machine}</div>
                {reach ? <BoardLink reach={reach} /> : null}
                <VersionTable columns={columns} />
                <div className={styles.line}>{compatibility.reason}</div>
                {features.length ? (
                    <div
                        className={styles.line}
                        data-testid="board-info-features"
                    >
                        <FormattedMessage
                            defaultMessage="Features: {features}"
                            description="The connected board's feature list in the board information window"
                            id="gui.hardwareHeader.boardFeatures"
                            values={{features: features.join(', ')}}
                        />
                    </div>
                ) : null}
                <div className={styles.buttons}>
                    <button
                        className={styles.action}
                        data-testid="board-info-firmware"
                        type="button"
                        onClick={handleFirmware}
                    >
                        <FormattedMessage
                            defaultMessage="Firmware…"
                            description="Opens the window with the board's firmware: its version, updating and reflashing" // eslint-disable-line @stylistic/max-len
                            id="gui.boardMenu.firmware"
                        />
                    </button>
                </div>
            </div>
        </Modal>
    );
};
BoardInfoBase.propTypes = {
    deviceId: PropTypes.string,
    peripheralName: PropTypes.string,
    vm: PropTypes.shape({
        on: PropTypes.func,
        removeListener: PropTypes.func,
        runtime: PropTypes.object
    })
};

const mapStateToProps = state => ({
    deviceId: state.scratchGui.device ? state.scratchGui.device.deviceId : null,
    peripheralName: state.scratchGui.connectionModal ? state.scratchGui.connectionModal.peripheralName : null,
    vm: state.scratchGui.vm
});
const BoardInfo = connect(mapStateToProps, () => ({}))(BoardInfoBase);

export {BoardInfo as default, BoardInfoBase};
