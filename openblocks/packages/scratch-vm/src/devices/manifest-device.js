const Buffer = require('buffer').Buffer;
const formatMessage = require('format-message');
const {
    parsePartReference, toDeviceInfo, toFirmwareDescriptor, toLibraryInfo, toLinkDescriptor, translateDeviceInfo,
    wiringAddressItems, wiringMenuDefault, wiringMenuItems
} = require('@makerblocks/boards');

const CommonPeripheral = require('./common/common-peripheral');
const {packDeviceInfo} = require('./pack-registry');
const {driversForProgram} = require('./drivers');
const {spriteBundlesForProgram} = require('./sprites');
const {soundsForProgram} = require('./sounds');
const {projectSprites, projectCostumes, projectBackdrops, projectSounds} = require('./project-menus');
const {enabledEngineItems} = require('./workspace-engines');
const {missingPartItems, wiringCode} = require('./wiring');
const {settingsForUpload} = require('./board-settings');

/** What a dropdown draws as a dividing line instead of an item (Blockly's `FieldDropdown.SEPARATOR`). */
const MENU_SEPARATOR = 'separator';

/**
 * A pin menu as the dropdown shows it: the parts first (those on the diagram, then those a block still names after
 * they left it), the board's pins, then the pins an I/O expander adds, with a dividing line between the groups
 * that have items.
 * @param {Array.<{text: string, value: string}>} items - the menu with the diagram taken into account
 *   (`wiringMenuItems`)
 * @param {Array.<{text: string, value: string}>} missing - the parts that left the diagram (`missingPartItems`)
 * @param {Set.<string>} [expanderPins] - the references of the pins the placed parts add (`expanderPins`)
 * @returns {Array.<({text: string, value: string}|string)>} the items, with the lines between the groups
 */
const partsThenPins = function (items, missing, expanderPins = new Set()) {
    const parts = items.filter(item => parsePartReference(item.value) && !expanderPins.has(item.value))
        .concat(missing);
    const pins = items.filter(item => !parsePartReference(item.value));
    const added = items.filter(item => expanderPins.has(item.value));
    return [parts, pins, added]
        .filter(group => group.length)
        .reduce((out, group) => (out.length ? out.concat([MENU_SEPARATOR], group) : group), []);
};

/**
 * Menus that list the board's flash asset store (goal 5). A category menu becomes dynamic when its
 * catalogue entry carries `"dynamic": "assets" | "assets:image" | "assets:sound"` (the schema hook
 * proposed to `@makerblocks/boards`), or, until the block validator accepts that key, when it is named
 * `assets`, `assetImages` or `assetSounds` with an empty `items` list. The device's method named
 * here is called by scratch-blocks each time the dropdown opens (see `_prepareMenuInfo`).
 */
const ASSET_MENU_FUNCTIONS = {
    'assets': 'assetMenuAll',
    'assets:image': 'assetMenuImages',
    'assets:sound': 'assetMenuSounds'
};
const ASSET_MENU_NAMES = {
    assets: 'assets',
    assetImages: 'assets:image',
    assetSounds: 'assets:sound'
};

/**
 * Which asset menu (if any) a catalogue menu asks for.
 * @param {string} name - the menu name
 * @param {?object} menu - the catalogue entry (`{items, acceptReporters, dynamic?}`)
 * @returns {?string} the device method to call, or null for a static menu
 */
const assetMenuFunction = function (name, menu) {
    if (!menu) return null;
    const key = menu.dynamic ||
        ((!menu.items || menu.items.length === 0) ? ASSET_MENU_NAMES[name] : null);
    return key ? (ASSET_MENU_FUNCTIONS[key] || null) : null;
};

/** The device methods behind the `project:<kind>` menu sources (devices/project-menus.js, TODO 27). */
const PROJECT_MENU_FUNCTIONS = {
    sprites: 'projectSpritesMenu',
    costumes: 'projectCostumesMenu',
    backdrops: 'projectBackdropsMenu',
    sounds: 'projectSoundsMenu'
};

/**
 * The device method behind an `engines:<protocol>:enabled` menu source (devices/workspace-engines.js, TODO 66).
 * @param {string} protocol - the protocol (`audio` for the sound outputs)
 * @returns {string} the method name
 */
const enabledEnginesFunctionName = protocol => `enabledEnginesMenu_${protocol.replace(/-/g, '_')}`;

/**
 * Which device method (if any) fills a catalogue menu when its dropdown opens: the asset store menus, the
 * project name menus, the enabled-engine menus, the pin menus (which name the parts placed on the Wiring tab).
 * @param {string} name - the menu name
 * @param {?object} menu - the catalogue entry (`{items, acceptReporters, source?, dynamic?}`)
 * @param {?string} pack - the pack the catalogue belongs to, or null for the board's
 * @returns {?{fn: string, protocol: ?string, pins: boolean}} the method to call (the protocol for engine menus;
 * `pins` for a pin menu, whose method is made per category and menu from this prefix), or null
 */
const dynamicMenuFunction = function (name, menu, pack = null) {
    const asset = assetMenuFunction(name, menu);
    if (asset) return {fn: asset, protocol: null, pins: false};
    const source = menu && typeof menu.source === 'string' ? menu.source : '';
    if (source.startsWith('project:')) {
        const fn = PROJECT_MENU_FUNCTIONS[source.slice('project:'.length)];
        return fn ? {fn, protocol: null, pins: false} : null;
    }
    const enabled = /^engines:([a-z0-9-]+):enabled$/.exec(source);
    if (enabled) return {fn: enabledEnginesFunctionName(enabled[1]), protocol: enabled[1], pins: false};
    if (source === 'pins' || source.startsWith('pins:')) {
        return {fn: `wiringPinsMenu_${(pack || 'board').replace(/\W/g, '_')}`, protocol: null, pins: true};
    }
    if (source === 'wiring:i2c-address') {
        const fn = `wiringAddressMenu_${(pack || 'board').replace(/\W/g, '_')}`;
        return {fn, protocol: null, pins: false, addresses: true};
    }
    return null;
};

/**
 * What the pin and address dropdowns of a device's blocks start with, as one text.
 * @param {Array.<object>} info - category metadata with the dynamic menus installed
 * @returns {string} the default of every block argument with a pin or address menu
 */
const pinDefaultsOf = function (info) {
    const out = [];
    info.forEach(category => (category.blocks || []).forEach(block => {
        Object.keys((block && block.arguments) || {}).forEach(name => {
            const argument = block.arguments[name];
            const menu = argument.menu && category.menus && category.menus[argument.menu];
            if (menu && typeof menu.items === 'string' &&
                (menu.items.startsWith('wiringPinsMenu_') || menu.items.startsWith('wiringAddressMenu_'))) {
                out.push(`${category.id}.${block.opcode}.${name}=${argument.defaultValue}`);
            }
        });
    }));
    return out.join(';');
};

/**
 * The size of the board's display for asset conversion: the manifest's `display: {width, height}` when
 * present, else a `display-<w>x<h>` feature, else 128 x 128.
 * @param {object} manifest - a board manifest
 * @returns {{width: number, height: number}} the box costumes are fitted into
 */
const displayBox = function (manifest) {
    const display = manifest.display;
    if (display && display.width > 0 && display.height > 0) {
        return {width: display.width, height: display.height};
    }
    for (const feature of (manifest.features || [])) {
        const match = /^display-(\d+)x(\d+)$/.exec(feature);
        if (match) return {width: parseInt(match[1], 10), height: parseInt(match[2], 10)};
    }
    return {width: 128, height: 128};
};

/**
 * Sprite conversion settings of a board.
 * @param {object} manifest - the board manifest.
 * @returns {{box: {width: number, height: number}, swapGB: boolean, monochrome: boolean}} the sprite box, the
 * channel exchange and whether the panel shows one colour only (`display.monochrome`: costumes are dithered).
 */
const spriteSettings = function (manifest) {
    const display = manifest.display || {};
    const screen = displayBox(manifest);
    const box = display.spriteBox && display.spriteBox.width > 0 && display.spriteBox.height > 0 ?
        {width: display.spriteBox.width, height: display.spriteBox.height} :
        {width: Math.floor(screen.width / 2), height: Math.floor(screen.height / 2)};
    return {box, swapGB: display.swapGB === true, monochrome: display.monochrome === true};
};

/**
 * Build the VM device class for a board described by a manifest and a block catalogue (`@makerblocks/boards`).
 * The class has the shape the extension manager expects of a device: an instance `DEVICE_ID`, static
 * `LIBRARY_INFO` (device library metadata) and `FIRMWARE` (flash images), and `getInfo()` returning one
 * extension-metadata entry per block category. Device blocks are turned into code, not executed, so the
 * class has no block implementation methods.
 * @param {object} boardManifest - a validated board manifest (of a board with variants, the one of the variant in
 * force; `useManifest` puts another variant's in its place)
 * @param {object} blocks - the board's validated block catalogue
 * @param {?string} baseUrl - the manifest's location or folder, to resolve the firmware image URLs
 * @param {object} [written] - the manifest as its file has it, with all of the board's variants
 * @returns {typeof ManifestDevice} the device class
 */
const createManifestDeviceClass = function (boardManifest, blocks, baseUrl, written = boardManifest) {
    let manifest = boardManifest;
    // What the device library and the port read is the same for every variant of a board; a firmware type has images
    // of its own.
    const libraryInfo = toLibraryInfo(manifest);
    let firmware = toFirmwareDescriptor(manifest, baseUrl);
    const link = toLinkDescriptor(written);
    const pnpidList = libraryInfo.pnpidList;
    const serialConfig = libraryInfo.serialConfig;
    const deviceOpt = {type: manifest.deviceId};

    class ManifestPeripheral extends CommonPeripheral {
        /**
         * @param {Runtime} runtime - the runtime
         * @param {string} deviceId - the id of the device
         * @param {string} originalDeviceId - the original id of the peripheral, like xxx_arduinoUno
         */
        constructor (runtime, deviceId, originalDeviceId) {
            super(runtime, deviceId, originalDeviceId, pnpidList, serialConfig, deviceOpt, firmware, link);
        }

        /**
         * Install the firmware of the variant in force now, which may have changed since this peripheral was made (a
         * connected board says which firmware type it runs), or another one.
         * @param {?Object.<string, Uint8Array>} [files] - firmware images the user chose (file name -> bytes)
         * @param {?object} [other] - the descriptor of another firmware
         */
        uploadFirmware (files = null, other = null) {
            super.uploadFirmware(files, other || firmware);
        }

        /**
         * Upload a program, preceded by the driver modules of the packs it imports (written to `/lib/` when
         * missing or changed; see devices/drivers.js) and followed by the board's settings.
         * @param {string} code - the program.
         */
        upload (code) {
            if (!this._serialport) return;
            const drivers = driversForProgram(this._runtime, manifest.id, code);
            const sprites = spriteBundlesForProgram(this._runtime, code);
            const sounds = soundsForProgram(this._runtime, code);
            const base64Str = Buffer.from(code).toString('base64');
            const compileModule = this._runtime.moduleCompiler;
            // The board's settings, stored on it before it restarts with the program (devices/board-settings.js).
            const settings = settingsForUpload(this._runtime, manifest.id);
            this._serialport.upload(base64Str,
                Object.assign({}, this.deviceOpt, {drivers, sprites, sounds, compileModule, settings}), 'base64');
        }
    }

    class ManifestDevice {
        /**
         * @returns {string} - the ID of this device.
         */
        get DEVICE_ID () {
            return manifest.deviceId;
        }

        /**
         * @returns {?object} - descriptor of the realtime firmware images for this device, null without firmware.
         */
        static get FIRMWARE () {
            return firmware;
        }

        /**
         * @returns {object} - metadata used by the device library.
         */
        static get LIBRARY_INFO () {
            return Object.assign({}, libraryInfo, {
                pnpidList: pnpidList.slice(),
                programMode: libraryInfo.programMode.slice()
            });
        }

        /**
         * @returns {object} - the board's manifest.
         */
        static get MANIFEST () {
            return manifest;
        }

        /**
         * Put the manifest of another variant of the board in force: the pins the menus list, the display box, the
         * firmware.
         * @param {object} next - the variant's manifest (`withVariant`, @makerblocks/boards)
         */
        static useManifest (next) {
            manifest = next;
            firmware = toFirmwareDescriptor(manifest, baseUrl);
        }

        /**
         * @returns {object} - the board's block catalogue.
         */
        static get BLOCKS () {
            return blocks;
        }

        /**
         * @returns {{width: number, height: number}} - the display size costumes are converted for.
         */
        static get DISPLAY () {
            return displayBox(manifest);
        }

        /**
         * @returns {{box: {width: number, height: number}, swapGB: boolean, monochrome: boolean}} - how sprite
         * costumes are converted: the box they are scaled into (`display.spriteBox`, default half the display),
         * whether the panel shows green and blue exchanged (`display.swapGB`) and whether it shows one colour
         * only (`display.monochrome`: the editor dithers costumes and backdrops to black and white).
         */
        static get SPRITES () {
            return spriteSettings(manifest);
        }

        /**
         * @param {Runtime} runtime - the runtime.
         * @param {string} originalDeviceId - the original id of the peripheral, like xxx_arduinoUno
         */
        constructor (runtime, originalDeviceId) {
            this.runtime = runtime;
            // A board left connected while a project for it loaded (VirtualMachine.clear keepConnection): take its
            // peripheral over instead of starting a new one, so the board stays connected and running.
            const connected = runtime.peripheralExtensions[this.DEVICE_ID];
            this._peripheral = connected instanceof ManifestPeripheral && connected.isConnected() ?
                connected :
                new ManifestPeripheral(this.runtime, this.DEVICE_ID, originalDeviceId);
        }

        /**
         * @returns {Array.<object>} metadata for this device and its blocks, one entry per category: the board's
         * categories followed by those of the block packs registered for this board. Fresh objects on every call:
         * the extension manager annotates what it receives.
         */
        getInfo () {
            const info = this.buildInfo();
            this.paletteDefaults = pinDefaultsOf(info);
            return info;
        }

        /**
         * Whether the palette's blocks would start on other pins or parts than they were last built with: a
         * change of the wiring diagram can change what a new block names.
         * @returns {boolean} true when the palette should be built again
         */
        pinDefaultsChanged () {
            return pinDefaultsOf(this.buildInfo()) !== this.paletteDefaults;
        }

        /**
         * @returns {Array.<object>} the category metadata of the board and its packs (`getInfo`)
         */
        buildInfo () {
            const info = toDeviceInfo(manifest, blocks);
            const say = this.runtime.sayText || (text => text);
            const sayings = [{info: info.slice(), say}];
            if (this.runtime.packs) {
                const locale = formatMessage.setup().locale;
                this.runtime.packs.forBoard(manifest.id).forEach(entry => {
                    const packInfo = packDeviceInfo(manifest, entry);
                    info.push(...packInfo);
                    sayings.push({info: packInfo, say: this.runtime.packs.sayFor(entry, locale, say)});
                });
            }
            // Capability badges and hover tooltips (devices/capabilities.js) on every block, board and pack.
            if (this.runtime.capabilities) this.runtime.capabilities.annotate(info, manifest.deviceId);
            // The words of the blocks, the categories and the written-out menus in the app's language: a pack's
            // own translations first.
            sayings.forEach(saying => translateDeviceInfo(saying.info, saying.say));
            // Menus filled when the dropdown opens, for the board's categories and the packs' (each pack's
            // categories follow the board's, in registration order).
            const catalogues = [{blocks, pack: null}].concat(this.runtime.packs ?
                this.runtime.packs.forBoard(manifest.id).map(entry => ({blocks: entry.blocks, pack: entry.id})) : []);
            let offset = 0;
            catalogues.forEach(catalogue => {
                const count = catalogue.blocks.categories.length;
                this.installDynamicMenus(catalogue.blocks, catalogue.pack, info.slice(offset, offset + count));
                offset += count;
            });
            return info;
        }

        /**
         * Replace the static items of the menus that are filled when their dropdown opens (the asset store, the
         * project's names, the enabled engines, the pins with the parts of the wiring diagram) with the name of
         * the device method that lists them.
         * @param {object} catalogue - a block catalogue (the board's or a pack's)
         * @param {?string} pack - the pack's id, or null for the board's catalogue
         * @param {Array.<object>} categories - the catalogue's category metadata (`toDeviceInfo`), in order
         */
        installDynamicMenus (catalogue, pack, categories) {
            catalogue.categories.forEach((category, i) => {
                const target = categories[i];
                Object.keys(category.menus || {}).forEach(name => {
                    const menu = category.menus[name];
                    const dynamic = dynamicMenuFunction(name, menu, pack);
                    if (!dynamic || !target || !target.menus || !target.menus[name]) return;
                    if (dynamic.pins) {
                        dynamic.fn = `${dynamic.fn}_${category.id}_${name}`;
                        // A menu that names parts also names those a block still refers to after they left
                        // the diagram.
                        this[dynamic.fn] = () => {
                            const code = wiringCode(this.runtime, manifest.id);
                            return partsThenPins(
                                wiringMenuItems(code, manifest, menu, pack),
                                menu.acceptReporters ? missingPartItems(this.runtime, manifest.id) : [],
                                new Set(code.expanderPins.map(pin => pin.ref))
                            );
                        };
                        this.startOnWiredPins(target, name, wiringMenuItems(
                            wiringCode(this.runtime, manifest.id), manifest, menu, pack));
                    } else if (dynamic.addresses) {
                        dynamic.fn = `${dynamic.fn}_${category.id}_${name}`;
                        this[dynamic.fn] = () => wiringAddressItems(wiringCode(this.runtime, manifest.id), menu, pack);
                        this.startOnWiredAddress(target, name, wiringCode(this.runtime, manifest.id), menu, pack);
                    } else if (dynamic.protocol !== null && typeof this[dynamic.fn] !== 'function') {
                        this[dynamic.fn] = targetId => this.enabledEnginesMenu(dynamic.protocol, targetId);
                    }
                    target.menus[name].items = dynamic.fn;
                });
            });
        }

        /**
         * Make the blocks of a category start on what the wiring diagram says (`wiringMenuDefault`): a block
         * dragged out of the palette names the placed part its pin menu offers, and does not start on a pin the
         * diagram has spoken for, nor on one pin twice.
         * @param {object} category - the category's metadata (`toDeviceInfo`)
         * @param {string} menuName - a pin menu of the category
         * @param {Array.<{text: string, value: string}>} items - what the menu offers now
         */
        startOnWiredPins (category, menuName, items) {
            (category.blocks || []).forEach(block => {
                const onPins = Object.values((block && block.arguments) || {}).filter(({menu}) => menu === menuName);
                const declared = ({defaultValue}) => (typeof defaultValue === 'undefined' ?
                    defaultValue : String(defaultValue));
                const taken = new Set(onPins.map(declared).filter(pin => items.some(({value}) => value === pin)));
                onPins.forEach(argument => {
                    const start = wiringMenuDefault(items, declared(argument), manifest.pins, taken);
                    if (typeof start === 'undefined') return;
                    argument.defaultValue = start;
                    taken.add(start);
                });
            });
        }

        /**
         * Make the blocks of a category start on the address of the first placed part that asks for the pack (a
         * "set up expander" block dragged out names the expander on the diagram); without one, as declared.
         * @param {object} category - the category's metadata (`toDeviceInfo`)
         * @param {string} menuName - an address menu of the category (`source: wiring:i2c-address`)
         * @param {object} code - the diagram as the Code tab reads it (`wiringCode`)
         * @param {object} menu - the menu as declared
         * @param {?string} pack - the pack the menu belongs to
         */
        startOnWiredAddress (category, menuName, code, menu, pack) {
            if (!code.devices.some(device => device.pack === pack && device.address !== null)) return;
            const first = wiringAddressItems(code, menu, pack)[0];
            (category.blocks || []).forEach(block => {
                Object.keys((block && block.arguments) || {}).forEach(name => {
                    if (block.arguments[name].menu === menuName) block.arguments[name].defaultValue = first.value;
                });
            });
        }

        /**
         * `project:sprites`: the project's sprite names (devices/project-menus.js).
         * @returns {Array<{text: string, value: string}>} the items
         */
        projectSpritesMenu () {
            return projectSprites(this.runtime);
        }

        /**
         * `project:costumes`: the costume names of the project's sprites, the editing sprite's first.
         * @param {?string} targetId - the target being edited
         * @returns {Array<{text: string, value: string}>} the items
         */
        projectCostumesMenu (targetId) {
            return projectCostumes(this.runtime, targetId);
        }

        /**
         * `project:backdrops`: the stage's costume names (devices/project-menus.js).
         * @returns {Array.<{text: string, value: string}>} the items
         */
        projectBackdropsMenu () {
            return projectBackdrops(this.runtime);
        }

        /**
         * `project:sounds`: the sound names of the project, the editing target's first.
         * @param {?string} targetId - the target being edited
         * @returns {Array<{text: string, value: string}>} the items
         */
        projectSoundsMenu (targetId) {
            return projectSounds(this.runtime, targetId);
        }

        /**
         * `engines:<protocol>:enabled`: the instances that exist for the editing target's blocks
         * (devices/workspace-engines.js). `getInfo()` installs one `enabledEnginesMenu_<protocol>` method per
         * protocol the catalogues name.
         * @param {string} protocol - the protocol (`audio` for the sound outputs)
         * @param {?string} targetId - the target being edited
         * @returns {Array<{text: string, value: string}>} the items
         */
        enabledEnginesMenu (protocol, targetId) {
            const target = (targetId && this.runtime.getTargetById(targetId)) ||
                this.runtime.getEditingTarget() || null;
            return enabledEngineItems(this.runtime, manifest, blocks, protocol, target);
        }

        /**
         * The peripheral behind this device, which carries the file and asset operations
         * (`fsList`, `fsRead`, ..., `assetList`, `assetPut`, `assetRemove`, `factoryReset`, `readMainPy`).
         * @returns {CommonPeripheral} the peripheral.
         */
        get peripheral () {
            return this._peripheral;
        }

        /**
         * Menu items for the assets of a kind, from the index the peripheral last saw. A dropdown needs at
         * least one option, so an empty store yields a placeholder.
         * @param {?string} kind - `image`, `sound` or null for all
         * @returns {Array<{text: string, value: string}>} the items
         */
        assetMenu (kind) {
            const items = this._peripheral.assetIndex
                .filter(asset => !kind || asset.kind === kind)
                .map(asset => ({text: asset.name, value: asset.name}));
            return items.length > 0 ? items : [{text: '(no assets)', value: ''}];
        }

        assetMenuAll () {
            return this.assetMenu(null);
        }

        assetMenuImages () {
            return this.assetMenu('image');
        }

        assetMenuSounds () {
            return this.assetMenu('sound');
        }
    }

    return ManifestDevice;
};

module.exports = createManifestDeviceClass;
