import PropTypes from 'prop-types';
import React from 'react';
import bindAll from 'lodash.bindall';

import {connect} from 'react-redux';
import {compose} from 'redux';
import {defineMessages, injectIntl} from 'react-intl';
import intlShape from '../lib/intlShape.js';

import {showAlertWithTimeout} from '../reducers/alerts';
import {editCode, toggleLock} from '../reducers/code';

import {STAGE_DISPLAY_SIZES} from '../lib/layout-constants.js';
import {loadLayout, saveLayout, resizePanel, resizeConsole} from '../lib/hardware-layout';
import {getLanguageFromDeviceType} from '../lib/device';

import HardwareComponent from '../components/hardware/hardware.jsx';

const messages = defineMessages({
    lockLosesEdits: {
        id: 'gui.makerblocks.code.lockLosesEdits',
        defaultMessage: 'Locking the code editor replaces the code with the code made from the blocks. ' +
            'Your changes to the code will be lost. Lock it anyway?',
        description: 'Asked when the person locks the code editor after typing in it or loading a Python file'
    }
});

class Hardware extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'handleCodeEditorDidMount',
            'handleCodeEditorReadOnlyEditAttempt',
            'handleCodeEditorChange',
            'handleClickCodeEditorLock',
            'handleDragPanelEdge',
            'handleDragConsoleEdge',
            'handleDragEnd'
        ]);
        const storage = typeof localStorage === 'undefined' ? null : localStorage;
        const saved = loadLayout(storage);
        this.state = {panelWidth: saved.panelWidth, consoleHeight: saved.consoleHeight};
        this.dragStart = null;
    }

    componentDidMount () {
        // Blockly sizes its workspace from the window: tell it the panel took its place...
        window.dispatchEvent(new Event('resize'));
    }

    componentDidUpdate (prevProps, prevState) {
        if (prevState.panelWidth !== this.state.panelWidth) {
            // ...or moved...
            window.dispatchEvent(new Event('resize'));
        }
    }

    componentWillUnmount () {
        // ...or left it to the blocks, once it is gone (else a band of the old width stays grey).
        setTimeout(() => window.dispatchEvent(new Event('resize')), 0);
    }

    currentSizes () {
        const panel = document.querySelector('[data-testid="hardware-panel"]');
        const console_ = document.querySelector('[data-testid="hardware-console-panel"] [class*="console-array"]');
        return {
            panelWidth: panel ? panel.getBoundingClientRect().width : this.state.panelWidth,
            panelHeight: panel ? panel.getBoundingClientRect().height : window.innerHeight,
            consoleHeight: console_ ? console_.getBoundingClientRect().height : this.state.consoleHeight
        };
    }

    handleDragPanelEdge (dx) {
        if (!this.dragStart) this.dragStart = this.currentSizes();
        this.setState({panelWidth: resizePanel(this.dragStart.panelWidth, dx, window.innerWidth)});
    }

    handleDragConsoleEdge (dx, dy) {
        if (!this.dragStart) this.dragStart = this.currentSizes();
        this.setState({consoleHeight: resizeConsole(this.dragStart.consoleHeight, dy, this.dragStart.panelHeight)});
    }

    handleDragEnd () {
        this.dragStart = null;
        const storage = typeof localStorage === 'undefined' ? null : localStorage;
        saveLayout(storage, {panelWidth: this.state.panelWidth, consoleHeight: this.state.consoleHeight});
    }

    handleCodeEditorDidMount (view) {
        if (process.env.NODE_ENV !== 'production' && typeof window !== 'undefined') {
            // Test hook (see test/playwright/makerblocks-device.spec.js)
            window.__makerblocksTestHooks = Object.assign(window.__makerblocksTestHooks || {}, {codeEditorView: view});
        }
    }

    handleCodeEditorReadOnlyEditAttempt () {
        this.props.onCodeEditorIsLocked();
    }

    handleCodeEditorChange (newValue) {
        this.props.onEditCode(newValue);
    }

    handleClickCodeEditorLock () {
        // OpenBlock / MakerBlocks: locking makes the code from the blocks again; ask before an edit is lost
        if (!this.props.isCodeEditorLocked && this.props.isCodeEdited &&
            !window.confirm(this.props.intl.formatMessage(messages.lockLosesEdits))) { // eslint-disable-line no-alert
            return;
        }
        this.props.onToggleCodeEditorLock();
    }

    render () {
        const isCodeEditorLocked = this.props.isCodeEditorLocked;
        const codeEditorLanguage = getLanguageFromDeviceType(this.props.deviceType);
        return (
            <HardwareComponent
                codeEditorLanguage={codeEditorLanguage}
                codeEditorValue={this.props.codeEditorValue}
                isCodeEditorLocked={isCodeEditorLocked}
                stageSize={this.props.stageSize}
                panelWidth={this.state.panelWidth}
                consoleHeight={this.state.consoleHeight}
                onDragPanelEdge={this.handleDragPanelEdge}
                onDragConsoleEdge={this.handleDragConsoleEdge}
                onDragEnd={this.handleDragEnd}
                onCodeEditorDidMount={this.handleCodeEditorDidMount}
                onCodeEditorReadOnlyEditAttempt={this.handleCodeEditorReadOnlyEditAttempt}
                onCodeEditorChange={this.handleCodeEditorChange}
                onClickCodeEditorLock={this.handleClickCodeEditorLock}
            />
        );
    }
}

Hardware.propTypes = {
    codeEditorValue: PropTypes.string,
    deviceType: PropTypes.string,
    intl: intlShape,
    isCodeEdited: PropTypes.bool,
    isCodeEditorLocked: PropTypes.bool.isRequired,
    onCodeEditorIsLocked: PropTypes.func.isRequired,
    onEditCode: PropTypes.func.isRequired,
    onToggleCodeEditorLock: PropTypes.func.isRequired,
    stageSize: PropTypes.oneOf(Object.keys(STAGE_DISPLAY_SIZES)).isRequired
};

const mapStateToProps = state => ({
    codeEditorValue: state.scratchGui.code.codeEditorValue,
    deviceType: state.scratchGui.device.deviceType,
    isCodeEdited: state.scratchGui.code.isCodeEdited,
    isCodeEditorLocked: state.scratchGui.code.isCodeEditorLocked
});

const mapDispatchToProps = dispatch => ({
    onCodeEditorIsLocked: () => showAlertWithTimeout(dispatch, 'codeEditorIsLocked'),
    onEditCode: value => {
        dispatch(editCode(value));
    },
    onToggleCodeEditorLock: () => dispatch(toggleLock())
});

export default compose(
    injectIntl,
    connect(
        mapStateToProps,
        mapDispatchToProps
    )
)(Hardware);
