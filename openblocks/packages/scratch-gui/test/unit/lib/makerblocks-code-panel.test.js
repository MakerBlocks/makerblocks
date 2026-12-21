import {STORAGE_KEY, loadCodePanelVisible, saveCodePanelVisible} from '../../../src/lib/makerblocks-code-panel';
import {pythonFilename} from '../../../src/lib/makerblocks-python-file';

const memoryStorage = () => {
    const items = {};
    return {
        getItem: key => (key in items ? items[key] : null),
        setItem: (key, value) => {
            items[key] = String(value);
        }
    };
};

describe('the code panel choice (MakerBlocks)', () => {
    test('hidden until shown; the browser remembers the choice', () => {
        const storage = memoryStorage();
        expect(loadCodePanelVisible(storage)).toBe(false);
        saveCodePanelVisible(true, storage);
        expect(storage.getItem(STORAGE_KEY)).toBe('shown');
        expect(loadCodePanelVisible(storage)).toBe(true);
        saveCodePanelVisible(false, storage);
        expect(loadCodePanelVisible(storage)).toBe(false);
    });

    test('no storage, or storage that refuses: hidden, and saving does not throw', () => {
        expect(loadCodePanelVisible(null)).toBe(false);
        const refusing = {
            getItem: () => {
                throw new Error('denied');
            },
            setItem: () => {
                throw new Error('denied');
            }
        };
        expect(loadCodePanelVisible(refusing)).toBe(false);
        expect(() => saveCodePanelVisible(true, refusing)).not.toThrow();
    });
});

describe('the Python file name (MakerBlocks)', () => {
    test('the project title, or main', () => {
        expect(pythonFilename('Robot dance')).toBe('Robot dance.py');
        expect(pythonFilename('  ')).toBe('main.py');
        expect(pythonFilename(null)).toBe('main.py');
        expect(pythonFilename('x'.repeat(150))).toBe(`${'x'.repeat(100)}.py`);
    });
});
