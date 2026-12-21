import bindAll from 'lodash.bindall';
import PropTypes from 'prop-types';
import React from 'react';
import {connect} from 'react-redux';
import {defineMessages, injectIntl} from 'react-intl';
import log from '../lib/log';
import {setProjectTitle} from '../reducers/project-title';
import {saveFileAs, withoutExtension} from '../lib/makerblocks-save-as';

// MakerBlocks: saving asks for the file's name (lib/makerblocks-save-as.js)
const messages = defineMessages({
    saveAs: {
        id: 'gui.makerblocks.project.saveAs',
        defaultMessage: 'Save the project as:',
        description: 'Asks for the file name when saving the project to the computer (browsers without a save dialog)'
    },
    fileType: {
        id: 'gui.makerblocks.project.fileType',
        defaultMessage: 'MakerBlocks project',
        description: 'The .sb3 file type, as the browser\'s save dialog names it'
    }
});
/**
 * Project saver component passes a downloadProject function to its child. MakerBlocks: it asks for the file's name,
 * offering the project's title, and the name chosen becomes the title, so the next save offers it again.
 * It expects this child to be a function with the signature
 *     function (downloadProject, props) {}
 * The component can then be used to attach project saving functionality
 * to any other component:
 *
 * <SB3Downloader>{(downloadProject, props) => (
 *     <MyCoolComponent
 *         onClick={downloadProject}
 *         {...props}
 *     />
 * )}</SB3Downloader>
 */
class SB3Downloader extends React.Component {
    constructor (props) {
        super(props);
        bindAll(this, [
            'downloadProject'
        ]);
    }
    /**
     * @returns {Promise<?string>} the file name saved under, null when cancelled or failed
     */
    downloadProject () {
        const {intl} = this.props;
        return saveFileAs({
            suggestedName: this.props.projectTitle,
            fallbackName: 'project',
            extension: '.sb3',
            mimeType: 'application/x.scratch.sb3',
            description: intl.formatMessage(messages.fileType),
            promptMessage: intl.formatMessage(messages.saveAs),
            content: () => this.props.saveProjectSb3()
        })
            .then(name => {
                if (!name) return null;
                if (this.props.onSaveFinished) {
                    this.props.onSaveFinished();
                }
                this.props.onSetProjectTitle(withoutExtension(name, '.sb3'));
                return name;
            })
            .catch(error => {
                log.warn('saving the project failed', error);
                return null;
            });
    }
    render () {
        const {
            children
        } = this.props;
        return children(
            this.props.className,
            this.downloadProject
        );
    }
}

SB3Downloader.propTypes = {
    children: PropTypes.func,
    className: PropTypes.string,
    intl: PropTypes.shape({formatMessage: PropTypes.func}).isRequired,
    onSaveFinished: PropTypes.func,
    onSetProjectTitle: PropTypes.func,
    projectTitle: PropTypes.string,
    saveProjectSb3: PropTypes.func
};
SB3Downloader.defaultProps = {
    className: ''
};

const mapStateToProps = state => ({
    saveProjectSb3: state.scratchGui.vm.saveProjectSb3.bind(state.scratchGui.vm),
    projectTitle: state.scratchGui.projectTitle
});

const mapDispatchToProps = dispatch => ({
    onSetProjectTitle: title => dispatch(setProjectTitle(title))
});

export default injectIntl(connect(
    mapStateToProps,
    mapDispatchToProps
)(SB3Downloader));
