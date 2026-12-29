/**
 * OpenBlock / MakerBlocks: the project's sounds a simulated program plays, as the files an upload would write to the
 * board (docs/design-simulation.md).
 */
import {SOUND_INDEX_FILE, SOUND_ROOT, soundBundle, soundIndexJson} from '@makerblocks/device-link';

import {base64ToBytes, getDeviceSounds} from '../device-files';
import log from '../log';
import {soundBundleForProgram, soundNamesInProgram} from '../sound-bundles';

/**
 * @param {object} vm - the VM
 * @param {string} deviceId - the board's device id
 * @param {string} code - the program
 * @returns {?Promise<object>} file name -> bytes or text; null when the program plays no sound of the project
 */
const projectSoundFiles = (vm, deviceId, code) => {
    if (!soundNamesInProgram(code).length) return null;
    return soundBundleForProgram(vm, code, getDeviceSounds(vm, deviceId)).then(sounds => {
        const bundle = soundBundle(sounds.map(({name, bytes}) => ({name, bytes: base64ToBytes(bytes)})));
        const folder = SOUND_ROOT.replace(/^\//, '');
        return Object.fromEntries(bundle.sounds.map(({file, bytes}) => [`${folder}/${file}`, bytes])
            .concat([[`${folder}/${SOUND_INDEX_FILE}`, soundIndexJson(bundle)]]));
    })
        .catch(error => {
            // the program says which sound it misses
            log.warn(`Simulation: ${error.message}`);
            return {};
        });
};

export default projectSoundFiles;
