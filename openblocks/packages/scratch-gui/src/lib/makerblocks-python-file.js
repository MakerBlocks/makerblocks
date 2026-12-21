/**
 * OpenBlock / MakerBlocks: the File menu's "Load Python code" and "Save Python code" (shown while the code panel
 * shows in upload mode). The code is the code editor's: saving writes it to a `.py` file, loading puts a `.py`
 * file into the editor, unlocked so that it stays (locking makes the code from the blocks again).
 */
import downloadBlob from './download-blob';

/**
 * @param {?string} projectTitle - the project's title
 * @returns {string} the file name for its Python code
 */
const pythonFilename = projectTitle => {
    const title = (projectTitle || '').trim();
    return `${(title || 'main').substring(0, 100)}.py`;
};

/**
 * Download the code as a Python file.
 * @param {string} code - the code editor's code
 * @param {?string} projectTitle - the project's title, for the file name
 */
const savePythonFile = (code, projectTitle) => {
    downloadBlob(pythonFilename(projectTitle), new Blob([code || ''], {type: 'text/x-python'}));
};

/**
 * Ask for a Python file and read it.
 * @param {Document} [doc] - the page
 * @returns {Promise<?string>} its text, null when no file was chosen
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
        file.text().then(resolve, reject);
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
    savePythonFile
};
