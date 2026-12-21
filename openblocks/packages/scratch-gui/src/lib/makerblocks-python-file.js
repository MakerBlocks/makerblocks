/**
 * OpenBlock / MakerBlocks: the File menu's "Load Python code" and "Save Python code" (shown while the code panel
 * shows in upload mode). The code is the code editor's: saving writes it to a `.py` file, loading puts a `.py`
 * file into the editor, unlocked so that it stays (locking makes the code from the blocks again). Saving asks for
 * the file's name, offering the last name used (saved or loaded) in this page, else one from the project's title.
 */
import {saveFileAs} from './makerblocks-save-as';

/** The name of the Python file last saved or loaded, offered at the next save. */
let lastPythonName = null;

/**
 * @param {?string} projectTitle - the project's title
 * @returns {string} the file name for its Python code
 */
const pythonFilename = projectTitle => {
    const title = (projectTitle || '').trim();
    return `${(title || 'main').substring(0, 100)}.py`;
};

/**
 * @param {?string} projectTitle - the project's title
 * @returns {string} the name offered when saving the Python code
 */
const suggestedPythonName = projectTitle => lastPythonName || pythonFilename(projectTitle);

/**
 * Remember the name of a Python file put into the editor, to offer it at the next save.
 * @param {?string} name - the file's name (null forgets it)
 */
const rememberPythonName = name => {
    lastPythonName = name || null;
};

/**
 * Save the code as a Python file, asking for its name.
 * @param {string} code - the code editor's code
 * @param {?string} projectTitle - the project's title, for the name offered the first time
 * @param {{promptMessage: string, description: string}} text - the question and the file type, translated
 * @param {object} [env] - the window (tests give their own)
 * @returns {Promise<?string>} the name saved under, null when cancelled
 */
const savePythonFile = (code, projectTitle, text, env) => saveFileAs({
    suggestedName: suggestedPythonName(projectTitle),
    fallbackName: 'main',
    extension: '.py',
    mimeType: 'text/x-python',
    description: text.description,
    promptMessage: text.promptMessage,
    content: () => new Blob([code || ''], {type: 'text/x-python'})
}, env).then(name => {
    if (name) lastPythonName = name;
    return name;
});

/**
 * Ask for a Python file and read it.
 * @param {Document} [doc] - the page
 * @returns {Promise<?{name: string, code: string}>} its name and text, null when no file was chosen
 */
const choosePythonFile = (doc = document) => new Promise((resolve, reject) => {
    const input = doc.createElement('input');
    input.type = 'file';
    input.accept = '.py,text/x-python,text/plain';
    input.setAttribute('data-testid', 'python-file-input');
    input.style.display = 'none';
    input.addEventListener('change', () => {
        const file = input.files && input.files[0];
        input.remove();
        if (!file) {
            resolve(null);
            return;
        }
        file.text().then(code => resolve({name: file.name, code}), reject);
    });
    input.addEventListener('cancel', () => {
        input.remove();
        resolve(null);
    });
    doc.body.appendChild(input);
    input.click();
});

export {
    choosePythonFile,
    pythonFilename,
    rememberPythonName,
    savePythonFile,
    suggestedPythonName
};
