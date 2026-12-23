/**
 * OpenBlock / MakerBlocks: the Board settings dialog, opened from the Settings menu while the selected board declares
 * settings (`manifest.settings`, the micro:bit's Bluetooth security). For each setting: what it is, its options,
 * where the value in force came from, a reset to the default, and with Advanced the names and values other systems
 * (CODAL, MakeCode) give the option in force. The values are saved with the project and stored on the board at every
 * upload; a connected board whose firmware cannot take a setting is said so.
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useState} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';

import Modal from '../../containers/modal.jsx';
import {MenuItem} from '../menu/menu.jsx';
import {keepComputerSettings, onOpenBoardSettings, openBoardSettings, useBoardSettings} from '../../lib/board-settings';
import {followBoards} from '../../lib/wifi-boards';
import {translateText} from '../../lib/makerblocks-l10n';

import BoardLink from '../board-link/board-link.jsx';
import {BluetoothTest, WifiTest} from '../connection-test/connection-test.jsx';
import {ChangeFirmwareButtonBase} from '../change-firmware/change-firmware.jsx';
import styles from './board-settings.css';

const messages = defineMessages({
    title: {
        id: 'gui.boardSettings.title',
        defaultMessage: 'Board settings',
        description: 'Title of the dialog with the settings of the selected board (the micro:bit\'s Bluetooth security)'
    }
});

/**
 * Where the value in force came from.
 * @param {object} props - `source`: `{kind, name}`
 * @returns {React.ReactElement} the badge
 */
const SourceBadge = ({source}) => {
    if (source.kind === 'user') {
        return (
            <FormattedMessage
                defaultMessage="Set by you"
                description="Board settings: the value in force is the one the person chose"
                id="gui.boardSettings.sourceUser"
            />
        );
    }
    if (source.kind === 'extension') {
        return (
            <FormattedMessage
                defaultMessage="Set by extension {name}"
                description="Board settings: the value in force is the one an extension of the project needs"
                id="gui.boardSettings.sourceExtension"
                values={{name: source.name}}
            />
        );
    }
    return (
        <FormattedMessage
            defaultMessage="Default"
            description="Board settings: nothing chose a value, the board's default is in force"
            id="gui.boardSettings.sourceDefault"
        />
    );
};

SourceBadge.propTypes = {
    source: PropTypes.shape({kind: PropTypes.string, name: PropTypes.string}).isRequired
};

/**
 * What the dialog says about a setting: extensions that disagree, the person's choice over an extension's, a saved
 * value the board does not know.
 * @param {object} props - `notice` (`boardSettingsView`), `labelOf` (option value -> its label)
 * @returns {React.ReactElement} the sentence
 */
const Notice = ({notice, labelOf}) => {
    const option = labelOf(notice.value);
    if (notice.kind === 'conflict') {
        return (
            <FormattedMessage
                defaultMessage="The extensions {names} ask for different options: {option} is used, the strictest."
                description="Board settings: two extensions of the project need different values of a setting"
                id="gui.boardSettings.conflict"
                values={{names: notice.names.join(', '), option}}
            />
        );
    }
    if (notice.kind === 'overridden') {
        return (
            <FormattedMessage
                defaultMessage="The extension {names} asks for {option}; your choice is used instead."
                description="Board settings: an extension needs another value than the one the person chose"
                id="gui.boardSettings.overridden"
                values={{names: notice.names.join(', '), option}}
            />
        );
    }
    return (
        <FormattedMessage
            defaultMessage="The value {value} is not one of this board's options and is ignored."
            description="Board settings: a value saved in the project or asked by an extension is unknown"
            id="gui.boardSettings.unknownValue"
            values={{value: notice.value}}
        />
    );
};

Notice.propTypes = {
    labelOf: PropTypes.func.isRequired,
    notice: PropTypes.shape({
        kind: PropTypes.string,
        names: PropTypes.arrayOf(PropTypes.string),
        value: PropTypes.string
    }).isRequired
};

/**
 * A text setting's field. What is typed holds at once, so closing the dialog loses nothing.
 * @param {object} props - `label` and `setting` (`value`, `secret`), `onChange(event)`
 * @returns {React.ReactElement} the field
 */
const TextField = ({label, setting, onChange}) => {
    const [shown, setShown] = useState(false);
    const handleShow = useCallback(event => setShown(event.target.checked), []);
    return (
        <div className={styles.textRow}>
            <input
                aria-label={label}
                autoComplete="off"
                className={styles.text}
                data-testid={`board-setting-text-${setting.id}`}
                spellCheck="false"
                type={setting.secret && !shown ? 'password' : 'text'}
                value={setting.value}
                onChange={onChange}
            />
            {setting.secret && (
                <label className={styles.advanced}>
                    <input
                        checked={shown}
                        type="checkbox"
                        onChange={handleShow}
                    />
                    <FormattedMessage
                        defaultMessage="Show"
                        description="Board settings: check box that shows the password as it is typed"
                        id="gui.boardSettings.showSecret"
                    />
                </label>
            )}
        </div>
    );
};
TextField.propTypes = {
    label: PropTypes.string.isRequired,
    onChange: PropTypes.func.isRequired,
    setting: PropTypes.shape({
        id: PropTypes.string,
        secret: PropTypes.bool,
        value: PropTypes.string
    }).isRequired
};

/**
 * One setting: its options, where the value came from, reset, and the raw names with Advanced.
 * @param {object} props - see propTypes
 * @returns {React.ReactElement} the section
 */
const SettingSection = ({advanced, boardName, connected, setting, onChoose, onReset}) => {
    const intl = useIntl();
    const say = useCallback(text => (text ? translateText(text, intl.locale) : text), [intl.locale]);
    const labelOf = useCallback(value => {
        const option = setting.options.find(item => item.value === value);
        return option ? say(option.label) : value;
    }, [setting.options, say]);
    const handleChange = useCallback(event => onChoose(setting.id, event.target.value), [onChoose, setting.id]);
    const handleReset = useCallback(() => onReset(setting.id), [onReset, setting.id]);
    const atDefault = setting.isDefault && setting.source.kind === 'default';
    return (
        <section
            className={styles.setting}
            data-testid={`board-setting-${setting.id}`}
        >
            <div className={styles.settingHead}>
                <div className={styles.settingLabel}>{say(setting.label)}</div>
                <div
                    className={classNames(styles.source, styles[`source-${setting.source.kind}`])}
                    data-testid="board-setting-source"
                >
                    <SourceBadge source={setting.source} />
                </div>
            </div>
            {setting.description && <div className={styles.description}>{say(setting.description)}</div>}
            {setting.firmwareMissing && (
                <div
                    className={styles.firmwareNote}
                    data-testid="board-setting-firmware"
                >
                    <FormattedMessage
                        defaultMessage="The connected {board} cannot use this setting yet: it needs newer {board} firmware. Programs still upload; the setting is stored once the firmware has it." // eslint-disable-line @stylistic/max-len
                        description="Board settings: the connected board's firmware lacks what a setting needs"
                        id="gui.boardSettings.needsFirmware"
                        values={{board: boardName}}
                    />
                </div>
            )}
            {setting.type === 'text' ? (
                <TextField
                    label={say(setting.label)}
                    setting={setting}
                    onChange={handleChange}
                />
            ) : <div
                className={styles.options}
                role="radiogroup"
                aria-label={say(setting.label)}
            >
                {setting.options.map(option => (
                    <label
                        key={option.value}
                        className={classNames(styles.option, {[styles.optionOn]: option.value === setting.value})}
                    >
                        <input
                            checked={option.value === setting.value}
                            className={styles.radio}
                            name={`board-setting-${setting.id}`}
                            type="radio"
                            value={option.value}
                            onChange={handleChange}
                        />
                        <span className={styles.optionText}>
                            <span className={styles.optionLabel}>
                                {say(option.label)}
                                {option.isDefault && (
                                    <span className={styles.defaultMark}>
                                        <FormattedMessage
                                            defaultMessage="(default)"
                                            description="Board settings: marks the option the board uses by default"
                                            id="gui.boardSettings.defaultMark"
                                        />
                                    </span>
                                )}
                            </span>
                            {option.description && (
                                <span className={styles.optionDescription}>{say(option.description)}</span>
                            )}
                        </span>
                    </label>
                ))}
            </div>}
            {setting.notices.map(notice => (
                <div
                    className={styles.notice}
                    data-testid="board-setting-notice"
                    key={`${notice.kind}-${notice.value}-${notice.names.join()}`}
                >
                    <Notice
                        labelOf={labelOf}
                        notice={notice}
                    />
                </div>
            ))}
            <div className={styles.settingFoot}>
                <span className={styles.applied}>
                    {setting.scope === 'computer' ? (
                        <FormattedMessage
                            defaultMessage="Kept in this browser for all your projects, never in a project; stored on the {board} each time you upload." // eslint-disable-line @stylistic/max-len
                            description="Board settings: where a setting of the person's own computer is kept (the Wi-Fi network)" // eslint-disable-line @stylistic/max-len
                            id="gui.boardSettings.appliedComputer"
                            values={{board: boardName}}
                        />
                    ) : null}
                    {setting.scope === 'computer' ? null : connected ? (
                        <FormattedMessage
                            defaultMessage="Stored on the {board} at the next upload."
                            description="Board settings: when the value reaches the connected board"
                            id="gui.boardSettings.appliedConnected"
                            values={{board: boardName}}
                        />
                    ) : (
                        <FormattedMessage
                            defaultMessage="Saved with the project; stored on the {board} each time you upload."
                            description="Board settings: when the value reaches the board, with no board connected"
                            id="gui.boardSettings.appliedOffline"
                            values={{board: boardName}}
                        />
                    )}
                </span>
                <button
                    className={styles.reset}
                    data-testid="board-setting-reset"
                    disabled={atDefault}
                    onClick={handleReset}
                >
                    <FormattedMessage
                        defaultMessage="Reset to default"
                        description="Board settings: button that puts a setting back to the board's default"
                        id="gui.boardSettings.reset"
                    />
                </button>
            </div>
            {advanced && (
                <table
                    className={styles.raw}
                    data-testid="board-setting-raw"
                >
                    <thead>
                        <tr>
                            <th>
                                <FormattedMessage
                                    defaultMessage="System"
                                    description="Board settings, Advanced: column of the system a name belongs to (CODAL, MakeCode)" // eslint-disable-line @stylistic/max-len
                                    id="gui.boardSettings.rawSystem"
                                />
                            </th>
                            <th>
                                <FormattedMessage
                                    defaultMessage="Name"
                                    description="Board settings, Advanced: column of the setting's name in that system"
                                    id="gui.boardSettings.rawName"
                                />
                            </th>
                            <th>
                                <FormattedMessage
                                    defaultMessage="Value"
                                    description="Board settings, Advanced: column of the value for the option in force"
                                    id="gui.boardSettings.rawValue"
                                />
                            </th>
                        </tr>
                    </thead>
                    <tbody>
                        {setting.raw.map(raw => (
                            <tr key={`${raw.system} ${raw.name}`}>
                                <td>{raw.system}</td>
                                <td><code>{raw.name}</code></td>
                                <td><code>{raw.value === null ? 'null' : String(raw.value)}</code></td>
                            </tr>
                        ))}
                    </tbody>
                </table>
            )}
        </section>
    );
};

SettingSection.propTypes = {
    advanced: PropTypes.bool,
    boardName: PropTypes.string.isRequired,
    connected: PropTypes.bool,
    onChoose: PropTypes.func.isRequired,
    onReset: PropTypes.func.isRequired,
    setting: PropTypes.shape({
        id: PropTypes.string,
        type: PropTypes.string,
        scope: PropTypes.string,
        secret: PropTypes.bool,
        label: PropTypes.string,
        description: PropTypes.string,
        value: PropTypes.string,
        isDefault: PropTypes.bool,
        source: PropTypes.shape({kind: PropTypes.string, name: PropTypes.string}),
        options: PropTypes.arrayOf(PropTypes.object),
        raw: PropTypes.arrayOf(PropTypes.object),
        firmwareMissing: PropTypes.bool,
        notices: PropTypes.arrayOf(PropTypes.object)
    }).isRequired
};

/**
 * The dialog's content for a board's settings (`boardSettingsView`).
 * @param {object} props - see propTypes
 * @returns {React.ReactElement} the body
 */
const BoardSettingsPanel = ({firmware, tests, view, onChoose, onClose, onReset}) => {
    const [advanced, setAdvanced] = useState(false);
    const handleAdvanced = useCallback(event => setAdvanced(event.target.checked), []);
    return (
        <div
            className={styles.body}
            data-testid="board-settings"
        >
            <div className={styles.intro}>
                <FormattedMessage
                    defaultMessage="Settings of the {board} for this project."
                    description="Board settings: first line of the dialog"
                    id="gui.boardSettings.intro"
                    values={{board: <b>{view.boardName}</b>}}
                />
            </div>
            {firmware}
            {view.settings.map(setting => (
                <React.Fragment key={setting.id}>
                    <SettingSection
                        advanced={advanced}
                        boardName={view.boardName}
                        connected={view.connected}
                        setting={setting}
                        onChoose={onChoose}
                        onReset={onReset}
                    />
                    {tests ? tests[setting.id] : null}
                </React.Fragment>
            ))}
            {view.reach && (
                <section
                    className={styles.setting}
                    data-testid="board-settings-reach"
                >
                    <div className={styles.settingLabel}>
                        <FormattedMessage
                            defaultMessage="Where to find this board"
                            description="Board settings: heading over the board's Wi-Fi and Bluetooth names and code"
                            id="gui.boardSettings.reach"
                        />
                    </div>
                    <BoardLink reach={view.reach} />
                </section>
            )}
            <div className={styles.buttons}>
                <label className={styles.advanced}>
                    <input
                        checked={advanced}
                        data-testid="board-settings-advanced"
                        type="checkbox"
                        onChange={handleAdvanced}
                    />
                    <FormattedMessage
                        defaultMessage="Advanced: show the names and values behind each choice"
                        description="Board settings: check box that shows the raw names and values (CODAL, MakeCode)"
                        id="gui.boardSettings.advanced"
                    />
                </label>
                <button
                    className={styles.primary}
                    onClick={onClose}
                >
                    <FormattedMessage
                        defaultMessage="Done"
                        description="Board settings: button that closes the dialog"
                        id="gui.boardSettings.done"
                    />
                </button>
            </div>
        </div>
    );
};

BoardSettingsPanel.propTypes = {
    /** The button that changes the board's firmware type, for a board that has several. */
    firmware: PropTypes.node,
    onChoose: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
    onReset: PropTypes.func.isRequired,
    /** What stands under a setting, by its id: the tests of Wi-Fi and Bluetooth. */
    tests: PropTypes.objectOf(PropTypes.node),
    view: PropTypes.shape({
        boardName: PropTypes.string,
        connected: PropTypes.bool,
        reach: PropTypes.object,
        settings: PropTypes.arrayOf(PropTypes.object)
    }).isRequired
};

/**
 * The tests of programming without the cable: under the Wi-Fi network, and under the Bluetooth setting, while they are
 * on.
 * @param {object} view - `boardSettingsView`
 * @param {object} vm - the VM
 * @returns {object} setting id -> the test
 */
const testsFor = ({deviceId, reach, settings}, vm) => {
    if (!reach) return {};
    const wifi = settings.some(({id}) => id === 'ota-password') ? 'ota-password' : 'ota-wifi';
    return {
        [wifi]: reach.wifi ? (
            <WifiTest
                deviceId={deviceId}
                vm={vm}
            />
        ) : null,
        'ota-bluetooth': reach.bluetooth ? <BluetoothTest vm={vm} /> : null
    };
};

/**
 * The dialog, mounted once in the menu bar and opened from the Settings menu (`BoardSettingsMenuItem`).
 * @param {object} props - `vm`
 * @returns {?React.ReactElement} the dialog while open
 */
const BoardSettings = ({vm}) => {
    const intl = useIntl();
    const [open, setOpen] = useState(false);
    useEffect(() => onOpenBoardSettings(() => setOpen(true)), []);
    // The dialog is mounted with the editor: what this browser keeps for its boards starts and ends with it
    useEffect(() => (vm && vm.setComputerSettings ? keepComputerSettings(vm) : void 0), [vm]);
    useEffect(() => (vm && vm.runtime && vm.runtime.on ? followBoards(vm) : void 0), [vm]);
    const view = useBoardSettings(vm, open);
    const handleClose = useCallback(() => setOpen(false), []);
    const handleChoose = useCallback((id, value) => vm.setBoardSetting(id, value), [vm]);
    const handleReset = useCallback(id => vm.resetBoardSetting(id), [vm]);
    if (!open || !view) return null;
    return (
        <Modal
            className={styles.modalContent}
            contentLabel={intl.formatMessage(messages.title)}
            id="makerblocksBoardSettings"
            onRequestClose={handleClose}
        >
            <BoardSettingsPanel
                firmware={(
                    <ChangeFirmwareButtonBase
                        deviceId={view.deviceId}
                        vm={vm}
                        onOpen={handleClose}
                    />
                )}
                tests={testsFor(view, vm)}
                view={view}
                onChoose={handleChoose}
                onClose={handleClose}
                onReset={handleReset}
            />
        </Modal>
    );
};

BoardSettings.propTypes = {
    vm: PropTypes.shape({
        on: PropTypes.func,
        boardSettings: PropTypes.func,
        resetBoardSetting: PropTypes.func,
        runtime: PropTypes.shape({on: PropTypes.func}),
        setBoardSetting: PropTypes.func,
        setComputerSettings: PropTypes.func
    })
};

/**
 * The Settings menu's "Board settings…" item.
 * @param {object} props - `onClose`: closes the menu once the dialog opens
 * @returns {React.ReactElement} the item
 */
const BoardSettingsMenuItem = ({onClose}) => {
    const handleClick = useCallback(() => {
        openBoardSettings();
        if (onClose) onClose();
    }, [onClose]);
    return (
        <MenuItem
            data-testid="board-settings-item"
            onClick={handleClick}
        >
            <FormattedMessage
                defaultMessage="Board settings…"
                description="Settings menu item opening the settings of the selected board (the micro:bit's Bluetooth security)" // eslint-disable-line @stylistic/max-len
                id="gui.boardSettings.menuItem"
            />
        </MenuItem>
    );
};

BoardSettingsMenuItem.propTypes = {
    onClose: PropTypes.func
};

export {BoardSettings as default, BoardSettingsMenuItem, BoardSettingsPanel};
