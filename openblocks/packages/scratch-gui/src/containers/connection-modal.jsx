import PropTypes from 'prop-types';
import React from 'react';
import bindAll from 'lodash.bindall';
import ConnectionModalComponent, {PHASES} from '../components/connection-modal/connection-modal.jsx';
import VM from '@scratch/scratch-vm';
import analytics from '../lib/analytics';
import extensionData from '../lib/libraries/extensions/index.jsx';
import {connect} from 'react-redux';

import {closeConnectionModal, openDeviceLibrary} from '../reducers/modals';
// OpenBlock / MakerBlocks hardware devices share this modal with Scratch extensions
import {setConnecting, setConnectionModalPeripheralName, setListAll} from '../reducers/connection-modal';
import {isMicroBitUpdateSupported, selectAndUpdateMicroBit} from '../lib/microbit-update';
// OpenBlock / MakerBlocks: the board flow (docs/design-connect-flow.md)
import {
    CAUSES, OUTCOMES, causeOfError, causeOfVerdict, detectedBoard, flashPercentOf, flashStageOf, outcomeFor,
    versionColumns, versionVerdict
} from '../lib/connect-flow';
import {announceConnected, connectedToastDetail} from '../lib/makerblocks-toast';
import {buildDeviceCatalogue} from '../lib/boards/catalogue';
import {checkChosenFiles, imageName, releaseUrl, universalFile} from '../lib/firmware-fallback';
import {
    adapterDiffers, alternativeDescriptor, bluetoothAdapterOf, makerblocksFirmwareOf
} from '../lib/boards/alternative-firmware';
import {canReachBoards} from '../lib/makerblocks-browser';
import {
    CONNECT_BY, bluetoothReach, lastWay, needsCable, rememberWay, transportFor, wayOf, waysToConnect
} from '../lib/connect-transport';
import {savedBluetoothCodes} from '../lib/wifi-boards';
import {layoutChanges} from '../lib/boards/firmware-install';
import {selectDevice} from '../lib/boards/select-device';
import {rememberWarned} from '../lib/boards/untested-board';
import {getIsShowingProject, requestNewProject} from '../reducers/project-state';
import SB3Downloader from './sb3-downloader.jsx';

/** How long the dialog waits for the board to answer again after a flash (decision 21). */
const REIDENTIFY_TIMEOUT_MS = 20000;
/** How many flasher log lines the flashing step keeps on screen. */
const FLASH_LOG_LINES = 12;
/** The steps during which an error means that the attempt in progress failed. */
const ATTEMPTS = [PHASES.identifying, PHASES.connecting, PHASES.flashing, PHASES.reconnecting, PHASES.notBack];
/** The steps during which the menu bar says that the board is being connected. */
const CONNECTING = [PHASES.identifying, PHASES.connecting, PHASES.reconnecting];

class ConnectionModal extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleScanning',
            'handleCancel',
            'handleConnected',
            'handleConnecting',
            'handleDisconnect',
            'handleError',
            'handleHelp',
            'handleSendUpdate',
            'handleUpdatePeripheral',
            // OpenBlock / MakerBlocks: the board flow
            'handleBoardCompatibility',
            'handleChooseFirmwareFiles',
            'handleConnectBy',
            'handleBackToPanel',
            'handleChooseHardware',
            'handleConfirmHardware',
            'handleReflash',
            'handleHardwareBack',
            'handleBluetoothCode',
            'handleWifiFailed',
            'handleFirmwareFilesBack',
            'handleFlash',
            'handleFlashMakerBlocks',
            'handleFlashFiles',
            'handleFlashError',
            'handleFlashStdout',
            'handleFlashSuccess',
            'handleOk',
            'handleUpdateAdapter',
            'handleRetryAfterFlash',
            'handlePeripheralListUpdate',
            'handleScanTimeout',
            'handleSwitchBoard',
            'startIdentify'
        ]);
        // A hardware device (from the device library) takes precedence over a Scratch extension
        const device = props.deviceId ? props.deviceData.find(dev => dev.deviceId === props.deviceId) : null;
        // OpenBlock / MakerBlocks: a serial board goes through the panel, identification and the version dialog; so
        // does no board at all: the one that answers is then selected (decision 42)
        const detecting = !device && !props.extensionId;
        const boardFlow = detecting || !!(device && device.serialportRequired);
        let peripheralExtensionId = device ? device.deviceId : props.extensionId;
        if (detecting) peripheralExtensionId = props.vm.boardDetector();
        const connected = props.vm.getPeripheralIsConnected(peripheralExtensionId);
        let phase = connected ? PHASES.connected : PHASES.scanning;
        if (boardFlow) phase = PHASES.panel;
        this.state = {
            extension: device || extensionData.find(ext => ext.extensionId === props.extensionId) || null,
            isDevice: detecting || !!device,
            boardFlow,
            // no board is selected: what answers says which one it is
            detecting,
            peripheralExtensionId,
            phase,
            // the way the attempt in progress, or the last one, goes (lib/connect-transport.js CONNECT_BY)
            connectBy: null,
            // why the last attempt failed: `{kind, cause, message, canReflash}` (decision 43)
            failure: null,
            // the board type the person chose to install firmware for (decision 44)
            hardware: null,
            peripheralId: null,
            peripheralName: null,
            compatibility: null,
            flashLines: [],
            flashPercent: 0,
            flashStage: 0,
            // a board being selected: `{target, stage: 'project' | 'device', armed, install}` (see componentDidUpdate)
            switching: null
        };
        this.reidentifyTimer = null;
        // a connect the dialog made: on PERIPHERAL_CONNECTED it closes and the toast says so (decisions 14, 20)
        this.toastPending = false;
        // what the connect in flight is about: the verdict that led to it (the toast and the status name use it; a
        // list update or a later verdict may not have reached the state yet)
        this.connecting = null;
        this.pendingCompatibility = null;
        // the board's verdict arrived during this flash (the link sends it with, or before, the success)
        this.verdictSeen = false;
        // a firmware was installed in this dialog: once connected it shows how the board is found (InstalledStep)
        this.justFlashed = false;
    }
    componentDidMount () {
        this.props.vm.on('PERIPHERAL_CONNECTED', this.handleConnected);
        this.props.vm.on('PERIPHERAL_REQUEST_ERROR', this.handleError);
        if (this.state.boardFlow) {
            this.props.vm.on('BOARD_COMPATIBILITY', this.handleBoardCompatibility);
            if (this.props.vm.runtime && this.props.vm.runtime.on) {
                this.props.vm.runtime.on('WIFI_CONNECT_FAILED', this.handleWifiFailed);
                this.props.vm.runtime.on('BLUETOOTH_CODE_NEEDED', this.handleBluetoothCode);
            }
            this.props.vm.on('PERIPHERAL_LIST_UPDATE', this.handlePeripheralListUpdate);
            this.props.vm.on('PERIPHERAL_SCAN_TIMEOUT', this.handleScanTimeout);
            this.props.vm.on('PERIPHERAL_UPLOAD_STDOUT', this.handleFlashStdout);
            this.props.vm.on('PERIPHERAL_UPLOAD_ERROR', this.handleFlashError);
            this.props.vm.on('PERIPHERAL_UPLOAD_SUCCESS', this.handleFlashSuccess);
        }
    }
    componentDidUpdate (prevProps, prevState) {
        const connecting = CONNECTING.includes(this.state.phase);
        if (connecting !== CONNECTING.includes(prevState.phase)) this.props.onSetConnecting(connecting);
        const {switching} = this.state;
        if (!switching) return;
        if (switching.stage === 'project') {
            // The blank project replaces the current one asynchronously and clears the device on the way; the
            // request first leaves the "showing" state, and once the editor shows a project again it is the new one.
            if (!getIsShowingProject(this.props.loadingState)) {
                if (!switching.armed) this.setState({switching: Object.assign({}, switching, {armed: true})});
                return;
            }
            if (!switching.armed) return;
            this.setState({switching: Object.assign({}, switching, {stage: 'device'})});
            selectDevice(this.props.vm, switching.target).then(loaded => {
                if (!loaded) this.failedToSelect();
            });
            return;
        }
        if (switching.stage === 'device' && this.props.deviceId === switching.target.deviceId) {
            // The profile is selected: the dialog goes on with it, on the port it already holds.
            this.setState({
                extension: switching.target,
                detecting: false,
                peripheralExtensionId: switching.target.deviceId,
                peripheralId: null,
                peripheralName: null,
                compatibility: null,
                switching: null
            }, () => {
                if (switching.install) this.installOnPort();
                else this.startIdentify({reusePort: true}, this.state.connectBy, this.state.wifiLast, this.typedCode);
            });
        }
    }
    componentWillUnmount () {
        this.props.vm.removeListener('PERIPHERAL_CONNECTED', this.handleConnected);
        this.props.vm.removeListener('PERIPHERAL_REQUEST_ERROR', this.handleError);
        if (this.state.boardFlow) {
            this.props.vm.removeListener('BOARD_COMPATIBILITY', this.handleBoardCompatibility);
            if (this.props.vm.runtime && this.props.vm.runtime.removeListener) {
                this.props.vm.runtime.removeListener('WIFI_CONNECT_FAILED', this.handleWifiFailed);
                this.props.vm.runtime.removeListener('BLUETOOTH_CODE_NEEDED', this.handleBluetoothCode);
            }
            this.props.vm.removeListener('PERIPHERAL_LIST_UPDATE', this.handlePeripheralListUpdate);
            this.props.vm.removeListener('PERIPHERAL_SCAN_TIMEOUT', this.handleScanTimeout);
            this.props.vm.removeListener('PERIPHERAL_UPLOAD_STDOUT', this.handleFlashStdout);
            this.props.vm.removeListener('PERIPHERAL_UPLOAD_ERROR', this.handleFlashError);
            this.props.vm.removeListener('PERIPHERAL_UPLOAD_SUCCESS', this.handleFlashSuccess);
        }
        this.clearReidentifyTimer();
        this.props.onSetConnecting(false);
    }
    // ---- OpenBlock / MakerBlocks: the board flow -------------------------------------------------------------
    clearReidentifyTimer () {
        if (this.reidentifyTimer) {
            clearTimeout(this.reidentifyTimer);
            this.reidentifyTimer = null;
        }
    }
    /** The selected board's profile (the registry entry behind the device). */
    selectedBoard () {
        const boards = this.props.vm.runtime && this.props.vm.runtime.boards;
        return boards && boards.get ? boards.get(this.state.peripheralExtensionId) : null;
    }
    /** The device catalogue (the library's list, or a fresh one when the library was never opened). */
    catalogue () {
        return this.props.deviceData && this.props.deviceData.length ?
            this.props.deviceData : buildDeviceCatalogue(this.props.vm);
    }
    /**
     * The catalogue entry of a board id, when this editor has a profile for it.
     * @param {string} boardId - a manifest id
     * @returns {?object} the entry
     */
    findBoard (boardId) {
        return this.catalogue().find(entry => entry.boardId === boardId) || null;
    }
    /**
     * Scan the port and identify what answers; the verdict picks the next step.
     * @param {object} [options] - `{reusePort}`: the port the last session used, no chooser (decision 21)
     * @param {?string} [connectBy] - CONNECT_BY; the last attempt's when not given
     * @param {?object} [wifi] - the board on the network: `{name, address, code}`
     * @param {?string} [code] - the code typed for the Bluetooth board that asked for it
     */
    startIdentify (options, connectBy = this.state.connectBy, wifi = null, code = null) {
        this.askedAgain = false;
        this.typedCode = code;
        this.toastPending = false; // an attempt before this one is over, however it went
        this.connecting = null;
        if (!(options && options.reusePort)) this.justFlashed = false;
        this.setState({
            phase: PHASES.identifying,
            compatibility: null,
            failure: null,
            connectBy,
            wifiLast: wifi,
            wifiProblem: null,
            bluetoothProblem: null
        });
        const bluetooth = {codes: savedBluetoothCodes(), code};
        this.props.vm.scanForPeripheral(this.state.peripheralExtensionId, this.props.isListAll,
            Object.assign({}, options, {transport: transportFor(connectBy), wifi, bluetooth}));
    }
    /**
     * A card of the panel: look for the board that way. The click is the user gesture the browser's port list needs.
     * @param {string} connectBy - CONNECT_BY
     * @param {?object} [wifi] - by Wi-Fi: the board on the network
     * @param {?string} [code] - by Bluetooth: the code of the board that asked for it
     */
    handleConnectBy (connectBy, wifi = null, code = null) {
        const board = this.selectedBoard();
        if (board) rememberWay(board.manifest.id, connectBy);
        this.startIdentify(null, connectBy, wifi, code);
    }
    /**
     * Back to the panel, saying why no board was connected (decision 43).
     * @param {?string} cause - one of CAUSES; null: nothing failed
     * @param {?string} [message] - the browser's, the flasher's or the VM's words
     */
    fail (cause, message = null) {
        const kind = this.state.connectBy || CONNECT_BY.cable;
        // only a board on the cable can be given firmware it does not have
        const canReflash = kind === CONNECT_BY.cable &&
            [CAUSES.silent, CAUSES.noFirmware, CAUSES.adapter, CAUSES.bootloader].includes(cause);
        this.toastPending = false;
        this.connecting = null;
        this.clearReidentifyTimer();
        this.setState({
            phase: PHASES.panel,
            compatibility: null,
            failure: cause ? {kind, cause, message, canReflash} : null
        });
    }
    failedToSelect () {
        this.setState({switching: null});
        this.fail(CAUSES.other, 'Could not load the board profile');
    }
    /** Close the port of the attempt in progress, if any. */
    stopAttempt () {
        try {
            this.props.vm.disconnectPeripheral(this.state.peripheralExtensionId);
        } catch (e) {
            // the port may already be closed
        }
    }
    /** Cancel while a board is looked for: stop that and show the panel again (decision 45). */
    handleBackToPanel () {
        this.stopAttempt();
        this.setState({switching: null});
        this.fail(null);
    }
    /**
     * Select a board and go on with the one on the port.
     * @param {object} target - its catalogue entry
     * @param {boolean} [install] - install its firmware instead of identifying it
     */
    selectBoard (target, install = false) {
        this.stopAttempt();
        this.setState({
            phase: PHASES.identifying,
            compatibility: null,
            failure: null,
            switching: {target, stage: 'device', install}
        });
        selectDevice(this.props.vm, target).then(loaded => {
            if (!loaded) this.failedToSelect();
        });
    }
    /**
     * What answered while no board was selected (decision 42): select that board, or say why it is not known.
     * @param {object} info - the verdict
     */
    boardDetected (info) {
        const boards = this.props.vm.runtime.boards.list();
        const board = detectedBoard(info, boards);
        const target = board && this.findBoard(board.id);
        if (target) {
            rememberWay(board.id, this.state.connectBy);
            this.selectBoard(target);
            return;
        }
        if (info.boardId && info.boardApi) {
            this.setState({compatibility: info, phase: PHASES.unknownBoard});
            return;
        }
        this.stopAttempt();
        this.fail(causeOfVerdict(outcomeFor(info, null, () => null), info), info.reason);
    }
    // ---- Reflash board (decisions 43-44)
    /** The boards this editor has firmware for; an example that shares another board's firmware is none. */
    boardsWithFirmware () {
        const boards = this.props.vm.runtime && this.props.vm.runtime.boards;
        return this.catalogue().filter(entry => {
            const board = entry.boardId && boards.get(entry.deviceId);
            const firmware = board && board.manifest.firmware;
            return firmware && firmware.images && firmware.images.length && !(entry.tags || []).includes('example');
        });
    }
    handleReflash () {
        this.setState({phase: PHASES.chooseHardware, hardware: null});
    }
    handleChooseHardware (hardware) {
        this.setState({phase: PHASES.confirmHardware, hardware});
    }
    /** One step back: to the pictures, or to the panel, which still says why the board could not be told. */
    handleHardwareBack () {
        this.setState(({phase}) => ({
            phase: phase === PHASES.confirmHardware ? PHASES.chooseHardware : PHASES.panel
        }));
    }
    handleConfirmHardware () {
        rememberWarned(this.state.hardware.deviceId); // the step says so itself when nobody has tried the board yet
        this.selectBoard(this.state.hardware, true);
    }
    /** Install the selected board's firmware on the port, whatever is on it: it is not asked again. */
    installOnPort () {
        const {connectBy, peripheralExtensionId} = this.state;
        this.props.vm.scanForPeripheral(peripheralExtensionId, this.props.isListAll,
            {reusePort: true, transport: transportFor(connectBy), identify: false});
        const board = this.selectedBoard();
        if (board && board.manifest.firmware.flasher === 'daplink') {
            // The micro:bit: its step says what is erased, and its button is the click the list of USB devices needs
            this.setState({phase: PHASES.unknownSoftware, compatibility: {state: 'no-firmware'}});
            return;
        }
        this.handleFlash();
    }
    /**
     * No board on the network answered, or it refused the code: ask again, saying which.
     * @param {{reason: string}} problem - device-link's `WifiConnectError.reason`
     */
    handleWifiFailed (problem) {
        if (this.state.phase !== PHASES.identifying) return;
        this.askedAgain = true;
        this.setState({phase: PHASES.panel, wifiProblem: problem.reason});
    }
    /**
     * The Bluetooth board asks for its code, which this browser does not know, or refused it: ask the person.
     * @param {{reason: string, name: ?string}} problem - `missing` or `wrong`, and the board's Bluetooth name
     */
    handleBluetoothCode (problem) {
        if (this.state.phase !== PHASES.identifying) return;
        this.askedAgain = true;
        this.setState({phase: PHASES.panel, bluetoothProblem: problem});
    }
    /** Try again after a board that did not come back: scan the port it had, without asking Chrome again. */
    handleRetryAfterFlash () {
        this.startIdentify({reusePort: true});
    }
    /**
     * Connect to the identified board; the dialog closes once connected and the toast announces it.
     * @param {boolean} [keepStep] - stay on the current step while connecting (an automatic connect)
     * @param {?number} [verdictPeripheralId] - the verdict's peripheral id: the list update that names it may not be
     * applied to the state yet (it comes in the same tick as the verdict)
     */
    connectBoard (keepStep, verdictPeripheralId) {
        this.toastPending = true;
        this.connecting = {compatibility: this.pendingCompatibility || this.state.compatibility};
        this.pendingCompatibility = null;
        if (keepStep) {
            const id = this.state.peripheralExtensionId;
            const peripheralId = verdictPeripheralId || this.state.peripheralId;
            if (this.state.isDevice && this.props.isRealtimeMode === false) {
                this.props.vm.connectPeripheral(id, peripheralId, parseInt(this.props.baudrate, 10));
            } else {
                this.props.vm.connectPeripheral(id, peripheralId);
            }
            return;
        }
        this.handleConnecting(this.state.peripheralId, this.state.peripheralName);
    }
    handlePeripheralListUpdate (list) {
        const found = Object.keys(list || {}).map(id => list[id]);
        if (found.length) this.setState({peripheralId: found[0].peripheralId, peripheralName: found[0].name});
    }
    handleScanTimeout () {
        if (this.state.phase !== PHASES.identifying) return;
        this.stopAttempt();
        this.fail(CAUSES.silent);
    }
    handleBoardCompatibility (info) {
        if (!info || (info.deviceId && info.deviceId !== this.state.peripheralExtensionId)) return;
        // A verdict is only acted on while the dialog is identifying (a scan, or the check after a flash).
        const {phase} = this.state;
        const afterFlash = phase === PHASES.flashing || phase === PHASES.reconnecting || phase === PHASES.notBack;
        if (phase !== PHASES.identifying && !afterFlash) return;
        if (this.toastPending) return; // a connect is in flight: its verdict stands
        if (afterFlash) this.verdictSeen = true;
        this.clearReidentifyTimer();
        if (this.state.switching) return; // about the board before it
        if (this.state.detecting) {
            this.boardDetected(info);
            return;
        }
        const board = this.selectedBoard();
        const selectedBoardId = board ? board.manifest.id : null;
        const outcome = outcomeFor(info, selectedBoardId, boardId => this.findBoard(boardId));
        if (outcome === OUTCOMES.error) {
            this.fail(CAUSES.other, info.reason);
            return;
        }
        const verdict = outcome === OUTCOMES.version ? versionVerdict(info) : null;
        if (verdict && verdict.autoConnect) {
            // Up to date (decision 14), or just installed (decision 20): connect without asking.
            this.setState({compatibility: info, phase: afterFlash ? PHASES.reconnecting : PHASES.identifying});
            this.pendingCompatibility = info;
            this.connectBoard(true, info.peripheralId);
            return;
        }
        this.setState({compatibility: info, phase: PHASES[outcome]});
    }
    /** Use as it is (the version step): connect to the board as it is. */
    handleOk () {
        this.connectBoard(false);
    }
    /** Update board / Install / Reflash: the selected profile's image, progress in the dialog. */
    handleFlash () {
        this.verdictSeen = false;
        this.justFlashed = true;
        this.setState({phase: PHASES.flashing, flashLines: [], flashPercent: 0, flashStage: 0});
        this.props.vm.uploadFirmwareToPeripheral(this.state.peripheralExtensionId);
    }
    /** The MakerBlocks micro:bit firmware instead of the board's own (`firmware.alternatives`), the same way. */
    handleFlashMakerBlocks () {
        const board = this.selectedBoard();
        const alternative = makerblocksFirmwareOf(board);
        if (!alternative) return;
        this.verdictSeen = false;
        this.justFlashed = true;
        this.setState({phase: PHASES.flashing, flashLines: [], flashPercent: 0, flashStage: 0});
        this.props.vm.uploadFirmwareToPeripheral(this.state.peripheralExtensionId, null,
            alternativeDescriptor(board, alternative));
    }
    /** The editor's version of the Bluetooth adapter's firmware, on an adapter: it says what it is afterwards. */
    handleUpdateAdapter () {
        const board = this.selectedBoard();
        this.verdictSeen = false;
        this.setState({phase: PHASES.flashing, flashLines: [], flashPercent: 0, flashStage: 0});
        this.props.vm.uploadFirmwareToPeripheral(this.state.peripheralExtensionId, null,
            alternativeDescriptor(board, bluetoothAdapterOf(board)));
    }
    /**
     * The flash fallback: check the firmware files the user chose (the file input's change) against the manifest.
     * @param event
     */
    handleChooseFirmwareFiles (event) {
        const files = Array.from(event.target.files || []);
        event.target.value = ''; // choosing the same files again still fires a change
        const board = this.selectedBoard();
        const firmware = board ? board.manifest.firmware : null;
        if (!firmware || !files.length) return;
        return checkChosenFiles(firmware, files).then(fileCheck => {
            if (this.state.phase !== PHASES.flashFailed) return;
            this.setState({phase: PHASES.filesReady, fileCheck});
        });
    }
    handleFirmwareFilesBack () {
        this.setState({phase: PHASES.flashFailed, fileCheck: null});
    }
    /** Flash the chosen files (checked again against the manifest by device-link while flashing). */
    handleFlashFiles () {
        const {fileCheck} = this.state;
        if (!fileCheck || !fileCheck.ready) return;
        this.verdictSeen = false;
        this.justFlashed = true;
        this.setState({phase: PHASES.flashing, flashLines: [], flashPercent: 0, flashStage: 0});
        this.props.vm.uploadFirmwareToPeripheral(this.state.peripheralExtensionId, fileCheck.files);
    }
    handleFlashStdout (data) {
        if (this.state.phase !== PHASES.flashing) return;
        // the upload console event carries `{message}` (the link's uploadStdout notification)
        const text = data && typeof data === 'object' ? data.message : data;
        const lines = String(text || '').split(/\r?\n/)
            .filter(line => line.length);
        if (!lines.length) return;
        const percents = lines.map(flashPercentOf).filter(value => value !== null);
        const percent = percents.length ? percents[percents.length - 1] : null;
        const stages = lines.map(flashStageOf).filter(value => value !== null);
        const stage = Math.max(-1, ...stages);
        this.setState(state => ({
            flashLines: state.flashLines.concat(lines).slice(-FLASH_LOG_LINES),
            flashPercent: percent === null ? state.flashPercent : percent,
            flashStage: Math.max(state.flashStage, stage)
        }));
    }
    handleFlashError (data) {
        if (this.state.phase !== PHASES.flashing) return;
        if (data && ['download', 'integrity', 'usb'].includes(data.kind)) {
            // Offer the release's files (the flash fallback). `usb`: the board's interface chip refused, the
            // file can still be copied onto the board's drive.
            this.setState({phase: PHASES.flashFailed, flashFailure: data, fileCheck: null});
            return;
        }
        if (data && ['chip', 'chipRevision', 'flashSize'].includes(data.kind) && data.board) {
            // The flasher refused the board before writing: the firmware is not for it, so trying again cannot help.
            this.setState({phase: PHASES.flashRefused, flashFailure: data});
            return;
        }
        this.fail(CAUSES.other, (data && data.message) || 'the flash failed');
    }
    handleFlashSuccess () {
        // The link identifies the board again after a flash and sends that verdict in the same tick as this success,
        // so React has not applied the verdict's phase yet: decide on the state the update will see, not on
        // `this.state` (TODO 106). Installed: say so and reconnect (decision 20).
        this.setState(state => (state.phase === PHASES.flashing ? {phase: PHASES.reconnecting} : null));
        if (this.verdictSeen) return;
        this.clearReidentifyTimer();
        this.reidentifyTimer = setTimeout(() => {
            this.reidentifyTimer = null;
            // not back in time: the board is fine, say what to do (decision 21)
            if (this.state.phase === PHASES.reconnecting) this.setState({phase: PHASES.notBack});
        }, REIDENTIFY_TIMEOUT_MS);
    }
    /** The board on the cable is another known profile: a blank project under it, then identify again. */
    handleSwitchBoard () {
        const target = this.state.compatibility ? this.findBoard(this.state.compatibility.boardId) : null;
        if (!target) return;
        this.stopAttempt();
        this.setState({
            phase: PHASES.identifying,
            compatibility: null,
            switching: {target, stage: 'project', armed: false}
        });
        this.props.onRequestNewProject();
    }
    /** Whether the workspace holds any block (a project worth a replace warning). */
    projectHasBlocks () {
        const targets = (this.props.vm.runtime && this.props.vm.runtime.targets) || [];
        return targets.some(target => target.blocks && Object.keys(target.blocks._blocks || {}).length > 0);
    }
    handleScanning () {
        if (this.state.boardFlow) {
            this.startIdentify(null, this.state.connectBy, this.state.wifiLast);
            return;
        }
        this.setState({
            phase: PHASES.scanning
        });
    }
    handleConnecting (peripheralId, peripheralName) {
        if (this.state.isDevice && this.props.isRealtimeMode === false) {
            // OpenBlock upload mode: the serial link is opened at the console baudrate
            this.props.vm.connectPeripheral(this.state.peripheralExtensionId, peripheralId,
                parseInt(this.props.baudrate, 10));
        } else {
            this.props.vm.connectPeripheral(this.state.peripheralExtensionId, peripheralId);
        }
        this.setState({
            phase: PHASES.connecting,
            peripheralName: peripheralName || null
        });
        analytics.event({
            category: this.state.isDevice ? 'devices' : 'extensions',
            action: 'connecting',
            label: this.state.peripheralExtensionId
        });
    }
    handleDisconnect () {
        if (this.state.boardFlow) {
            // the panel stays, to connect another way
            this.stopAttempt();
            return;
        }
        try {
            this.props.vm.disconnectPeripheral(this.state.peripheralExtensionId);
        } finally {
            this.props.onCancel();
        }
    }
    handleCancel () {
        try {
            // If we're not connected to a peripheral, close the websocket so we stop scanning.
            if (!this.props.vm.getPeripheralIsConnected(this.state.peripheralExtensionId)) {
                this.props.vm.disconnectPeripheral(this.state.peripheralExtensionId);
            }
        } finally {
            // Close the modal.
            this.props.onCancel();
        }
    }
    handleError (err) {
        if (this.askedAgain) return; // the panel says why (handleWifiFailed, handleBluetoothCode)
        if (this.state.isDevice) {
            // Devices talk over Web Serial directly: errors are real errors, not "Scratch Link missing". One that comes
            // once the attempt was cancelled (the browser's list closed after the dialog's Cancel) is about nothing.
            if (!ATTEMPTS.includes(this.state.phase) || this.state.switching) return;
            const message = err && err.message ? err.message : null;
            this.fail(causeOfError(message), message);
            analytics.event({
                category: 'devices',
                action: 'connecting error',
                label: this.state.peripheralExtensionId
            });
            return;
        }
        // Assume errors that come in during scanning phase are the result of not
        // having scratch-link installed.
        if (this.state.phase === PHASES.scanning || this.state.phase === PHASES.unavailable) {
            this.setState({
                phase: PHASES.unavailable
            });
        } else {
            this.setState({
                phase: PHASES.error
            });
            analytics.event({
                category: 'extensions',
                action: 'connecting error',
                label: this.props.extensionId
            });
        }
    }
    handleConnected () {
        if (this.state.phase === PHASES.installed) return; // the same connection, said again
        if (this.state.boardFlow && this.toastPending) {
            // A connect the dialog made: close and let the toast say it (decisions 14, 20). After an install the
            // dialog says itself how the board is found from now on.
            this.toastPending = false;
            this.clearReidentifyTimer();
            const compatibility = (this.connecting && this.connecting.compatibility) || this.state.compatibility;
            this.connecting = null;
            // The verdict that led to this connect names the board as it is now; the name in the state may
            // still be the one from before an install (its update comes in the same tick as the verdict).
            this.props.onConnected((compatibility && compatibility.name) || this.state.peripheralName ||
                (this.state.extension && this.state.extension.name));
            if (this.justFlashed && compatibility && compatibility.modules && compatibility.modules.makerblocks_net) {
                this.setState({phase: PHASES.installed});
                return;
            }
            announceConnected(connectedToastDetail({
                boardName: this.state.extension && this.state.extension.name,
                compatibility,
                verdict: versionVerdict(compatibility)
            }));
            this.props.onCancel();
            return;
        }
        this.setState({
            phase: this.state.boardFlow ? PHASES.panel : PHASES.connected
        });
        if (this.state.isDevice) {
            this.props.onConnected(this.state.peripheralName);
        }
        analytics.event({
            category: this.state.isDevice ? 'devices' : 'extensions',
            action: 'connected',
            label: this.state.peripheralExtensionId
        });
    }
    handleHelp () {
        window.open(this.state.extension.helpLink, '_blank');
        analytics.event({
            category: 'extensions',
            action: 'help',
            label: this.props.extensionId
        });
    }
    handleUpdatePeripheral () {
        this.setState({
            phase: PHASES.updatePeripheral
        });
        analytics.event({
            category: 'extensions',
            action: 'enter peripheral update flow',
            label: this.props.extensionId
        });
    }
    /**
     * Handle sending an update to the peripheral.
     * @param {function(number): void} [progressCallback] Optional callback for progress updates in the range of [0..1].
     * @returns {Promise} Resolves when the update is complete.
     */
    handleSendUpdate (progressCallback) {
        analytics.event({
            category: 'extensions',
            action: 'send update to peripheral',
            label: this.props.extensionId
        });

        // TODO: get this functionality from the extension
        return selectAndUpdateMicroBit(progressCallback);
    }
    render () {
        const canUpdatePeripheral = (this.props.extensionId === 'microbit') && isMicroBitUpdateSupported();
        const isSerialport = !!(this.state.isDevice && this.state.extension && this.state.extension.serialportRequired);
        // OpenBlock / MakerBlocks: what the board steps show
        const board = this.selectedBoard();
        const manifestFirmware = board ? board.manifest.firmware || null : null;
        const {compatibility} = this.state;
        const manifest = board ? board.manifest : null;
        const checker = this.props.vm.runtime && this.props.vm.runtime.capabilities;
        const connectedBy = this.props.peripheralName ?
            wayOf(checker && checker.compatibility && checker.compatibility.connection) : null;
        // a board reached over its own radio can be flashed only when its firmware can take the new one (decision 39)
        const cableNeeded = needsCable(compatibility);
        const extensionName = this.state.extension && this.state.extension.name;
        const columns = versionColumns(compatibility, manifestFirmware, extensionName);
        const switchTarget = compatibility && compatibility.boardId ? this.findBoard(compatibility.boardId) : null;
        const failure = this.state.flashFailure;
        // a board on its maker's own MicroPython (the micro:bit): what is installed is MicroPython, not ours
        const stock = Boolean(board && board.manifest.connection.probe &&
            board.manifest.connection.probe.identity === 'uname');
        const flashFailure = failure ? {
            kind: failure.kind,
            message: failure.message,
            touched: Boolean(failure.touched),
            universal: universalFile(manifestFirmware, board ? board.baseUrl : null),
            imageName: imageName(failure.url),
            imageNames: manifestFirmware ? manifestFirmware.images.map(image => imageName(image.url)) : [],
            releaseHref: releaseUrl(manifestFirmware),
            releaseTag: manifestFirmware ? manifestFirmware.release || null : null,
            // a refusal (`chip`, `chipRevision`, `flashSize`): what the board has and what the firmware needs
            board: failure.board || null,
            firmware: failure.firmware || null
        } : null;
        return (
            <SB3Downloader>{((_className, downloadProject) => (
                <ConnectionModalComponent
                    canFlash={Boolean(manifestFirmware) && !cableNeeded}
                    connectBy={this.state.connectBy}
                    installErases={layoutChanges(board, compatibility)}
                    needsCable={cableNeeded}
                    ways={waysToConnect(manifest)}
                    reach={bluetoothReach(manifest)}
                    updateButton={manifest ? manifest.connection.updateButton : null}
                    boardId={manifest ? manifest.id : null}
                    connectedBy={connectedBy}
                    boardFlow={this.state.boardFlow}
                    failure={this.state.failure}
                    lastWay={lastWay(manifest ? manifest.id : null)}
                    noBrowser={!canReachBoards()}
                    hardware={this.state.hardware}
                    hardwareChoices={this.state.phase === PHASES.chooseHardware ? this.boardsWithFirmware() : null}
                    wifiLast={this.state.wifiLast}
                    wifiProblem={this.state.wifiProblem}
                    bluetoothProblem={this.state.bluetoothProblem}
                    onConnectBy={this.handleConnectBy}
                    onChooseOffline={this.props.onChooseOffline}
                    onReflash={this.handleReflash}
                    onChooseHardware={this.handleChooseHardware}
                    onConfirmHardware={this.handleConfirmHardware}
                    onBackToPanel={this.handleBackToPanel}
                    onHardwareBack={this.handleHardwareBack}
                    stock={stock}
                    columns={columns}
                    compatibility={compatibility}
                    flashLines={this.state.flashLines}
                    flashPercent={this.state.flashPercent}
                    flashStage={this.state.flashStage}
                    notBackSeconds={REIDENTIFY_TIMEOUT_MS / 1000}
                    onRetryAfterFlash={this.handleRetryAfterFlash}
                    fileCheck={this.state.fileCheck}
                    flashFailure={flashFailure}
                    onChooseFirmwareFiles={this.handleChooseFirmwareFiles}
                    onFirmwareFilesBack={this.handleFirmwareFilesBack}
                    onFlashFiles={this.handleFlashFiles}
                    projectChanged={this.props.projectChanged}
                    projectHasBlocks={this.projectHasBlocks()}
                    switchTarget={switchTarget}
                    switchingTo={this.state.switching ? this.state.switching.target.name : null}
                    versionVerdict={versionVerdict(compatibility)}
                    onFlash={this.handleFlash}
                    makerblocksFirmware={makerblocksFirmwareOf(board)}
                    onFlashMakerBlocks={this.handleFlashMakerBlocks}
                    adapterUpdate={adapterDiffers(bluetoothAdapterOf(board),
                        compatibility && compatibility.bluetoothAdapter)}
                    onUpdateAdapter={this.handleUpdateAdapter}
                    onOk={this.handleOk}
                    onSaveProject={downloadProject}
                    onSwitchBoard={this.handleSwitchBoard}
                    connectingMessage={this.state.extension && this.state.extension.connectingMessage}
                    connectionIconURL={this.state.extension && this.state.extension.connectionIconURL}
                    connectionSmallIconURL={this.state.extension && this.state.extension.connectionSmallIconURL}
                    connectionTipIconURL={this.state.extension && this.state.extension.connectionTipIconURL}
                    extensionId={this.state.peripheralExtensionId}
                    isSerialport={isSerialport}
                    isListAll={this.props.isListAll}
                    name={this.state.extension && this.state.extension.name}
                    phase={this.state.phase}
                    prescanMessage={this.state.extension && this.state.extension.prescanMessage}
                    scanBeginMessage={this.state.extension && this.state.extension.scanBeginMessage}
                    useAutoScan={this.state.extension && this.state.extension.useAutoScan}
                    useExternalPeripheralList={this.props.useExternalPeripheralList}
                    vm={this.props.vm}
                    onClickListAll={this.props.onClickListAll}
                    onCancel={this.handleCancel}
                    onConnected={this.handleConnected}
                    onConnecting={this.handleConnecting}
                    onDisconnect={this.handleDisconnect}
                    onHelp={this.state.extension ? this.handleHelp : null}
                    onScanning={this.handleScanning}
                    onSendPeripheralUpdate={canUpdatePeripheral ? this.handleSendUpdate : null}
                    onUpdatePeripheral={canUpdatePeripheral ? this.handleUpdatePeripheral : null}
                />
            ))}</SB3Downloader>
        );
    }
}

ConnectionModal.propTypes = {
    baudrate: PropTypes.string,
    deviceData: PropTypes.arrayOf(PropTypes.object),
    deviceId: PropTypes.string,
    extensionId: PropTypes.string,
    isListAll: PropTypes.bool,
    isRealtimeMode: PropTypes.bool,
    onCancel: PropTypes.func.isRequired,
    onChooseOffline: PropTypes.func,
    onClickListAll: PropTypes.func,
    onConnected: PropTypes.func,
    loadingState: PropTypes.string,
    onRequestNewProject: PropTypes.func,
    onSetConnecting: PropTypes.func,
    peripheralName: PropTypes.string,
    projectChanged: PropTypes.bool,
    useExternalPeripheralList: PropTypes.bool,
    vm: PropTypes.instanceOf(VM).isRequired
};

const mapStateToProps = state => ({
    extensionId: state.scratchGui.connectionModal.extensionId,
    projectChanged: state.scratchGui.projectChanged,
    loadingState: state.scratchGui.projectState.loadingState,
    // OpenBlock / MakerBlocks
    baudrate: state.scratchGui.hardwareConsole?.baudrate ?? '115200',
    deviceData: state.scratchGui.deviceData?.deviceData ?? [],
    deviceId: state.scratchGui.device?.deviceId ?? null,
    isListAll: state.scratchGui.connectionModal.isListAll ?? false,
    peripheralName: state.scratchGui.connectionModal.peripheralName ?? null,
    isRealtimeMode: state.scratchGui.programMode?.isRealtimeMode ?? true
});

const mapDispatchToProps = dispatch => ({
    onCancel: () => {
        dispatch(closeConnectionModal());
    },
    onConnected: peripheralName => dispatch(setConnectionModalPeripheralName(peripheralName)),
    onClickListAll: e => dispatch(setListAll(e.target.checked)),
    // OpenBlock / MakerBlocks: the panel's first card, the menu bar's icon, the board switch
    onChooseOffline: () => {
        dispatch(closeConnectionModal());
        dispatch(openDeviceLibrary());
    },
    onSetConnecting: connecting => dispatch(setConnecting(connecting)),
    onRequestNewProject: () => dispatch(requestNewProject(false))
});

export default connect(
    mapStateToProps,
    mapDispatchToProps
)(ConnectionModal);
