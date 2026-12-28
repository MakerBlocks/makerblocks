const OPEN_MODAL = 'scratch-gui/modals/OPEN_MODAL';
const CLOSE_MODAL = 'scratch-gui/modals/CLOSE_MODAL';

const MODAL_BACKDROP_LIBRARY = 'backdropLibrary';
const MODAL_COSTUME_LIBRARY = 'costumeLibrary';
const MODAL_DEBUG = 'debugModal';
const MODAL_EXTENSION_LIBRARY = 'extensionLibrary';
const MODAL_LOADING_PROJECT = 'loadingProject';
const MODAL_TELEMETRY = 'telemetryModal';
const MODAL_SOUND_LIBRARY = 'soundLibrary';
const MODAL_SPRITE_LIBRARY = 'spriteLibrary';
const MODAL_SOUND_RECORDER = 'soundRecorder';
const MODAL_CONNECTION = 'connectionModal';
const MODAL_TIPS_LIBRARY = 'tipsLibrary';
// OpenBlock/MakerBlocks hardware modals
const MODAL_UPLOAD_PROGRESS = 'uploadProgress';
const MODAL_DEVICE_LIBRARY = 'deviceLibrary';
const MODAL_FILE_MANAGER = 'fileManager'; // MakerBlocks: files and assets on the board
// MakerBlocks: the archive of My Blocks (docs/design-my-blocks-archive.md)
const MODAL_ADD_MY_BLOCKS = 'addMyBlocks';
const MODAL_EXPORT_MY_BLOCKS = 'exportMyBlocks';

const initialState = {
    [MODAL_BACKDROP_LIBRARY]: false,
    [MODAL_COSTUME_LIBRARY]: false,
    [MODAL_DEBUG]: false,
    [MODAL_EXTENSION_LIBRARY]: false,
    [MODAL_LOADING_PROJECT]: false,
    [MODAL_TELEMETRY]: false,
    [MODAL_SOUND_LIBRARY]: false,
    [MODAL_SPRITE_LIBRARY]: false,
    [MODAL_SOUND_RECORDER]: false,
    [MODAL_CONNECTION]: false,
    [MODAL_TIPS_LIBRARY]: false,
    [MODAL_UPLOAD_PROGRESS]: false,
    [MODAL_DEVICE_LIBRARY]: false,
    [MODAL_FILE_MANAGER]: false,
    [MODAL_ADD_MY_BLOCKS]: false,
    [MODAL_EXPORT_MY_BLOCKS]: false,
    // OpenBlock / MakerBlocks: the install the upload window shows (lib/boards/firmware-install.js), null for a program
    uploadProgressFirmware: null,
    // OpenBlock / MakerBlocks: the MakeCode extension the pack library imports as it opens (`makecodeImport` of
    // lib/wiring/parts-search.js: `{url, repo, commit, licence, name}`)
    extensionLibraryImport: null
};

const reducer = function (state, action) {
    if (typeof state === 'undefined') state = initialState;
    switch (action.type) {
    case OPEN_MODAL:
        return Object.assign({}, state, {
            [action.modal]: true
        }, action.modal === MODAL_UPLOAD_PROGRESS ? {uploadProgressFirmware: action.firmware || null} : {},
        action.modal === MODAL_EXTENSION_LIBRARY ? {extensionLibraryImport: action.importRequest || null} : {});
    case CLOSE_MODAL:
        // The import address goes with the library: a modal state that is set counts as a modal shown.
        return Object.assign({}, state, {
            [action.modal]: false
        }, action.modal === MODAL_EXTENSION_LIBRARY ? {extensionLibraryImport: null} : {});
    default:
        return state;
    }
};
const openModal = function (modal) {
    return {
        type: OPEN_MODAL,
        modal: modal
    };
};
const closeModal = function (modal) {
    return {
        type: CLOSE_MODAL,
        modal: modal
    };
};
const openBackdropLibrary = function () {
    return openModal(MODAL_BACKDROP_LIBRARY);
};
const openCostumeLibrary = function () {
    return openModal(MODAL_COSTUME_LIBRARY);
};
const openDebugModal = function () {
    return openModal(MODAL_DEBUG);
};
/**
 * Open the extension library.
 * @param {?object} [importRequest] - OpenBlock / MakerBlocks: a MakeCode extension the pack library imports as it
 * opens (the parts library's "Import this extension"; `makecodeImport` of lib/wiring/parts-search.js)
 * @returns {object} the action
 */
const openExtensionLibrary = function (importRequest = null) {
    return Object.assign(openModal(MODAL_EXTENSION_LIBRARY), {importRequest});
};
const openLoadingProject = function () {
    return openModal(MODAL_LOADING_PROJECT);
};
const openTelemetryModal = function () {
    return openModal(MODAL_TELEMETRY);
};
const openSoundLibrary = function () {
    return openModal(MODAL_SOUND_LIBRARY);
};
const openSpriteLibrary = function () {
    return openModal(MODAL_SPRITE_LIBRARY);
};
const openSoundRecorder = function () {
    return openModal(MODAL_SOUND_RECORDER);
};
const openConnectionModal = function () {
    return openModal(MODAL_CONNECTION);
};
const openTipsLibrary = function () {
    return openModal(MODAL_TIPS_LIBRARY);
};
/**
 * Open the upload window.
 * @param {?object} [firmware] - OpenBlock / MakerBlocks: a firmware install (`firmwareInstallOf`) instead of a program
 * upload: the window then speaks of the firmware
 * @returns {object} the action
 */
const openUploadProgress = function (firmware = null) {
    return Object.assign(openModal(MODAL_UPLOAD_PROGRESS), {firmware});
};
const openDeviceLibrary = function () {
    return openModal(MODAL_DEVICE_LIBRARY);
};
const closeUploadProgress = function () {
    return closeModal(MODAL_UPLOAD_PROGRESS);
};
const closeDeviceLibrary = function () {
    return closeModal(MODAL_DEVICE_LIBRARY);
};
const openFileManager = function () {
    return openModal(MODAL_FILE_MANAGER);
};
const closeFileManager = function () {
    return closeModal(MODAL_FILE_MANAGER);
};
const closeBackdropLibrary = function () {
    return closeModal(MODAL_BACKDROP_LIBRARY);
};
const closeCostumeLibrary = function () {
    return closeModal(MODAL_COSTUME_LIBRARY);
};
const closeDebugModal = function () {
    return closeModal(MODAL_DEBUG);
};
const closeExtensionLibrary = function () {
    return closeModal(MODAL_EXTENSION_LIBRARY);
};
const closeLoadingProject = function () {
    return closeModal(MODAL_LOADING_PROJECT);
};
const closeTelemetryModal = function () {
    return closeModal(MODAL_TELEMETRY);
};
const closeSpriteLibrary = function () {
    return closeModal(MODAL_SPRITE_LIBRARY);
};
const closeSoundLibrary = function () {
    return closeModal(MODAL_SOUND_LIBRARY);
};
const closeSoundRecorder = function () {
    return closeModal(MODAL_SOUND_RECORDER);
};
const closeTipsLibrary = function () {
    return closeModal(MODAL_TIPS_LIBRARY);
};
const closeConnectionModal = function () {
    return closeModal(MODAL_CONNECTION);
};
const openAddMyBlocks = () => openModal(MODAL_ADD_MY_BLOCKS);
const closeAddMyBlocks = () => closeModal(MODAL_ADD_MY_BLOCKS);
const openExportMyBlocks = () => openModal(MODAL_EXPORT_MY_BLOCKS);
const closeExportMyBlocks = () => closeModal(MODAL_EXPORT_MY_BLOCKS);
export {
    reducer as default,
    initialState as modalsInitialState,
    openBackdropLibrary,
    openCostumeLibrary,
    openDebugModal,
    openExtensionLibrary,
    openLoadingProject,
    openSoundLibrary,
    openSpriteLibrary,
    openSoundRecorder,
    openTelemetryModal,
    openTipsLibrary,
    openConnectionModal,
    closeBackdropLibrary,
    closeCostumeLibrary,
    closeDebugModal,
    closeExtensionLibrary,
    closeLoadingProject,
    closeSpriteLibrary,
    closeSoundLibrary,
    closeSoundRecorder,
    closeTelemetryModal,
    closeTipsLibrary,
    closeConnectionModal,
    openUploadProgress,
    openDeviceLibrary,
    closeUploadProgress,
    closeDeviceLibrary,
    openFileManager,
    closeFileManager,
    openAddMyBlocks,
    closeAddMyBlocks,
    openExportMyBlocks,
    closeExportMyBlocks
};
