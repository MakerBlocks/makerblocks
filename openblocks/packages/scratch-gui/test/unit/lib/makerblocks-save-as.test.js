import downloadBlob from '../../../src/lib/download-blob';
import {fileNameFor, saveFileAs, withoutExtension} from '../../../src/lib/makerblocks-save-as';
import {
    pythonFilename,
    rememberPythonName,
    savePythonFile,
    suggestedPythonName
} from '../../../src/lib/makerblocks-python-file';

jest.mock('../../../src/lib/download-blob', () => jest.fn());

const OPTIONS = {
    suggestedName: 'robot',
    fallbackName: 'project',
    extension: '.sb3',
    mimeType: 'application/x.scratch.sb3',
    description: 'MakerBlocks project',
    promptMessage: 'Save the project as:'
};

/** A browser with a save dialog that answers `name`, recording what was written. */
const withPicker = name => {
    const env = {written: [], asked: null, prompt: jest.fn()};
    env.showSaveFilePicker = jest.fn(options => {
        env.asked = options;
        if (name === null) return Promise.reject(Object.assign(new Error('cancelled'), {name: 'AbortError'}));
        return Promise.resolve({
            name,
            createWritable: () => Promise.resolve({
                write: content => Promise.resolve(env.written.push(content)),
                close: () => Promise.resolve(env.written.push('closed'))
            })
        });
    });
    return env;
};

beforeEach(() => {
    downloadBlob.mockClear();
    rememberPythonName(null);
});

describe('file names (MakerBlocks)', () => {
    test('the extension is added once, unsafe characters replaced, an empty name refused', () => {
        expect(fileNameFor('robot', '.sb3')).toBe('robot.sb3');
        expect(fileNameFor('robot.SB3', '.sb3')).toBe('robot.sb3');
        expect(fileNameFor(' my/robot: v2 ', '.py')).toBe('my_robot_ v2.py');
        expect(fileNameFor('  ', '.py')).toBeNull();
        expect(fileNameFor('.py', '.py')).toBeNull();
        expect(withoutExtension('robot.sb3', '.sb3')).toBe('robot');
    });
});

describe('saving asks for the name', () => {
    test('with a save dialog: it opens on the suggested name, the content is written under the name chosen', async () => {
        const env = withPicker('robot v2.sb3');
        const content = jest.fn(() => 'zip');
        expect(await saveFileAs({...OPTIONS, content}, env)).toBe('robot v2.sb3');
        expect(env.asked).toEqual({
            suggestedName: 'robot.sb3',
            types: [{description: 'MakerBlocks project', accept: {'application/x.scratch.sb3': ['.sb3']}}]
        });
        expect(env.written).toEqual(['zip', 'closed']);
        expect(env.prompt).not.toHaveBeenCalled();
        expect(downloadBlob).not.toHaveBeenCalled();
    });

    test('cancelling the dialog saves nothing and makes no content', async () => {
        const env = withPicker(null);
        const content = jest.fn();
        expect(await saveFileAs({...OPTIONS, content}, env)).toBeNull();
        expect(content).not.toHaveBeenCalled();
        expect(env.prompt).not.toHaveBeenCalled();
    });

    test('without a dialog (or one refused to this page): the prompt asks, the file is downloaded', async () => {
        const env = {prompt: jest.fn(() => 'blink')};
        expect(await saveFileAs({...OPTIONS, suggestedName: '', content: () => 'zip'}, env)).toBe('blink.sb3');
        expect(env.prompt).toHaveBeenCalledWith('Save the project as:', 'project.sb3');
        expect(downloadBlob).toHaveBeenCalledWith('blink.sb3', 'zip');

        const refused = {
            prompt: jest.fn(() => 'robot'),
            showSaveFilePicker: jest.fn(() => Promise.reject(Object.assign(new Error('x'), {name: 'SecurityError'})))
        };
        expect(await saveFileAs({...OPTIONS, content: () => 'zip'}, refused)).toBe('robot.sb3');
        expect(refused.prompt).toHaveBeenCalledWith('Save the project as:', 'robot.sb3');
    });

    test('cancelling the prompt, or an empty name, saves nothing', async () => {
        expect(await saveFileAs({...OPTIONS, content: () => 'zip'}, {prompt: () => null})).toBeNull();
        expect(await saveFileAs({...OPTIONS, content: () => 'zip'}, {prompt: () => ' '})).toBeNull();
        expect(downloadBlob).not.toHaveBeenCalled();
    });
});

describe('the Python file keeps the last name used', () => {
    const text = {promptMessage: 'Save the Python code as:', description: 'Python code'};

    test('first from the project title, then the name saved under, or the file loaded', async () => {
        expect(suggestedPythonName('Robot')).toBe(pythonFilename('Robot'));
        const env = {prompt: jest.fn(() => 'drive')};
        expect(await savePythonFile('print(1)\n', 'Robot', text, env)).toBe('drive.py');
        expect(env.prompt).toHaveBeenLastCalledWith('Save the Python code as:', 'Robot.py');
        await savePythonFile('print(2)\n', 'Robot', text, env);
        expect(env.prompt).toHaveBeenLastCalledWith('Save the Python code as:', 'drive.py');

        rememberPythonName('blink.py');
        expect(suggestedPythonName('Robot')).toBe('blink.py');
    });

    test('a cancelled save keeps the name it had', async () => {
        rememberPythonName('blink.py');
        await savePythonFile('x', 'Robot', text, {prompt: () => null});
        expect(suggestedPythonName('Robot')).toBe('blink.py');
    });
});
