/**
 * OpenBlock / MakerBlocks: the My Blocks of an archive or of the project, by sprite, each with its tick box and what is
 * to be known about it (docs/design-my-blocks-archive.md).
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback} from 'react';
import {defineMessages, FormattedMessage, useIntl} from 'react-intl';

import extensionData from '../../lib/libraries/extensions/index.jsx';
import {readable} from '../../lib/my-blocks-archive/choices';
import {noteMessages} from './messages';
import MyBlockShape from './my-block-shape.jsx';

import styles from './my-blocks-archive.css';

const messages = defineMessages({
    keep: {
        id: 'gui.makerblocks.myBlocks.keep',
        defaultMessage: 'Keep mine',
        description: 'Choice for a My Block that is already here: leave the project\'s as it is'
    },
    replace: {
        id: 'gui.makerblocks.myBlocks.replace',
        defaultMessage: 'Replace mine',
        description: 'Choice for a My Block that is already here: the archive\'s takes its place'
    },
    rename: {
        id: 'gui.makerblocks.myBlocks.rename',
        defaultMessage: 'Add as “{name}”',
        description: 'Choice for a My Block that is already here: add it under a new name, which has a number in it'
    }
});

const Note = ({kind, tone, values}) => {
    const intl = useIntl();
    const names = values.blocks || values.names;
    const extension = kind === 'extension' && extensionData.find(({extensionId}) => extensionId === values.id);
    const said = Object.assign({}, values,
        names && {
            names: intl.formatList(names.map(name => intl.formatMessage(noteMessages.name, {name}))),
            count: names.length
        },
        extension && {name: extension.name});
    return (
        <li
            className={classNames(styles.note, tone && styles[tone])}
            data-note={kind}
        >
            <FormattedMessage
                {...noteMessages[kind]}
                values={said}
            />
        </li>
    );
};

Note.propTypes = {
    kind: PropTypes.oneOf(Object.keys(noteMessages)).isRequired,
    tone: PropTypes.oneOf(['warning', 'problem']),
    values: PropTypes.objectOf(PropTypes.any)
};

const Row = ({row, onChoose, onToggle}) => {
    const intl = useIntl();
    const {entry, clash, disabled, how, locked, newName, notes, ticked} = row;
    const name = readable(entry.proccode);
    const handleToggle = useCallback(() => onToggle(row), [onToggle, row]);
    const handleChoose = useCallback(event => onChoose(entry.id, event.target.value), [onChoose, entry.id]);
    return (
        <li
            className={classNames(styles.row, {[styles.rowDisabled]: disabled})}
            data-testid="my-block-row"
        >
            <div className={styles.rowHead}>
                <label className={styles.pick}>
                    <input
                        aria-label={name}
                        checked={ticked}
                        disabled={disabled || locked}
                        type="checkbox"
                        onChange={handleToggle}
                    />
                    <MyBlockShape parts={entry.parts} />
                </label>
                {clash && (
                    <span className={styles.clash}>
                        <span className={styles.badge}>
                            <FormattedMessage
                                defaultMessage="Already here"
                                description="Beside a My Block of an archive: the sprite has one with the same name"
                                id="gui.makerblocks.myBlocks.alreadyHere"
                            />
                        </span>
                        {!disabled && (
                            <select
                                aria-label={name}
                                className={styles.select}
                                value={how}
                                onChange={handleChoose}
                            >
                                <option value="keep">{intl.formatMessage(messages.keep)}</option>
                                <option value="replace">{intl.formatMessage(messages.replace)}</option>
                                <option value="rename">{intl.formatMessage(messages.rename, {name: newName})}</option>
                            </select>
                        )}
                    </span>
                )}
            </div>
            {(notes.length > 0 || (newName && !clash)) && (
                <ul className={styles.notes}>
                    {newName && !clash && (
                        <Note
                            kind="newName"
                            values={{name: newName}}
                        />
                    )}
                    {notes.map((note, i) => (
                        <Note
                            key={i}
                            {...note}
                        />
                    ))}
                </ul>
            )}
        </li>
    );
};

Row.propTypes = {
    onChoose: PropTypes.func,
    onToggle: PropTypes.func.isRequired,
    row: PropTypes.shape({
        clash: PropTypes.bool,
        disabled: PropTypes.bool,
        entry: PropTypes.shape({
            id: PropTypes.string,
            parts: PropTypes.arrayOf(PropTypes.object),
            proccode: PropTypes.string
        }),
        how: PropTypes.string,
        locked: PropTypes.bool,
        newName: PropTypes.string,
        notes: PropTypes.arrayOf(PropTypes.object),
        ticked: PropTypes.bool
    }).isRequired
};

const MyBlockList = ({all, canChooseAll, rows, onChoose, onToggle, onToggleAll}) => {
    const sprites = Array.from(new Set(rows.map(({entry}) => entry.sourceId)));
    const isMixed = rows.some(({ticked}) => ticked) && rows.some(({disabled, ticked}) => !disabled && !ticked);
    const showMixed = useCallback(input => {
        if (input) input.indeterminate = isMixed;
    }, [isMixed]);
    return (
        <div
            className={styles.list}
            data-testid="my-block-list"
        >
            <label className={styles.all}>
                <input
                    checked={all}
                    disabled={!canChooseAll}
                    ref={showMixed}
                    type="checkbox"
                    onChange={onToggleAll}
                />
                <FormattedMessage
                    defaultMessage="Select all"
                    description="Ticks all My Blocks of the list that can be taken without a question"
                    id="gui.makerblocks.myBlocks.selectAll"
                />
            </label>
            {sprites.map(sourceId => {
                const own = rows.filter(({entry}) => entry.sourceId === sourceId);
                const {isStage, sprite} = own[0].entry;
                return (
                    <section
                        aria-label={sprite}
                        className={styles.sprite}
                        key={sourceId}
                    >
                        <h3 className={styles.spriteName}>
                            {isStage ? (
                                <FormattedMessage
                                    defaultMessage="Stage"
                                    description="Heading over the My Blocks that belong to the stage"
                                    id="gui.makerblocks.myBlocks.stage"
                                />
                            ) : sprite}
                        </h3>
                        <ul className={styles.rows}>
                            {own.map(row => (
                                <Row
                                    key={row.entry.id}
                                    row={row}
                                    onChoose={onChoose}
                                    onToggle={onToggle}
                                />
                            ))}
                        </ul>
                    </section>
                );
            })}
        </div>
    );
};

MyBlockList.propTypes = {
    all: PropTypes.bool,
    canChooseAll: PropTypes.bool,
    onChoose: PropTypes.func,
    onToggle: PropTypes.func.isRequired,
    onToggleAll: PropTypes.func.isRequired,
    rows: PropTypes.arrayOf(PropTypes.object).isRequired
};

export default MyBlockList;
