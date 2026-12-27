/**
 * OpenBlock / MakerBlocks: what to hold for the update mode of a board: its BOOT button, or what the board's manifest
 * says instead (`connection.updateButton`, a watch's crown).
 */
import PropTypes from 'prop-types';
import React from 'react';
import {useIntl} from 'react-intl';

import {translateText} from '../../lib/makerblocks-l10n';

const UpdateButton = ({name}) => {
    const intl = useIntl();
    return <strong>{name ? translateText(name, intl.locale) : 'BOOT'}</strong>;
};
UpdateButton.propTypes = {name: PropTypes.string};

export default UpdateButton;
