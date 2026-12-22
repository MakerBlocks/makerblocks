import React from 'react';
import PropTypes from 'prop-types';
import Box from '../box/box.jsx';
import classNames from 'classnames';
import {defineMessages} from 'react-intl';

import {STAGE_DISPLAY_SIZES} from '../../lib/layout-constants';
import {getStageDimensions} from '../../lib/screen-utils.js';

import styles from './hardware-header.css';

// eslint-disable-next-line @stylistic/max-len
import {BrowserReminder, UploadButton, RefreshButton, FilesButton} from './makerblocks-buttons.jsx'; // OpenBlock / MakerBlocks
import {BoardInfoPopover} from './board-info-popover.jsx'; // OpenBlock / MakerBlocks: the connected board's versions
import {ChangeFirmwareButton} from '../change-firmware/change-firmware.jsx'; // OpenBlock / MakerBlocks
import BoardVariantSwitch from '../board-variant-switch/board-variant-switch.jsx'; // OpenBlock / MakerBlocks

const messages = defineMessages({
    uploadMessage: {
        defaultMessage: 'Upload',
        description: 'Button to upload program',
        id: 'gui.hardwareHeader.upload'
    }
});

const HardwareHeaderComponent = props => {
    const {
        onUpload,
        stageSize
    } = props;
    const stageDimensions = getStageDimensions(stageSize === STAGE_DISPLAY_SIZES.hide ?
        STAGE_DISPLAY_SIZES.small : stageSize, null);
    return (
        <Box
            className={classNames(
                styles.hardwareHeaderWrapper
            )}
            // at least as wide as the stage below it, and wider when its buttons need it: anchored on the right, it
            // grows to the left, so its buttons stay in the window
            style={{minWidth: stageDimensions.width + 2}}
        >
            <div className={styles.uploadGroup}>
                {/* OpenBlock / MakerBlocks: disabled / titled by the capability check */}
                <UploadButton onClick={onUpload} />
                <RefreshButton />{/* OpenBlock / MakerBlocks: live capability check (TODO 41) */}
                <FilesButton />{/* OpenBlock / MakerBlocks: the file manager, next to Upload */}
                <BrowserReminder />{/* OpenBlock / MakerBlocks: a browser that cannot reach boards (TODO 24) */}
                <BoardInfoPopover />
                <ChangeFirmwareButton compact />{/* OpenBlock / MakerBlocks: a board with firmware types */}
                <BoardVariantSwitch className={styles.variantSwitch} />{/* OpenBlock / MakerBlocks: V1 | V2 */}
            </div>
        </Box>
    );
};

HardwareHeaderComponent.propTypes = {
    onUpload: PropTypes.func.isRequired,
    stageSize: PropTypes.oneOf(Object.keys(STAGE_DISPLAY_SIZES)).isRequired
};

export default HardwareHeaderComponent;
