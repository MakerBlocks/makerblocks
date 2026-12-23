/**
 * OpenBlock / MakerBlocks: the Board settings dialog, opened from the Settings menu while the selected board declares
 * settings (`manifest.settings`, the micro:bit's Bluetooth security). For each setting: what it is, its options,
 * where the value in force came from, a reset to the default, and with Advanced the names and values other systems
 * (CODAL, MakeCode) give the option in force. Nothing changes before the person saves: the project keeps its settings
 * and stores them on the board at every upload; what the board keeps itself (programming without the cable) is written
 * to the connected board at once. A connected board whose firmware cannot take a setting is said so.
 */
import classNames from 'classnames';
import PropTypes from 'prop-types';
import React, {useCallback, useEffect, useRef, useState} from 'react';
import {FormattedMessage, defineMessages, useIntl} from 'react-intl';

import Modal from '../../containers/modal.jsx';
import {MenuItem} from '../menu/menu.jsx';
import {keepComputerSettings, onOpenBoardSettings, openBoardSettings, useBoardSettings} from '../../lib/board-settings';
import {followBoards} from '../../lib/wifi-boards';
import {resumeProgram, scanNetworks} from '../../lib/wifi-networks';
import {translateText} from '../../lib/makerblocks-l10n';

import BoardLink from '../board-link/board-link.jsx';
import {BluetoothTest, WifiTest} from '../connection-test/connection-test.jsx';
import {ChangeFirmwareButtonBase} from '../change-firmware/change-firmware.jsx';
import NetworkPicker from '../network-picker/network-picker.jsx';
import styles from './board-settings.css';

const messages = defineMessages({
    title: {
        id: 'gui.boardSettings.title',
        defaultMessage: 'Board settings',
        description: 'Title of the dialog with the settings of the selected board (the micro:bit\'s Bluetooth security)'
    },
    onBoard: {
        id: 'gui.boardSettings.passwordOnBoard',
        defaultMessage: 'As it is on the board',
        description: 'Board settings: in the empty password field, when only the board knows the password'
    }
});

/**
 * Where the value in force came from.
 * @param {object} props - `source`: `{kind, name}`; `changed`: it is not saved yet
 * @returns {React.ReactElement} the badge
 */
const SourceBadge = ({changed, source}) => {
    if (changed) {
        return (
            <FormattedMessage
                defaultMessage="Not saved yet"
                description="Board settings: the person changed this setting and has not saved it"
                id="gui.boardSettings.sourceDraft"
            />
        );
    }
    if (source.kind === 'board') {
        return (
            <FormattedMessage
                defaultMessage="On the board now"
                description="Board settings: the value in force is the one the connected board has"
                id="gui.boardSettings.sourceBoard"
            />
        );
    }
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
    changed: PropTypes.bool,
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
 * A text setting's field.
 * @param {object} props - `label` and `setting` (`value`, `secret`), `onBoard`: whether the connected board has a value
 * that this browser does not know, `onChange(event)`; `scan` and `onPick(value)` for a network the board can look for
 * @returns {React.ReactElement} the field
 */
const TextField = ({label, onBoard, scan, setting, onChange, onPick}) => {
    const intl = useIntl();
    const [shown, setShown] = useState(false);
    const handleShow = useCallback(event => setShown(event.target.checked), []);
    const input = (
        <input
            aria-label={label}
            autoComplete="off"
            className={styles.text}
            data-testid={`board-setting-text-${setting.id}`}
            disabled={setting.locked}
            placeholder={onBoard && !setting.known ? intl.formatMessage(messages.onBoard) : null}
            spellCheck="false"
            type={setting.secret && !shown ? 'password' : 'text'}
            value={setting.value}
            onChange={onChange}
        />
    );
    return (
        <div className={styles.textRow}>
            {scan && setting.scans ? (
                <NetworkPicker
                    label={label}
                    scan={scan}
                    value={setting.value}
                    onChoose={onPick}
                >
                    {input}
                </NetworkPicker>
            ) : input}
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
    onBoard: PropTypes.bool,
    onChange: PropTypes.func.isRequired,
    onPick: PropTypes.func.isRequired,
    scan: PropTypes.func,
    setting: PropTypes.shape({
        id: PropTypes.string,
        known: PropTypes.bool,
        locked: PropTypes.bool,
        scans: PropTypes.bool,
        secret: PropTypes.bool,
        value: PropTypes.string
    }).isRequired
};

/**
 * Where a setting is kept and when it reaches the board.
 * @param {object} props - `boardName`, `connected` and the `setting`
 * @returns {React.ReactElement} the sentence
 */
const Applied = ({boardName, connected, setting}) => {
    const values = {board: boardName};
    if (setting.scope === 'board') {
        return setting.known || connected ? (
            <FormattedMessage
                defaultMessage="Kept on the {board} itself, for every project."
                description="Board settings: where a setting of the board's own is kept (programming over Wi-Fi)"
                id="gui.boardSettings.appliedBoard"
                values={values}
            />
        ) : (
            <FormattedMessage
                defaultMessage="Connect the {board} to see and change this: the board keeps it itself."
                description="Board settings: a setting of the board's own cannot be shown without the board"
                id="gui.boardSettings.appliedUnknown"
                values={values}
            />
        );
    }
    if (setting.locked) {
        return (
            <FormattedMessage
                defaultMessage="You are connected over this network. Connect the {board} with the USB cable to change it." // eslint-disable-line @stylistic/max-len
                description="Board settings: the Wi-Fi network and its password cannot be changed over Wi-Fi"
                id="gui.boardSettings.appliedLocked"
                values={values}
            />
        );
    }
    if (setting.scope === 'computer') {
        return (
            <FormattedMessage
                defaultMessage="Kept in this browser for your next boards, never in a project."
                description="Board settings: where a setting of the person's own computer is kept (the Wi-Fi network)"
                id="gui.boardSettings.appliedComputer"
            />
        );
    }
    return connected ? (
        <FormattedMessage
            defaultMessage="Stored on the {board} at the next upload."
            description="Board settings: when the value reaches the connected board"
            id="gui.boardSettings.appliedConnected"
            values={values}
        />
    ) : (
        <FormattedMessage
            defaultMessage="Saved with the project; stored on the {board} each time you upload."
            description="Board settings: when the value reaches the board, with no board connected"
            id="gui.boardSettings.appliedOffline"
            values={values}
        />
    );
};
Applied.propTypes = {
    boardName: PropTypes.string.isRequired,
    connected: PropTypes.bool,
    setting: PropTypes.shape({known: PropTypes.bool, locked: PropTypes.bool, scope: PropTypes.string}).isRequired
};

/**
 * Something to do with a setting beside choosing (make a new code). It is a choice as well until it is saved.
 * @param {object} props - `button`: `{value, label, description, chosen}` in the app's language; `onClick`
 * @returns {React.ReactElement} the button, and once it is pressed what saving does
 */
const SettingButton = ({button, onClick}) => (
    <div className={styles.action}>
        <button
            aria-pressed={button.chosen}
            className={classNames(styles.reset, {[styles.resetOn]: button.chosen})}
            data-testid="board-setting-button"
            onClick={onClick}
        >
            {button.label}
        </button>
        {button.chosen ? <span className={styles.applied}>{button.description}</span> : null}
    </div>
);
SettingButton.propTypes = {
    button: PropTypes.shape({
        chosen: PropTypes.bool,
        description: PropTypes.string,
        label: PropTypes.string
    }).isRequired,
    onClick: PropTypes.func.isRequired
};

/**
 * One setting: its options, where the value came from, reset, and the raw names with Advanced.
 * @param {object} props - see propTypes
 * @returns {React.ReactElement} the section
 */
const SettingSection = ({advanced, boardName, connected, scan, setting, onChoose, onReset}) => {
    const intl = useIntl();
    const say = useCallback(text => (text ? translateText(text, intl.locale) : text), [intl.locale]);
    const labelOf = useCallback(value => {
        const option = setting.options.find(item => item.value === value);
        return option ? say(option.label) : value;
    }, [setting.options, say]);
    const handleChange = useCallback(event => onChoose(setting.id, event.target.value), [onChoose, setting.id]);
    const handlePick = useCallback(value => onChoose(setting.id, value), [onChoose, setting.id]);
    const handleReset = useCallback(() => onReset(setting.id), [onReset, setting.id]);
    const {button} = setting;
    // pressed again it is taken back
    const handleButton = useCallback(() => onChoose(setting.id, button.chosen ? setting.value : button.value),
        [button, onChoose, setting.id, setting.value]);
    const atDefault = setting.isDefault && setting.source.kind === 'default';
    // a setting the board keeps cannot be chosen while nobody knows what the board has
    const locked = setting.scope === 'board' && !setting.known;
    const badge = setting.changed || !setting.scope || setting.source.kind === 'board';
    return (
        <section
            className={styles.setting}
            data-testid={`board-setting-${setting.id}`}
        >
            <div className={styles.settingHead}>
                <div className={styles.settingLabel}>{say(setting.label)}</div>
                {badge ? (
                    <div
                        className={classNames(styles.source,
                            styles[`source-${setting.changed ? 'draft' : setting.source.kind}`])}
                        data-testid="board-setting-source"
                    >
                        <SourceBadge
                            changed={setting.changed}
                            source={setting.source}
                        />
                    </div>
                ) : null}
            </div>
            {setting.description && <div className={styles.description}>{say(setting.description)}</div>}
            {setting.firmwareMissing && (
                <div
                    className={styles.firmwareNote}
                    data-testid="board-setting-firmware"
                >
                    {setting.scope ? (
                        <FormattedMessage
                            defaultMessage="The connected {board} cannot do this yet: install newer {board} firmware first." // eslint-disable-line @stylistic/max-len
                            description="Board settings: the connected board's firmware is too old for programming without the cable" // eslint-disable-line @stylistic/max-len
                            id="gui.boardSettings.needsFirmwareFirst"
                            values={{board: boardName}}
                        />
                    ) : (
                        <FormattedMessage
                            defaultMessage="The connected {board} cannot use this setting yet: it needs newer {board} firmware. Programs still upload; the setting is stored once the firmware has it." // eslint-disable-line @stylistic/max-len
                            description="Board settings: the connected board's firmware lacks what a setting needs"
                            id="gui.boardSettings.needsFirmware"
                            values={{board: boardName}}
                        />
                    )}
                </div>
            )}
            {setting.type === 'text' ? (
                <TextField
                    label={say(setting.label)}
                    scan={scan}
                    setting={setting}
                    onBoard={connected}
                    onChange={handleChange}
                    onPick={handlePick}
                />
            ) : <div
                className={styles.options}
                role="radiogroup"
                aria-label={say(setting.label)}
            >
                {setting.options.map(option => (
                    <label
                        key={option.value}
                        className={classNames(styles.option, {
                            [styles.optionOn]: !locked && option.value === setting.value,
                            [styles.optionLocked]: locked
                        })}
                    >
                        <input
                            checked={!locked && option.value === setting.value}
                            className={styles.radio}
                            disabled={locked}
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
            {button ? (
                <SettingButton
                    button={{chosen: button.chosen, description: say(button.description), label: say(button.label)}}
                    onClick={handleButton}
                />
            ) : null}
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
                    <Applied
                        boardName={boardName}
                        connected={connected}
                        setting={setting}
                    />
                </span>
                {setting.scope ? null : (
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
                )}
            </div>
            {advanced && setting.raw.length > 0 && (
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
    scan: PropTypes.func,
    setting: PropTypes.shape({
        id: PropTypes.string,
        type: PropTypes.string,
        scope: PropTypes.string,
        secret: PropTypes.bool,
        label: PropTypes.string,
        description: PropTypes.string,
        value: PropTypes.string,
        known: PropTypes.bool,
        changed: PropTypes.bool,
        button: PropTypes.shape({
            chosen: PropTypes.bool, description: PropTypes.string, label: PropTypes.string, value: PropTypes.string
        }),
        isDefault: PropTypes.bool,
        source: PropTypes.shape({kind: PropTypes.string, name: PropTypes.string}),
        options: PropTypes.arrayOf(PropTypes.object),
        raw: PropTypes.arrayOf(PropTypes.object),
        firmwareMissing: PropTypes.bool,
        notices: PropTypes.arrayOf(PropTypes.object)
    }).isRequired
};

const SAVING_SHAPE = PropTypes.shape({
    detail: PropTypes.string,
    kind: PropTypes.string,
    onBoard: PropTypes.bool,
    running: PropTypes.bool,
    setting: PropTypes.string,
    stored: PropTypes.bool
});

const CUTS = {
    wifi: values => (
        <FormattedMessage
            defaultMessage="You are connected over Wi-Fi: once this is saved the connection ends. Then connect the {board} with the USB cable, or over Bluetooth if it has it." // eslint-disable-line @stylistic/max-len
            description="Board settings, beside Save: Wi-Fi is switched off on a board that is connected over Wi-Fi"
            id="gui.boardSettings.cutsWifi"
            values={values}
        />
    ),
    bluetooth: values => (
        <FormattedMessage
            defaultMessage="You are connected over Bluetooth: once this is saved the connection ends. Then connect the {board} with the USB cable or over Wi-Fi." // eslint-disable-line @stylistic/max-len
            description="Board settings, beside Save: Bluetooth is switched off on a board that is connected over Bluetooth" // eslint-disable-line @stylistic/max-len
            id="gui.boardSettings.cutsBluetooth"
            values={values}
        />
    )
};

/**
 * What saving does, or how it went: the line over the dialog's buttons.
 * @param {object} props - `view` (`boardSettingsView`), `saving` (see `BoardSettings`)
 * @returns {?React.ReactElement} the line, or null when there is nothing to say
 */
const SaveNote = ({saving, view}) => {
    const {locale} = useIntl();
    const values = {board: view.boardName};
    if (saving && saving.running) {
        return saving.onBoard ? (
            <FormattedMessage
                defaultMessage="Saving on the {board}…"
                description="Board settings: the settings are being written to the board"
                id="gui.boardSettings.saving"
                values={values}
            />
        ) : null;
    }
    if (saving && !saving.stored) {
        const setting = view.settings.find(({id}) => id === saving.setting);
        const label = setting ? translateText(setting.label, locale) : '';
        return saving.kind === 'firmware' ? (
            <FormattedMessage
                defaultMessage="“{setting}” was not saved: the {board} needs newer firmware for it."
                description="Board settings: the board's firmware does not know the setting"
                id="gui.boardSettings.notSavedFirmware"
                values={{board: view.boardName, setting: label}}
            />
        ) : (
            <FormattedMessage
                defaultMessage="Not saved: {detail}"
                description="Board settings: writing the settings to the board failed; {detail} is the technical reason"
                id="gui.boardSettings.notSaved"
                values={{detail: saving.detail}}
            />
        );
    }
    if (view.noNetwork) {
        return (
            <FormattedMessage
                defaultMessage="Fill in the name of your Wi-Fi network first."
                description="Beside the disabled button of the Wi-Fi test"
                id="gui.connectionTest.wifi.noNetwork"
            />
        );
    }
    if (view.cuts) return CUTS[view.cuts](values);
    if (view.onBoard) {
        return (
            <FormattedMessage
                defaultMessage="Saving restarts the {board} and its program."
                description="Board settings, beside Save: what saving does to the connected board"
                id="gui.boardSettings.restarts"
                values={values}
            />
        );
    }
    return saving && saving.onBoard ? (
        <FormattedMessage
            defaultMessage="Saved on the {board}. It restarts with its program."
            description="Board settings: the settings are on the board"
            id="gui.boardSettings.saved"
            values={values}
        />
    ) : null;
};
SaveNote.propTypes = {
    saving: SAVING_SHAPE,
    view: PropTypes.shape({
        boardName: PropTypes.string,
        cuts: PropTypes.string,
        noNetwork: PropTypes.bool,
        onBoard: PropTypes.bool,
        settings: PropTypes.arrayOf(PropTypes.object)
    }).isRequired
};

/**
 * The foot of the dialog: Close while nothing is changed, else Cancel and Save.
 * @param {object} props - see propTypes
 * @returns {React.ReactElement} the foot, always in sight
 */
const SaveBar = ({advanced, saving, view, onAdvanced, onClose, onSave}) => {
    const dirty = Object.keys(view.changed).length > 0;
    const running = Boolean(saving && saving.running);
    return (
        <div className={styles.foot}>
            <div
                className={classNames(styles.saveNote, {
                    [styles.saveNoteWarning]: !running && ((saving && !saving.stored) || view.cuts || view.noNetwork)
                })}
                data-testid="board-settings-note"
                role="status"
            >
                <SaveNote
                    saving={saving}
                    view={view}
                />
            </div>
            <div className={styles.buttons}>
                <label className={styles.advanced}>
                    <input
                        checked={advanced}
                        data-testid="board-settings-advanced"
                        type="checkbox"
                        onChange={onAdvanced}
                    />
                    <FormattedMessage
                        defaultMessage="Advanced: show the names and values behind each choice"
                        description="Board settings: check box that shows the raw names and values (CODAL, MakeCode)"
                        id="gui.boardSettings.advanced"
                    />
                </label>
                {dirty || running ? (
                    <React.Fragment>
                        <button
                            className={styles.secondary}
                            data-testid="board-settings-cancel"
                            disabled={running}
                            onClick={onClose}
                        >
                            <FormattedMessage
                                defaultMessage="Cancel"
                                description="Board settings: button that closes the dialog without saving the changes"
                                id="gui.boardSettings.cancel"
                            />
                        </button>
                        <button
                            className={styles.primary}
                            data-testid="board-settings-save"
                            disabled={running || view.noNetwork}
                            onClick={onSave}
                        >
                            {view.onBoard || (running && saving.onBoard) ? (
                                <FormattedMessage
                                    defaultMessage="Save to board"
                                    description="Board settings: button that writes the changes to the connected board"
                                    id="gui.boardSettings.saveToBoard"
                                />
                            ) : (
                                <FormattedMessage
                                    defaultMessage="Save"
                                    description="Board settings: button that saves the changes in the project or browser" // eslint-disable-line @stylistic/max-len
                                    id="gui.boardSettings.save"
                                />
                            )}
                        </button>
                    </React.Fragment>
                ) : (
                    <button
                        className={styles.primary}
                        data-testid="board-settings-close"
                        onClick={onClose}
                    >
                        <FormattedMessage
                            defaultMessage="Close"
                            description="Board settings: button that closes the dialog while nothing is changed"
                            id="gui.boardSettings.close"
                        />
                    </button>
                )}
            </div>
        </div>
    );
};
SaveBar.propTypes = {
    advanced: PropTypes.bool,
    onAdvanced: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
    onSave: PropTypes.func.isRequired,
    saving: SAVING_SHAPE,
    view: PropTypes.shape({
        changed: PropTypes.object,
        cuts: PropTypes.string,
        noNetwork: PropTypes.bool,
        onBoard: PropTypes.bool
    }).isRequired
};

/**
 * The dialog's content for a board's settings (`boardSettingsView`).
 * @param {object} props - see propTypes
 * @returns {React.ReactElement} the body
 */
const BoardSettingsPanel = ({firmware, saving, scan, tests, view, onChoose, onClose, onReset, onSave}) => {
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
                        scan={scan}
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
            <SaveBar
                advanced={advanced}
                saving={saving}
                view={view}
                onAdvanced={handleAdvanced}
                onClose={onClose}
                onSave={onSave}
            />
        </div>
    );
};

BoardSettingsPanel.propTypes = {
    /** The button that changes the board's firmware type, for a board that has several. */
    firmware: PropTypes.node,
    onChoose: PropTypes.func.isRequired,
    onClose: PropTypes.func.isRequired,
    onReset: PropTypes.func.isRequired,
    onSave: PropTypes.func.isRequired,
    saving: SAVING_SHAPE,
    /** Lets the connected board look for Wi-Fi networks. */
    scan: PropTypes.func,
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
const testsFor = ({changed, deviceId, reach, settings}, vm) => {
    if (!reach) return {};
    const wifi = settings.some(({id}) => id === 'ota-password') ? 'ota-password' : 'ota-wifi';
    return {
        [wifi]: reach.wifi ? (
            <WifiTest
                deviceId={deviceId}
                draft={changed}
                vm={vm}
            />
        ) : null,
        'ota-bluetooth': reach.bluetooth ? <BluetoothTest vm={vm} /> : null
    };
};

const NOTHING = {};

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
    const [draft, setDraft] = useState(NOTHING);
    // how the last save went: `running` and `onBoard`, then what `vm.saveBoardSettings` says
    const [saving, setSaving] = useState(null);
    const view = useBoardSettings(vm, open, draft);
    const deviceId = view ? view.deviceId : null;
    const dialog = useRef(0);
    useEffect(() => {
        dialog.current++;
        setDraft(NOTHING);
        setSaving(null);
    }, [open, deviceId]);
    const scan = useCallback(() => scanNetworks(vm, deviceId), [vm, deviceId]);
    // looking for networks and the tests stop the program
    useEffect(() => (open && deviceId ? () => resumeProgram(vm, deviceId) : void 0), [open, vm, deviceId]);
    const handleClose = useCallback(() => setOpen(false), []);
    const running = Boolean(saving && saving.running);
    const choose = useCallback((id, value) => {
        if (running) return;
        setSaving(null);
        setDraft(chosen => Object.assign({}, chosen, {[id]: value}));
    }, [running]);
    const handleReset = useCallback(id => choose(id, null), [choose]);
    const handleSave = useCallback(() => {
        const {changed, onBoard} = view;
        const shown = dialog.current;
        const show = outcome => {
            if (dialog.current !== shown) return; // closed, or another board
            setSaving(outcome);
            if (outcome.stored) setDraft(NOTHING);
        };
        setSaving({running: true, onBoard});
        return vm.saveBoardSettings(changed)
            .then(show, e => show({stored: false, onBoard, detail: (e && e.message) || String(e)}));
    }, [view, vm]);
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
                saving={saving}
                scan={scan}
                tests={testsFor(view, vm)}
                view={view}
                onChoose={choose}
                onClose={handleClose}
                onReset={handleReset}
                onSave={handleSave}
            />
        </Modal>
    );
};

BoardSettings.propTypes = {
    vm: PropTypes.shape({
        on: PropTypes.func,
        boardSettings: PropTypes.func,
        runtime: PropTypes.shape({on: PropTypes.func}),
        saveBoardSettings: PropTypes.func,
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
