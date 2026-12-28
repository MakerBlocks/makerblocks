/** OpenBlock / MakerBlocks: why an archive could not be read, added or saved, in the dialogs' words. */
import PropTypes from 'prop-types';
import React from 'react';
import {FormattedMessage} from 'react-intl';

import {SIZE_LIMIT} from '../../lib/my-blocks-archive/archive-url';
import {errorMessages} from './messages';

import styles from './my-blocks-archive.css';

const ArchiveError = ({code, status}) => (
    <p
        className={styles.error}
        data-testid="my-blocks-error"
        role="alert"
    >
        <FormattedMessage
            {...errorMessages[code]}
            values={{size: SIZE_LIMIT / 1024 / 1024, status}}
        />
    </p>
);

ArchiveError.propTypes = {
    code: PropTypes.oneOf(Object.keys(errorMessages)).isRequired,
    status: PropTypes.number
};

export default ArchiveError;
