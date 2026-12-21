/**
 * Smoke test for the MakerBlocks hardware device layer. Not part of the tap suite; run it with:
 *
 *     node test/smoke/makerblocks-device.smoke.js
 */
const assert = require('assert');
const fs = require('fs');
const path = require('path');
const JSZip = require('jszip');

const VirtualMachine = require('../../src/index');
const Runtime = require('../../src/engine/runtime');
const makeTestStorage = require('../fixtures/make-test-storage');

const EXPECTED_CATEGORY_IDS = [
    'makerblocks_pin',
    'makerblocks_engines',
    'makerblocks_timer',
    'makerblocks_display',
    'makerblocks_sprites',
    'makerblocks_sound',
    'makerblocks_sensor',
    'makerblocks_wireless',
    'makerblocks_console'
];

const EXPECTED_OPCODES = [
    'makerblocks_pin_setDigitalOutput',
    'makerblocks_pin_setPwmOutput',
    'makerblocks_pin_readDigitalPin',
    'makerblocks_pin_digitalPinReads',
    'makerblocks_pin_readAnalogPin',
    'makerblocks_pin_pinTouched',
    'makerblocks_engines_enableI2c',
    'makerblocks_engines_i2cScan',
    'makerblocks_engines_i2cWrite',
    'makerblocks_engines_i2cRead',
    'makerblocks_engines_enableUart',
    'makerblocks_engines_uartWrite',
    'makerblocks_engines_uartReadLine',
    'makerblocks_engines_uartRead',
    'makerblocks_engines_uartAny',
    'makerblocks_engines_enableSpi',
    'makerblocks_engines_spiWrite',
    'makerblocks_engines_spiRead',
    'makerblocks_engines_enablePwm',
    'makerblocks_engines_pwmDuty',
    'makerblocks_engines_pwmFreq',
    'makerblocks_engines_enableBuzzer',
    'makerblocks_engines_disableEngine',
    'makerblocks_timer_setTimer',
    'makerblocks_display_setLED',
    'makerblocks_display_drawPixel',
    'makerblocks_display_drawLine',
    'makerblocks_display_drawCircle',
    'makerblocks_display_drawRectangle',
    'makerblocks_display_drawRectangleOutline',
    'makerblocks_display_drawCircleOutline',
    'makerblocks_display_drawRoundedRectangle',
    'makerblocks_display_drawArc',
    'makerblocks_display_showImage',
    'makerblocks_display_showImage16x16',
    'makerblocks_display_show',
    'makerblocks_display_clearDisplay',
    'makerblocks_display_setBackgroundColor',
    'makerblocks_display_rgb',
    'makerblocks_sprites_createSprite',
    'makerblocks_sprites_spriteGoTo',
    'makerblocks_sprites_spriteMove',
    'makerblocks_sprites_spriteGlide',
    'makerblocks_sprites_spriteCostume',
    'makerblocks_sprites_spriteNextCostume',
    'makerblocks_sprites_spriteShow',
    'makerblocks_sprites_spriteRemove',
    'makerblocks_sprites_spriteX',
    'makerblocks_sprites_spriteY',
    'makerblocks_sprites_spriteCostumeNumber',
    'makerblocks_sprites_spriteTouching',
    'makerblocks_sound_playTone',
    'makerblocks_sound_playNote',
    'makerblocks_sound_toneStart',
    'makerblocks_sound_toneStop',
    'makerblocks_sound_setVolume',
    'makerblocks_sound_stopAllSounds',
    'makerblocks_sound_soundOutput',
    'makerblocks_sensor_buttonIsPressed',
    'makerblocks_wireless_openWirelessCommunication',
    'makerblocks_wireless_closeWirelessCommunication',
    'makerblocks_wireless_resetWirelessCommunication',
    'makerblocks_wireless_sendWirelessMessage',
    'makerblocks_wireless_receiveWirelessMessage',
    'makerblocks_wireless_setWirelessCommunicationChannel',
    'makerblocks_console_consolePrint'
];

const EXPECTED_DEVICE = {deviceId: 'makerblocks', type: 'makerblocks', pnpIdList: ['USB\\VID_303A&PID_1001']};

const VM_DEVICE_API = [
    'scanForPeripheral',
    'connectPeripheral',
    'disconnectPeripheral',
    'setPeripheralBaudrate',
    'writeToPeripheral',
    'uploadToPeripheral',
    'abortUploadToPeripheral',
    'uploadFirmwareToPeripheral',
    'getPeripheralIsConnected',
    'installDevice',
    'installDeviceExtensions'
];

const fixture = path.resolve(__dirname, '../fixtures/default.sb3');

const run = async () => {
    const vm = new VirtualMachine();
    vm.attachStorage(makeTestStorage());

    const events = {added: [], deviceAdded: [], deviceRemoved: [], modes: [], codeUpdates: 0};
    vm.on(Runtime.EXTENSION_ADDED, categoryInfo => events.added.push(categoryInfo.id));
    vm.on(Runtime.DEVICE_EXTENSION_ADDED, info => events.deviceAdded.push(info));
    vm.on(Runtime.DEVICE_EXTENSION_REMOVED, info => events.deviceRemoved.push(info));
    vm.on(Runtime.PROGRAM_MODE_UPDATE, data => events.modes.push(data));
    vm.on(Runtime.CODE_NEED_UPDATE, () => {
        events.codeUpdates++;
    });

    // A plain Scratch project loads without any device.
    const buffer = fs.readFileSync(fixture);
    await vm.loadProject(buffer);
    assert.strictEqual(vm.runtime.getDevice().deviceId, null);
    assert.strictEqual(vm.runtime.isRealtimeMode(), true);
    assert(!vm.runtime.getBlocksXML().some(category => category.id.startsWith('makerblocks_')));

    // Device library.
    const devices = await vm.extensionManager.getDeviceList();
    const makerblocks = devices.find(device => device.deviceId === 'makerblocks');
    assert(makerblocks, 'makerblocks is in the device list');
    assert.strictEqual(makerblocks.isLoaded, false);
    assert.strictEqual(makerblocks.name, 'SpotPear C3-1.44');
    assert.strictEqual(makerblocks.bundled, true);
    assert(devices.some(device => device.deviceId === 'exampleblink'), 'the second bundled board is listed');

    // Loading the device registers its categories and blocks.
    await vm.extensionManager.loadDeviceURL('makerblocks');
    assert.strictEqual(vm.extensionManager.isDeviceLoaded('makerblocks'), true);
    assert.deepStrictEqual(vm.runtime.getDevice(), EXPECTED_DEVICE);

    assert.strictEqual(events.deviceAdded.length, 1);
    const {deviceId, categoryInfoArray} = events.deviceAdded[0];
    assert.strictEqual(deviceId, 'makerblocks');
    const categoryIds = categoryInfoArray.map(category => category.id);
    assert.deepStrictEqual(categoryIds, EXPECTED_CATEGORY_IDS);
    assert.deepStrictEqual(
        events.added.filter(id => id.startsWith('makerblocks_')), EXPECTED_CATEGORY_IDS,
        'EXTENSION_ADDED fires once per device category');

    const opcodes = categoryInfoArray.flatMap(category =>
        category.blocks.filter(block => block.info !== '---').map(block => block.json.type));
    assert.deepStrictEqual(opcodes, EXPECTED_OPCODES);
    // Separators have no JSON, so skip them.
    const deviceBlockTypes = vm.runtime.getBlocksJSON()
        .filter(json => json && json.type.startsWith('makerblocks_'))
        .map(json => json.type);
    assert.deepStrictEqual(deviceBlockTypes, EXPECTED_OPCODES);

    // Category colours, menus and the 16x16 matrix shadow.
    const display = categoryInfoArray.find(category => category.id === 'makerblocks_display');
    assert.deepStrictEqual([display.color1, display.color2, display.color3], ['#9966FF', '#774DCB', '#774DCB']);
    assert.deepStrictEqual(Object.keys(display.menuInfo), ['ledStatus', 'font']);
    const findBlock = type => display.blocks.find(block => block.json && block.json.type === type);
    const showImage16x16 = findBlock('makerblocks_display_showImage16x16');
    assert(showImage16x16.xml.includes('<shadow type="matrix16x16"><field name="MATRIX">'), showImage16x16.xml);
    const drawPixel = findBlock('makerblocks_display_drawPixel');
    assert.deepStrictEqual(drawPixel.json.args0.map(arg => arg.name), ['MAKERBLOCKS_BADGE', 'X', 'Y', 'COLOR']);

    // Toolbox XML in realtime mode contains the device categories.
    let xml = vm.runtime.getBlocksXML();
    assert(xml.some(category =>
        category.id === 'makerblocks_display' &&
        category.xml.includes('<block type="makerblocks_display_drawPixel">')));

    // Device blocks are registered as safe no-ops (they are turned into code, not executed).
    const drawPixelFunc = vm.runtime.getOpcodeFunction('makerblocks_display_drawPixel');
    assert.strictEqual(typeof drawPixelFunc, 'function');
    assert.strictEqual(typeof drawPixelFunc({X: 1, Y: 1, COLOR: '#000000'}, {}), 'undefined');
    assert.strictEqual(vm.runtime.getLabelForOpcode('makerblocks_display_rgb').category, 'extension');

    // Program mode.
    vm.runtime.setRealtimeMode(false);
    vm.runtime.setRealtimeMode(false); // no change, no event
    assert.deepStrictEqual(events.modes, [{isRealtimeMode: false}]);
    assert.strictEqual(vm.runtime.isRealtimeMode(), false);
    xml = vm.runtime.getBlocksXML();
    assert(xml.length > 0 && xml.every(category => category.id.startsWith('makerblocks_')),
        'upload mode shows only the device categories');

    // Workspace edits request a code update.
    vm.blockListener({type: 'change', blockId: 'no-such-block', element: 'field', name: 'X', newValue: '1'});
    assert.strictEqual(events.codeUpdates, 1);

    // Saving remembers the device and program mode without listing the device as an extension.
    const json = JSON.parse(vm.toJSON());
    assert.deepStrictEqual(json.device, EXPECTED_DEVICE);
    assert.strictEqual(json.programMode, 'upload');
    assert(!json.extensions.includes('makerblocks'));

    // Loading that project restores both.
    events.deviceAdded.length = 0;
    vm.runtime.setRealtimeMode(true);
    const zip = await JSZip.loadAsync(buffer);
    json.projectVersion = 3; // normally added by the project validator in loadProject
    await vm.deserializeProject(json, zip);
    assert.strictEqual(events.deviceRemoved.length, 1, 'the previous device is cleared before loading');
    assert.deepStrictEqual(events.deviceRemoved[0], {deviceId: 'makerblocks'});
    assert.strictEqual(events.deviceAdded.length, 1);
    assert.deepStrictEqual(vm.runtime.getDevice(), EXPECTED_DEVICE);
    assert.strictEqual(vm.runtime.isRealtimeMode(), false);
    assert.strictEqual(vm.runtime.getBlocksXML().some(category => category.id === 'makerblocks_display'), true);

    // A plain Scratch project clears the device again.
    await vm.loadProject(buffer);
    assert.strictEqual(vm.runtime.getDevice().deviceId, null);
    assert.strictEqual(events.deviceRemoved.length, 2);
    assert(!vm.runtime.getBlocksXML().some(category => category.id.startsWith('makerblocks_')));

    // VM device API surface.
    VM_DEVICE_API.forEach(method => assert.strictEqual(typeof vm[method], 'function', method));
    assert.strictEqual(vm.getPeripheralIsConnected('makerblocks'), false);
    assert.strictEqual(vm.runtime.analysisRealDeviceId('vendor_makerblocks'), 'makerblocks');

    process.stdout.write('makerblocks device smoke test passed\n');
};

run().then(
    () => process.exit(0),
    error => {
        process.stderr.write(`${error.stack || error}\n`);
        process.exit(1);
    }
);
