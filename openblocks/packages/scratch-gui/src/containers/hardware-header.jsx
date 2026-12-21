import PropTypes from 'prop-types';
import React from 'react';
import bindAll from 'lodash.bindall';

import {connect} from 'react-redux';
import {compose} from 'redux';

import VM from '@scratch/scratch-vm';
import * as ScratchBlocks from 'scratch-blocks';

import {STAGE_DISPLAY_SIZES} from '../lib/layout-constants';
import {openUploadProgress} from '../reducers/modals';
import {showAlertWithTimeout} from '../reducers/alerts';

import HardwareHeaderComponent from '../components/hardware-header/hardware-header.jsx';
import {uploadBlockedReason} from '../lib/makerblocks-capabilities'; // OpenBlock / MakerBlocks: the upload gate
import startUpload from '../lib/makerblocks-upload'; // OpenBlock / MakerBlocks: sprites and sounds travel with it

/**
 * Whether the main Blockly workspace has no top-level blocks. Used to refuse
 * uploading an empty program. Callers that know better can pass
 * `isWorkspaceEmpty` explicitly instead.
 * @returns {boolean} true when there is no workspace or it holds no blocks.
 */
const mainWorkspaceIsEmpty = () => {
    const workspace = ScratchBlocks.getMainWorkspace();
    if (!workspace) return true;
    return workspace.getTopBlocks(false).length === 0;
};

class HardwareHeader extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleUpload'
        ]);
    }

    handleUpload () {
        // OpenBlock / MakerBlocks: the version mismatch is a note, not a block (docs section 3)
        if (this.props.isFirmwareUpdateRequired) this.props.onFirmwareUpdateRequired();
        // OpenBlock / MakerBlocks: ✗ blocks in use or a board that cannot take a program block the upload
        if (uploadBlockedReason(this.props.vm)) return this.props.onUploadBlocked();

        if (!this.props.peripheralName) {
            this.props.onNoPeripheralIsConnected();
            return;
        }

        const isEmpty = typeof this.props.isWorkspaceEmpty === 'boolean' ?
            this.props.isWorkspaceEmpty : mainWorkspaceIsEmpty();
        if (isEmpty) {
            this.props.onWorkspaceIsEmpty();
            return;
        }

        const {vm, deviceId, codeEditorValue} = this.props;
        // OpenBlock / MakerBlocks: the project's sprite costumes and sounds travel with the program
        startUpload(vm, deviceId, codeEditorValue).then(() => this.props.onOpenUploadProgress());
    }

    render () {
        return (
            <HardwareHeaderComponent
                stageSize={this.props.stageSize}
                onUpload={this.handleUpload}
            />
        );
    }
}

HardwareHeader.propTypes = {
    codeEditorValue: PropTypes.string,
    deviceId: PropTypes.string,
    isFirmwareUpdateRequired: PropTypes.bool,
    isWorkspaceEmpty: PropTypes.bool,
    onFirmwareUpdateRequired: PropTypes.func.isRequired,
    onNoPeripheralIsConnected: PropTypes.func.isRequired,
    onUploadBlocked: PropTypes.func.isRequired,
    onOpenUploadProgress: PropTypes.func.isRequired,
    onWorkspaceIsEmpty: PropTypes.func.isRequired,
    peripheralName: PropTypes.string,
    stageSize: PropTypes.oneOf(Object.keys(STAGE_DISPLAY_SIZES)).isRequired,
    vm: PropTypes.instanceOf(VM).isRequired
};

const mapStateToProps = state => ({
    codeEditorValue: state.scratchGui.code.codeEditorValue,
    deviceId: state.scratchGui.device.deviceId,
    isFirmwareUpdateRequired: state.scratchGui.programMode.isFirmwareUpdateRequired,
    peripheralName: state.scratchGui.connectionModal.peripheralName,
    vm: state.scratchGui.vm
});

const mapDispatchToProps = dispatch => ({
    onFirmwareUpdateRequired: () => showAlertWithTimeout(dispatch, 'firmwareUpdateRequired'),
    onUploadBlocked: () => showAlertWithTimeout(dispatch, 'uploadBlocked'), // OpenBlock / MakerBlocks
    onNoPeripheralIsConnected: () => showAlertWithTimeout(dispatch, 'connectAPeripheralFirst'),
    onOpenUploadProgress: () => dispatch(openUploadProgress()),
    onWorkspaceIsEmpty: () => showAlertWithTimeout(dispatch, 'workspaceIsEmpty')
});

export default compose(
    connect(
        mapStateToProps,
        mapDispatchToProps
    )
)(HardwareHeader);
