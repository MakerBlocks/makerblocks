/**
 * OpenBlock / MakerBlocks: what to know before connecting a part that the checker cannot see (`cautions` in its
 * part.yaml): a switch to set, which way round a ribbon goes in. Shown with a placed part, for its settings, and in
 * the parts library.
 */
import PropTypes from 'prop-types';
import React from 'react';
import {defineMessages, useIntl} from 'react-intl';
import {partCautions} from '@makerblocks/boards';

import styles from './wiring-tab.css';

const messages = defineMessages({
    title: {
        id: 'gui.wiring.partCautions',
        defaultMessage: 'Before you connect it',
        description: 'Heading above the notes of a part that is easy to connect wrongly: which voltage, which way ' +
            'round a cable goes in, how its switches are set'
    }
});

const PartCautions = ({config, part}) => {
    const intl = useIntl();
    const cautions = partCautions(part, config);
    if (!cautions.length) return null;
    return (
        <section className={styles.cautions}>
            <h3 className={styles.cautionsTitle}>{intl.formatMessage(messages.title)}</h3>
            <ul className={styles.cautionList}>
                {cautions.map(({id, text}) => (
                    <li
                        key={id}
                        data-caution={id}
                    >
                        {text}
                    </li>
                ))}
            </ul>
        </section>
    );
};

PartCautions.propTypes = {
    /** The placed part's settings; without them the cautions for the settings a new part has */
    config: PropTypes.objectOf(PropTypes.oneOfType([PropTypes.number, PropTypes.string, PropTypes.bool])),
    part: PropTypes.shape({
        cautions: PropTypes.objectOf(PropTypes.object),
        params: PropTypes.objectOf(PropTypes.object)
    }).isRequired
};

export default PartCautions;
