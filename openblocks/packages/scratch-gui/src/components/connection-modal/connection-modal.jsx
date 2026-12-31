import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useEffect, useState} from 'react';
import keyMirror from 'keymirror';
import {useIntl} from 'react-intl';

import Box from '../box/box.jsx';
import Modal from '../../containers/modal.jsx';

import ScanningStep from '../../containers/scanning-step.jsx';
import AutoScanningStep from '../../containers/auto-scanning-step.jsx';
import ConnectingStep from './connecting-step.jsx';
import ConnectedStep from './connected-step.jsx';
import ErrorStep from './error-step.jsx';
import UnavailableStep from './unavailable-step.jsx';
import UpdatePeripheralStep from './update-peripheral-step.jsx';
import {
    FilesReadyStep, FlashFailedStep, FlashingStep, FlashRefusedStep, HexInstallFailedStep, IdentifyStep,
    InBootloaderStep, NotBackStep, ReconnectingStep, SwitchBoardStep, UnknownBoardStep, UnknownSoftwareStep, VersionStep
} from './board-steps.jsx';
import ConnectPanel from './connect-panel.jsx';
import {ChooseHardwareStep, ConfirmHardwareStep} from './reflash-steps.jsx';
import connectionTitle from '../../lib/connection-title';
import InstalledStep from '../connection-test/installed-step.jsx';

import styles from './connection-modal.css';

const PHASES = keyMirror({
    scanning: null,
    connecting: null,
    connected: null,
    error: null,
    unavailable: null,
    updatePeripheral: null,
    // OpenBlock / MakerBlocks: the board flow (docs/design-connect-flow.md, board-steps.jsx)
    panel: null, // a card for each way to a board, and one to choose it without connecting (decisions 40-46)
    chooseHardware: null, // Reflash board: which board is it (decision 44)
    confirmHardware: null, //  ... is it exactly that one
    identifying: null,
    unknownSoftware: null,
    inBootloader: null,
    unknownBoard: null,
    switchBoard: null,
    version: null,
    flashing: null,
    reconnecting: null, // installed; the board restarts and the editor reconnects (decision 20)
    installed: null, //  ... it is back and connected: how it is found without the cable, and the Wi-Fi test
    notBack: null, //  ... it did not come back in time (decision 21)
    flashFailed: null, // the flash fallback: an image could not be downloaded or did not match
    flashRefused: null, // the flasher refused the board: another chip, or too little flash memory
    filesReady: null //  ... the files the user chose, checked
});

/** What the title says of each step of an attempt; any other step is about a board that is not connected. */
const TITLE_STATE = {
    identifying: 'connecting',
    connecting: 'connecting',
    reconnecting: 'connecting',
    flashing: 'installing'
};

/**
 * @param {object} intl - react-intl's
 * @param {object} props - the dialog's
 * @returns {string} which board, and how it stands
 */
const boardTitle = (intl, props) => {
    const {connectedBy, failure, wifiProblem} = props;
    if (connectedBy) return connectionTitle(intl, props.name, 'connected', connectedBy);
    const state = TITLE_STATE[props.phase];
    if (state) return connectionTitle(intl, props.name, state, props.connectBy);
    // a board that asks for its access code has not failed
    const failed = props.phase === PHASES.panel &&
        (failure ? failure.kind : (wifiProblem && wifiProblem !== 'code' && 'wifi'));
    return failed ? connectionTitle(intl, props.name, 'failed', failed) : connectionTitle(intl, props.name);
};

const ConnectionModalComponent = props => {
    const intl = useIntl();
    const [body, setBody] = useState(null);
    // A step's button goes away with its step and takes the keyboard focus along: keep it in the dialog, for Escape.
    useEffect(() => {
        const dialog = body && body.closest('.ReactModal__Content');
        if (dialog && !dialog.contains(document.activeElement)) dialog.focus();
    }, [props.phase]);
    // ScanningStep allows the user to choose a peripheral from a list.
    // AutoScanningStep connects to the first peripheral found.
    // Also, AutoScanningStep adds "prescan" and "pressbutton" phases before the actual scan.
    // When useExternalPeripheralList is true, force the use of AutoScanningStep:
    // - We want to automatically connect to the first peripheral "found" since it's actually the one selected by the
    //   user from the external list.
    // - We want to show the "prescan" phase to inform the user before the external list appears.
    // - The "pressbutton" phase doesn't hurt: it might be hidden behind the external list (especially with Android
    //   CDM) or it might help the user to keep the peripheral device awake.
    // TODO: does forcing AutoScanningStep mean we can eliminate the `USER_PICKED_PERIPHERAL` message?
    const ScanningStepContainer = (
        (props.useAutoScan || props.useExternalPeripheralList) ?
            AutoScanningStep :
            ScanningStep
    );
    return (<Modal
        className={classNames(styles.modalContent, {
            [styles.modalContentBoard]: props.boardFlow,
            [styles.modalContentPanel]: props.phase === PHASES.panel
        })}
        contentLabel={props.boardFlow ? boardTitle(intl, props) : props.name}
        headerClassName={styles.header}
        headerImage={props.connectionSmallIconURL}
        id="connectionModal"
        onHelp={props.onHelp}
        onRequestClose={props.onCancel}
    >
        <Box
            className={styles.body}
            componentRef={setBody}
        >
            {props.phase === PHASES.scanning && <ScanningStepContainer {...props} />}
            {props.phase === PHASES.connecting && <ConnectingStep {...props} />}
            {props.phase === PHASES.connected && <ConnectedStep {...props} />}
            {props.phase === PHASES.error && <ErrorStep {...props} />}
            {props.phase === PHASES.unavailable && <UnavailableStep {...props} />}
            {props.phase === PHASES.updatePeripheral && <UpdatePeripheralStep {...props} />}
            {props.phase === PHASES.panel && (
                <ConnectPanel
                    bluetoothProblem={props.bluetoothProblem}
                    boardId={props.boardId}
                    connectedBy={props.connectedBy}
                    failure={props.failure}
                    last={props.lastWay}
                    noBrowser={props.noBrowser}
                    reach={props.reach}
                    updateButton={props.updateButton}
                    ways={props.ways}
                    wifiLast={props.wifiLast}
                    wifiProblem={props.wifiProblem}
                    onCancel={props.onCancel}
                    onChooseOffline={props.onChooseOffline}
                    onConnect={props.onConnectBy}
                    onDisconnect={props.onDisconnect}
                    onReflash={props.onReflash}
                />
            )}
            {props.phase === PHASES.chooseHardware && (
                <ChooseHardwareStep
                    boards={props.hardwareChoices}
                    onBack={props.onHardwareBack}
                    onChoose={props.onChooseHardware}
                />
            )}
            {props.phase === PHASES.confirmHardware && (
                <ConfirmHardwareStep
                    board={props.hardware}
                    onBack={props.onHardwareBack}
                    onConfirm={props.onConfirmHardware}
                />
            )}
            {props.phase === PHASES.identifying && (
                <IdentifyStep
                    connectBy={props.connectBy}
                    switchingTo={props.switchingTo}
                    onBack={props.onBackToPanel}
                    onRetry={props.onScanning}
                />
            )}
            {props.phase === PHASES.unknownSoftware && (
                <UnknownSoftwareStep
                    adapterUpdate={props.adapterUpdate}
                    canFlash={props.canFlash}
                    stock={props.stock}
                    compatibility={props.compatibility}
                    detail={props.compatibility ? props.compatibility.reason : null}
                    editor={props.columns.editor}
                    makerblocksFirmware={props.makerblocksFirmware}
                    onCancel={props.onCancel}
                    onFlash={props.onFlash}
                    onFlashMakerBlocks={props.onFlashMakerBlocks}
                    onUpdateAdapter={props.onUpdateAdapter}
                />
            )}
            {props.phase === PHASES.inBootloader && (
                <InBootloaderStep
                    boardName={props.name}
                    canFlash={props.canFlash}
                    onCancel={props.onCancel}
                    onFlash={props.onFlash}
                    onRetry={props.onScanning}
                />
            )}
            {props.phase === PHASES.unknownBoard && (
                <UnknownBoardStep
                    compatibility={props.compatibility}
                    onCancel={props.onCancel}
                />
            )}
            {props.phase === PHASES.switchBoard && (
                <SwitchBoardStep
                    // a board with our firmware is not reflashed with another maker's MicroPython
                    canFlash={props.canFlash && !props.stock}
                    compatibility={props.compatibility}
                    editor={props.columns.editor}
                    needsCable={props.needsCable}
                    projectChanged={props.projectChanged}
                    projectHasBlocks={props.projectHasBlocks}
                    selectedName={props.name}
                    target={props.switchTarget}
                    onCancel={props.onCancel}
                    onFlash={props.onFlash}
                    onSaveProject={props.onSaveProject}
                    onSwitchBoard={props.onSwitchBoard}
                />
            )}
            {props.phase === PHASES.version && (
                <VersionStep
                    canFlash={props.canFlash}
                    columns={props.columns}
                    compatibility={props.compatibility}
                    needsCable={props.needsCable}
                    verdict={props.versionVerdict}
                    onCancel={props.onCancel}
                    onFlash={props.onFlash}
                    onOk={props.onOk}
                />
            )}
            {props.phase === PHASES.flashing && (
                <FlashingStep
                    stock={props.stock}
                    lines={props.flashLines}
                    percent={props.flashPercent}
                    stage={props.flashStage}
                    version={props.columns.editor.api}
                    wireless={props.connectBy === 'wifi' || props.connectBy === 'bluetooth'}
                />
            )}
            {props.phase === PHASES.reconnecting && (
                <ReconnectingStep
                    stock={props.stock}
                    version={props.columns.editor.api}
                    onCancel={props.onCancel}
                />
            )}
            {props.phase === PHASES.installed && (
                <InstalledStep
                    boardName={props.name}
                    deviceId={props.extensionId}
                    vm={props.vm}
                    onFinish={props.onCancel}
                />
            )}
            {props.phase === PHASES.notBack && (
                <NotBackStep
                    seconds={props.notBackSeconds}
                    onCancel={props.onCancel}
                    onRetry={props.onRetryAfterFlash}
                />
            )}
            {props.phase === PHASES.flashFailed && props.flashFailure.universal && (
                <HexInstallFailedStep
                    file={props.flashFailure.universal}
                    imageName={props.flashFailure.imageName}
                    kind={props.flashFailure.kind}
                    message={props.flashFailure.message}
                    releaseHref={props.flashFailure.releaseHref}
                    releaseTag={props.flashFailure.releaseTag}
                    touched={props.flashFailure.touched}
                    onCancel={props.onCancel}
                    onRetry={props.onFlash}
                />
            )}
            {props.phase === PHASES.flashFailed && !props.flashFailure.universal && (
                <FlashFailedStep
                    imageName={props.flashFailure.imageName}
                    imageNames={props.flashFailure.imageNames}
                    kind={props.flashFailure.kind}
                    message={props.flashFailure.message}
                    releaseHref={props.flashFailure.releaseHref}
                    releaseTag={props.flashFailure.releaseTag}
                    onCancel={props.onCancel}
                    onChooseFiles={props.onChooseFirmwareFiles}
                    onRetry={props.onFlash}
                />
            )}
            {props.phase === PHASES.flashRefused && (
                <FlashRefusedStep
                    board={props.flashFailure.board}
                    boardName={props.name}
                    firmware={props.flashFailure.firmware}
                    kind={props.flashFailure.kind}
                    onCancel={props.onCancel}
                    onChooseHardware={props.connectBy === 'cable' ? props.onReflash : null}
                />
            )}
            {props.phase === PHASES.filesReady && (
                <FilesReadyStep
                    boardName={props.name}
                    ready={props.fileCheck.ready}
                    rows={props.fileCheck.rows}
                    version={props.columns.editor.image}
                    onBack={props.onFirmwareFilesBack}
                    onFlash={props.onFlashFiles}
                />
            )}
        </Box>
    </Modal>);
};

ConnectionModalComponent.propTypes = {
    // OpenBlock / MakerBlocks: the board flow
    canFlash: PropTypes.bool,
    connectBy: PropTypes.oneOf(['cable', 'bluetooth', 'wifi']),
    needsCable: PropTypes.bool,
    updateButton: PropTypes.string,
    ways: PropTypes.arrayOf(PropTypes.shape({kind: PropTypes.string, missing: PropTypes.string})),
    reach: PropTypes.oneOf(['direct', 'bridge', 'both']),
    boardId: PropTypes.string,
    connectedBy: PropTypes.oneOf(['cable', 'bluetooth', 'wifi']),
    failure: PropTypes.object,
    lastWay: PropTypes.oneOf(['cable', 'bluetooth', 'wifi']),
    noBrowser: PropTypes.bool,
    hardware: PropTypes.object,
    hardwareChoices: PropTypes.arrayOf(PropTypes.object),
    onBackToPanel: PropTypes.func,
    onChooseHardware: PropTypes.func,
    onChooseOffline: PropTypes.func,
    onConfirmHardware: PropTypes.func,
    onConnectBy: PropTypes.func,
    onDisconnect: PropTypes.func,
    onHardwareBack: PropTypes.func,
    onReflash: PropTypes.func,
    /** The dialog is about a board, or about none: the panel and the steps that follow it. */
    boardFlow: PropTypes.bool,
    wifiLast: PropTypes.object,
    wifiProblem: PropTypes.string,
    bluetoothProblem: PropTypes.object,
    stock: PropTypes.bool,
    columns: PropTypes.object,
    compatibility: PropTypes.object,
    flashLines: PropTypes.arrayOf(PropTypes.string),
    flashPercent: PropTypes.number,
    flashStage: PropTypes.number,
    notBackSeconds: PropTypes.number,
    onRetryAfterFlash: PropTypes.func,
    fileCheck: PropTypes.object,
    flashFailure: PropTypes.object,
    onChooseFirmwareFiles: PropTypes.func,
    onFirmwareFilesBack: PropTypes.func,
    onFlash: PropTypes.func,
    onFlashFiles: PropTypes.func,
    /** The MakerBlocks micro:bit firmware the manifest offers next to its own (`firmware.alternatives`), if any. */
    makerblocksFirmware: PropTypes.shape({name: PropTypes.string, version: PropTypes.string}),
    onFlashMakerBlocks: PropTypes.func,
    adapterUpdate: PropTypes.bool,
    onUpdateAdapter: PropTypes.func,
    onScanning: PropTypes.func,
    onOk: PropTypes.func,
    onSaveProject: PropTypes.func,
    onSwitchBoard: PropTypes.func,
    projectChanged: PropTypes.bool,
    projectHasBlocks: PropTypes.bool,
    switchTarget: PropTypes.object,
    switchingTo: PropTypes.string,
    versionVerdict: PropTypes.object,
    connectingMessage: PropTypes.node,
    connectionIconURL: PropTypes.string,
    connectionSmallIconURL: PropTypes.string,
    connectionTipIconURL: PropTypes.string,
    extensionId: PropTypes.string,
    isListAll: PropTypes.bool,
    isSerialport: PropTypes.bool,
    name: PropTypes.node,
    onClickListAll: PropTypes.func,
    onCancel: PropTypes.func.isRequired,
    onHelp: PropTypes.func,
    phase: PropTypes.oneOf(Object.keys(PHASES)).isRequired,
    prescanMessage: PropTypes.node,
    scanBeginMessage: PropTypes.node,
    useAutoScan: PropTypes.bool,
    useExternalPeripheralList: PropTypes.bool,
    vm: PropTypes.object
};

ConnectionModalComponent.defaultProps = {
    connectingMessage: 'Connecting'
};

export {
    ConnectionModalComponent as default,
    PHASES
};
