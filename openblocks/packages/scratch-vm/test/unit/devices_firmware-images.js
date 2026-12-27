/**
 * Every firmware image a bundled board's manifest lists reaches the flasher: the VM carries the firmware as a flat
 * descriptor (`toFirmwareDescriptor`) and device-link makes a list of images of it again (`normalizeManifest`). An
 * image lost on the way is not written: without `otaData` a board with two slots goes on with its old firmware.
 */
const test = require('tap').test;
const {normalizeManifest} = require('@makerblocks/device-link');
const {loadBundledBoards, toFirmwareDescriptor} = require('@makerblocks/boards');

test('the images of every bundled board reach the flasher', t => {
    const boards = loadBundledBoards().filter(({manifest}) => manifest.firmware && manifest.firmware.images);
    t.ok(boards.length > 3);
    for (const {manifest} of boards) {
        const {images} = normalizeManifest(toFirmwareDescriptor(manifest, 'https://example.org/board/'));
        t.same(images.map(({name}) => name), manifest.firmware.images.map(({name}) => name), manifest.id);
        if (manifest.firmware.flasher === 'daplink') continue;
        t.same(images.map(({addr}) => addr), manifest.firmware.images.map(({addr}) => parseInt(addr, 16)));
    }
    t.ok(boards.some(({manifest}) => manifest.firmware.images.some(({name}) => name === 'otaData')));
    t.end();
});
