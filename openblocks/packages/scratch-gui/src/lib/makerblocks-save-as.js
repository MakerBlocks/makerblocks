/**
 * OpenBlock / MakerBlocks: saving a file to the computer asks for its name. Where the browser has a save dialog
 * (`showSaveFilePicker`: Chrome, Edge) it opens on the suggested name and the folder is chosen there too; elsewhere
 * (Firefox, Safari, or a page the dialog is refused to) a prompt asks for the name and the file is downloaded under
 * it. The content is made only once the name is chosen, so the dialog opens straight from the click.
 */
import downloadBlob from './download-blob';

/** Characters no file name may hold on Windows, macOS or Linux, and control characters. */
const UNSAFE = /[\\/:*?"<>|\u0000-\u001f]/g; // eslint-disable-line no-control-regex

/**
 * @param {string} name - a file name, with or without the extension
 * @param {string} extension - the extension, with its dot (`.sb3`)
 * @returns {string} the name without that extension
 */
const withoutExtension = (name, extension) => (
    name.toLowerCase().endsWith(extension.toLowerCase()) ? name.slice(0, -extension.length) : name
);

/**
 * A name typed by a person, made safe as a file name with the extension.
 * @param {?string} name - what was typed (or suggested), with or without the extension
 * @param {string} extension - the extension, with its dot
 * @returns {?string} the file name, null when nothing is left of the name
 */
const fileNameFor = (name, extension) => {
    const base = withoutExtension(String(name || '').replace(UNSAFE, '_')
        .trim(), extension).trim();
    return base ? `${base.substring(0, 100)}${extension}` : null;
};

/**
 * Ask for the file's name, then save it.
 * @param {object} options - the file
 * @param {string} options.suggestedName - the name offered, with or without the extension
 * @param {string} options.fallbackName - offered when the suggested name is empty (without the extension)
 * @param {string} options.extension - the extension, with its dot (`.sb3`, `.py`)
 * @param {string} options.mimeType - its MIME type, for the save dialog's file type
 * @param {string} options.description - the file type's name in the save dialog
 * @param {string} options.promptMessage - the question asked where there is no save dialog
 * @param {function(): (Blob|Promise<Blob>)} options.content - makes the file's content
 * @param {object} [env] - the window (tests give their own)
 * @returns {Promise<?string>} the name it was saved under, null when the person cancelled
 */
const saveFileAs = async (options, env = window) => {
    const {extension} = options;
    const suggested = fileNameFor(options.suggestedName, extension) || `${options.fallbackName}${extension}`;
    if (typeof env.showSaveFilePicker === 'function') {
        let handle = null;
        try {
            handle = await env.showSaveFilePicker({
                suggestedName: suggested,
                types: [{description: options.description, accept: {[options.mimeType]: [extension]}}]
            });
        } catch (error) {
            if (error && error.name === 'AbortError') return null;
            // refused (a frame of another origin, a policy): ask with the prompt instead
        }
        if (handle) {
            const content = await options.content();
            const writable = await handle.createWritable();
            await writable.write(content);
            await writable.close();
            return handle.name;
        }
    }
    const answer = env.prompt(options.promptMessage, suggested);
    const name = answer === null ? null : fileNameFor(answer, extension);
    if (!name) return null;
    downloadBlob(name, await options.content());
    return name;
};

export {
    fileNameFor,
    saveFileAs,
    withoutExtension
};
