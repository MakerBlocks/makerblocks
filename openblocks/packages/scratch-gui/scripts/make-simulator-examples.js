/* global window */
/**
 * Makes the example projects of docs/examples/simulator with the editor itself: chooses the board, loads the packs,
 * wires what no setup block wires, puts the blocks down (their setup blocks place and wire the parts), says where
 * everything sits, and saves.
 *
 * node scripts/make-simulator-examples.js [name…]      after BUILD_TYPE=dev npx webpack; all of them without a name
 */
const fs = require('fs');
const path = require('path');
const {chromium} = require('@playwright/test');
const JSZip = require('jszip');
const {
    EMPTY_ASSEMBLY, MODULES, addPiece, bestJoin, jointsOf, nextTile, posesOf, shapeUse
} = require('@makerblocks/simulator');

const {addBlocks, blocksOf, chooseBoard, openEditor, serveBuild} = require('../test/helpers/simulation-page');

const OUT = path.resolve(__dirname, '../../../../docs/examples/simulator');
const D = 'esp32s3devkitc1';
const [RED, BLACK, YELLOW, GREEN, BLUE] = ['#e0392b', '#2b2b2b', '#f5b700', '#0fa573', '#2f7de1'];

const number = value => `<shadow type="math_number"><field name="NUM">${value}</field></shadow>`;
const text = value => `<shadow type="text"><field name="TEXT">${value}</field></shadow>`;
const value = (name, inside) => `<value name="${name}">${inside}</value>`;
const field = (name, inside) => `<field name="${name}">${inside}</field>`;
/** Blocks one under the other, each given as [type, what is inside]. */
const stack = ([[type, inside], ...rest]) =>
    `<block type="${type}">${inside}${rest.length ? `<next>${stack(rest)}</next>` : ''}</block>`;

/** Tiles with a line, one after the other as clicks add them. */
const route = (place, ...kinds) => kinds.reduce(({assembly, id}, kind) => {
    const use = shapeUse(`tile-${kind}`);
    const next = nextTile(assembly, use, id) || {use, place};
    return addPiece(assembly, next.use, next.place);
}, {assembly: EMPTY_ASSEMBLY, id: null}).assembly.items;

const BAR = {y: 24, height: 16};
const variable = name => `<block type="data_variable"><field name="VARIABLE" id="${name}">${name}</field></block>`;
const setsVariable = (name, inside) => ['data_setvariableto',
    field('VARIABLE', name).replace('>', ` id="${name}">`) + value('VALUE', text(0) + inside)];
const withVariable = (name, blocks) =>
    `<variables><variable type="" id="${name}">${name}</variable></variables>${blocks}`;
/** The bar's end: 100 is the whole width of 128 pixels. */
const end = `<block type="operator_multiply">${value('NUM1', number(0) + variable('loudness'))}${
    value('NUM2', number(1.28))}</block>`;
const rect = (x, y, width, height, isLit) => [`${D}_ssd1306_rect`, field('ENGINE', 1) + value('X', number(0) + x) +
    value('Y', number(y)) + value('W', number(128) + width) + value('H', number(height)) +
    field('COLOUR', isLit ? '16777215' : '0')];
const say = (words, y) => [`${D}_ssd1306_text`,
    field('ENGINE', 1) + value('TEXT', text(words)) + value('X', number(0)) + value('Y', number(y))];

/** The parts of the car, and what is wired to what. */
const CAR = {
    version: 1,
    parts: [
        ['board', 'esp32-s3-devkitc-1', 'ESP32-S3-DevKitC-1', 0, 0],
        ['battery-4aa-1', 'battery-4aa', 'Battery', 46, -16],
        ['drv8833-1', 'drv8833', 'Motor driver', 46, 0],
        ['dc-motor-1', 'dc-motor', 'Left motor', 74, -4],
        ['dc-motor-2', 'dc-motor', 'Right motor', 74, 12],
        ['tcrt5000-1', 'tcrt5000', 'Left eye', 46, 24],
        ['tcrt5000-2', 'tcrt5000', 'Right eye', 46, 38]
    ].map(([id, part, name, x, y]) => ({id, part, name, x, y})),
    wires: [
        ['battery-4aa-1:V+', 'drv8833-1:VM', RED], ['battery-4aa-1:GND', 'board:GND', BLACK],
        ['drv8833-1:GND', 'board:GND', BLACK],
        ['drv8833-1:AIN1', 'board:IO4', YELLOW], ['drv8833-1:AIN2', 'board:IO5', YELLOW],
        ['drv8833-1:BIN1', 'board:IO6', GREEN], ['drv8833-1:BIN2', 'board:IO7', GREEN],
        ['drv8833-1:AOUT2', 'dc-motor-1:M1', YELLOW], ['drv8833-1:AOUT1', 'dc-motor-1:M2', YELLOW],
        ['drv8833-1:BOUT2', 'dc-motor-2:M1', GREEN], ['drv8833-1:BOUT1', 'dc-motor-2:M2', GREEN],
        ['tcrt5000-1:VCC', 'board:3V3', RED], ['tcrt5000-1:GND', 'board:GND', BLACK],
        ['tcrt5000-1:DO', 'board:IO10', BLUE],
        ['tcrt5000-2:VCC', 'board:3V3', RED], ['tcrt5000-2:GND', 'board:GND', BLACK],
        ['tcrt5000-2:DO', 'board:IO11', BLUE]
    ].map(([from, to, color], i) => ({id: `w${i + 1}`, from, to, color}))
};
/** Whether an eye of the car sees the black line. */
const eye = id => `<block type="${D}_pin_readDigitalPin">${value('PIN',
    `<shadow type="${D}_pin_menu_pins"><field name="pins">@${id}:DO</field></shadow>`)}</block>`;
const equal = (a, b) => `<block type="operator_equals">${value('OPERAND1', text('') + a)}${
    value('OPERAND2', text('') + b)}</block>`;
const motor = (n, a, b) => [`${D}_dcmotor_setup`, field('N', n) + field('A', a) + field('B', b)];
const drive = (left, right) => [`${D}_dcmotor_drive`, value('LEFT', number(left)) + value('RIGHT', number(right))];
const TURNED = [0, Math.SQRT1_2, 0, Math.SQRT1_2];
const sits = (id, use, to, spot, by, roll = 0) => ({id, use, place: {to, spot, by, roll}});
const PLATE = 'plate-15x9+1';

/** What the dog has on its screen: two eyes and a word, each with a name. */
const DOG = 'spotpears3aidog';
const at = (x, y) => value('X', number(x)) + value('Y', number(y));
const colour = code => value('COLOR', `<shadow type="colour_picker">${field('COLOUR', code)}</shadow>`);
const eyeOfDog = (name, x) => [`${DOG}_animation_createShape`, field('SHAPE', 'circle') + value('NAME', text(name)) +
    at(x, 6) + value('WIDTH', number(22)) + value('HEIGHT', number(22)) + colour('#ffffff')];
const word = (words, x) => [`${DOG}_animation_createText`, value('TEXT', text(words)) + value('NAME', text('word')) +
    at(x, 38) + colour('#ffffff') + field('FONT', 'Montserrat-16')];
const stands = (id, use, spot, more) => Object.assign({id, use, place: {at: spot, turn: [0, 0, 0, 1]}}, more);
/** The Pybit's blocks: its wheels, its two headlights, and whether a line sensor sees black. */
const PYBIT = 'bbcmicrobit';
const wheels = (left, right) => [`${PYBIT}_pybitCar_setWheelSpeeds`,
    value('LEFT', number(left)) + value('RIGHT', number(right))];
const headlights = code => [`${PYBIT}_pybitLights_headlightColour`, field('LIGHT', 'all') + colour(code)];
const seesBlack = channel => `<block type="${PYBIT}_pybitSensors_trackingSensorIs">${field('CHANNEL', channel)}${
    field('STATE', '0')}</block>`;
// Once each time round: a second measurement could miss what the first one saw, and 0 cm stands for nothing in range.
const measures = setsVariable('distance', `<block type="${PYBIT}_pybitSensors_sonar">${field('UNIT', 'cm')}</block>`);
const either = (condition, then, otherwise) => ['control_if_else', `${value('CONDITION', condition)
}<statement name="SUBSTACK">${stack(then)}</statement><statement name="SUBSTACK2">${stack(otherwise)}</statement>`];
/** The ESP32-P4 board with its display and a camera. */
const P4 = 'wavesharep4';
const LOOKOUT = {
    version: 1,
    parts: [
        ['board', 'waveshare-esp32-p4-wifi6-dev-kit', 'ESP32-P4 board', 0, 0],
        ['display-1', 'waveshare-7-dsi-touch-a', 'Display', -34, -4],
        ['camera-1', 'raspberry-pi-camera', 'Camera', 30, -14]
    ].map(([id, part, name, x, y]) => ({id, part, name, x, y})),
    wires: [
        ['display-1:RIBBON', 'board:DISPLAY', BLUE], ['display-1:5V', 'board:5V', RED],
        ['display-1:GND', 'board:GND', BLACK], ['camera-1:RIBBON', 'board:CAMERA', BLUE]
    ].map(([from, to, color], i) => ({id: `w${i + 1}`, from, to, color}))
};
const GOAL_NET = {material: 'plastic', color: '#f7f7f2'};

/** The amplifier and the microphone of the examples with sound, a stream by its number, and what repeats for ever. */
const speaker = [`${D}_speaker_setup`, field('N', 1) + field('DIN', 18) + field('BCLK', 10) + field('LRC', 11)];
const microphone = [`${D}_mic_setup`, field('SD', 6) + field('SCK', 5) + field('WS', 4)];
const stream = (what, n, more = '') => [`${D}_audioStreams_${what}`, field('N', n) + more];
const forever = blocks => ['control_forever', `<statement name="SUBSTACK">${stack(blocks)}</statement>`];
const waits = seconds => ['control_wait',
    value('DURATION', `<shadow type="math_positive_number"><field name="NUM">${seconds}</field></shadow>`)];
const loudness = n => `<block type="${D}_audioListening_loudness">${field('N', n)}</block>`;
const isTalking = `<block type="${D}_sensor_buttonIsPressed">${field('KEY', 'a')}${field('EVENT', 'pressed')}</block>`;
const calculate = (operation, a, b) => `<block type="operator_${operation}">${value('NUM1', number(0) + a)}${
    value('NUM2', number(0) + b)}</block>`;
const pixels = (what, more = '') => [`${D}_pixels_${what}`, field('N', 1) + more];
/** The blocks of a Bluetooth adapter: the speaker from last time, or else the first one a search finds. */
const bluetooth = (what, more = '') => [`${D}_bluetoothSound_${what}`, more];
const connects = [
    bluetooth('setup', field('N', 1) + field('TX', 5) + field('RX', 4) + field('LRC', 6) + field('BCLK', 7) +
        field('DIN', 15)),
    bluetooth('connectLast'),
    ['control_if', `${value('CONDITION', `<block type="operator_not">${
        value('OPERAND', `<block type="${D}_bluetoothSound_connected"></block>`)}</block>`)
    }<statement name="SUBSTACK">${stack([
        bluetooth('search'),
        bluetooth('connect', value('NAME', text('') +
            `<block type="${D}_bluetoothSound_device">${value('NUMBER', number(1))}</block>`))
    ])}</statement>`],
    bluetooth('volume', value('PERCENT', number(50)))
];
const LIGHTS = 8;
/** Whether the light with the number in `light` is one of those the loudness reaches, and what it then shows. */
const isReached = `<block type="operator_gt">${value('OPERAND1', text('') + loudness(1))}${
    value('OPERAND2', text('') + calculate('multiply', variable('light'), number(100 / LIGHTS)))}</block>`;
const light = shown => pixels('set', value('INDEX', number(0) + variable('light')) + shown);
const inColour = value('COLOR', `<shadow type="colour_picker">${field('COLOUR', '#ffffff')}</shadow>` +
    `<block type="${D}_pixels_wheel">${value('POS', number(0) + variable('colour'))}</block>`);

const EXAMPLES = {
    // Internet radio: the station's name and a bar for the loudness on the OLED.
    'listen-to-the-radio': {
        packs: ['drv-ssd1306', 'drv-i2s-speaker', 'audio-streams'],
        parts: 3,
        blocks: withVariable('loudness', stack([
            [`event_when${D}begin`, ''],
            [`${D}_ssd1306_setup`, field('ENGINE', 1)],
            speaker,
            stream('openWeb', 1, value('URL', text('http://stream.radioparadise.com/mp3-128'))),
            stream('volume', 1, value('PERCENT', number(40)) + value('SECONDS', number(2))).map((part, i) =>
                (i ? part : `${D}_audioEffects_volume`)),
            stream('play', 1),
            forever([
                [`${D}_ssd1306_text`, field('ENGINE', 1) +
                    value('TEXT', text('') + `<block type="${D}_audioStreams_title">${field('N', 1)}</block>`) +
                    value('X', number(0)) + value('Y', number(0))],
                setsVariable('loudness', loudness(1)),
                rect('', BAR.y, end, BAR.height, true),
                rect(end, BAR.y, '', BAR.height, false),
                waits(0.05)
            ])
        ]).replace('<block ', '<block x="40" y="40" ')),
        build: [
            ['plate-15x9+1', 'plate-15x9'],
            ['board', 'esp32-s3-devkitc-1', 'plate-15x9+1', 'top5.4'],
            ['bracket+1', 'bracket', 'plate-15x9+1', 'top3.11', [0, Math.SQRT1_2, 0, Math.SQRT1_2]],
            ['ssd1306', 'ssd1306', 'bracket+1', 'side.2', [Math.SQRT1_2, 0, 0, Math.SQRT1_2]],
            ['max98357a', 'max98357a', 'plate-15x9+1', 'top7.11']
        ]
    },
    // Internet radio on a Bluetooth speaker, by way of a second board; a headset's button stops it and lets it go on.
    'radio-on-bluetooth': {
        packs: ['bluetooth-sound', 'audio-streams'],
        parts: 2,
        blocks: stack([
            [`event_when${D}begin`, ''],
            ...connects,
            stream('openWeb', 1, value('URL', text('http://stream.radioparadise.com/mp3-128'))),
            stream('play', 1)
        ]).replace('<block ', '<block x="40" y="40" ') + stack([
            ['event_bluetoothSound_button', field('BUTTON', 'play')],
            either(`<block type="${D}_audioStreams_playing">${field('N', 1)}</block>`,
                [stream('pause', 1)], [stream('goOn', 1)])
        ]).replace('<block ', '<block x="40" y="560" '),
        build: [
            ['plate-15x9+1', 'plate-15x9'],
            ['board', 'esp32-s3-devkitc-1', 'plate-15x9+1', 'top5.4'],
            ['bluetooth-adapter', 'bluetooth-adapter', 'plate-15x9+1', 'top5.12']
        ]
    },
    // As many lights as the music is loud, in a colour that follows its loudest pitch.
    'music-lights': {
        packs: ['drv-inmp441', 'c3-header-neopixel', 'audio-streams'],
        parts: 3,
        blocks: `<variables>${['light', 'colour'].map(name =>
            `<variable type="" id="${name}">${name}</variable>`).join('')}</variables>${stack([
            [`event_when${D}begin`, ''],
            microphone,
            pixels('init', value('PIN', `<shadow type="${D}_pixels_menu_pins"><field name="pins">7</field></shadow>`) +
                value('COUNT', number(LIGHTS))),
            stream('openMicrophone', 1),
            forever([
                setsVariable('colour', calculate('divide',
                    `<block type="${D}_audioListening_pitch">${field('N', 1)}</block>`, number(8))),
                setsVariable('light', number(0)),
                ['control_repeat', `${value('TIMES',
                    `<shadow type="math_whole_number"><field name="NUM">${LIGHTS}</field></shadow>`)
                }<statement name="SUBSTACK">${stack([
                    either(isReached, [light(inColour)], [light(colour('#000000'))]),
                    ['data_changevariableby', field('VARIABLE', 'light').replace('>', ' id="light">') +
                        value('VALUE', number(1))]
                ])}</statement>`],
                pixels('show'),
                waits(0.02)
            ])
        ]).replace('<block ', '<block x="40" y="40" ')}`,
        build: [
            ['plate-15x9+1', 'plate-15x9'],
            ['board', 'esp32-s3-devkitc-1', 'plate-15x9+1', 'top5.4'],
            ['inmp441', 'inmp441', 'plate-15x9+1', 'top8.13'],
            ['neopixel', 'neopixel', [0, 0, 60]]
        ]
    },
    // Two boards with this program: who holds the BOOT button talks, the other one hears it.
    'walkie-talkie': {
        packs: ['drv-inmp441', 'drv-i2s-speaker', 'board-link', 'audio-streams'],
        parts: 2 + 1,
        blocks: stack([
            [`event_when${D}begin`, ''],
            microphone,
            speaker,
            [`${D}_boardLink_setupRadio`, field('N', 1) + value('GROUP', number(1))],
            forever([
                stream('openLink', 1, field('LINK', 1)),
                stream('play', 1),
                ['control_wait_until', value('CONDITION', isTalking)],
                stream('stop', 1),
                stream('openMicrophone', 2),
                stream('send', 2, field('LINK', 1) + value('MS', number(20))),
                ['control_wait_until', value('CONDITION',
                    `<block type="operator_not">${value('OPERAND', isTalking)}</block>`)],
                stream('stop', 2)
            ])
        ]).replace('<block ', '<block x="40" y="40" '),
        build: [
            ['plate-15x9+1', 'plate-15x9'],
            ['board', 'esp32-s3-devkitc-1', 'plate-15x9+1', 'top5.4'],
            ['max98357a', 'max98357a', 'plate-15x9+1', 'top7.11'],
            ['inmp441', 'inmp441', 'plate-15x9+1', 'top2.13']
        ]
    },
    // A car with an eye on each side of a black line: the side that sees the line slows down.
    'follow-the-line': {
        packs: ['drv-dc-motor'],
        wiring: CAR,
        blocks: stack([
            [`event_when${D}begin`, ''],
            motor(1, 4, 5),
            motor(2, 6, 7),
            ['control_forever', `<statement name="SUBSTACK">${stack([
                ['control_if_else', `${value('CONDITION', equal(eye('tcrt5000-1'), eye('tcrt5000-2')))
                }<statement name="SUBSTACK">${stack([drive(40, 40)])}</statement><statement name="SUBSTACK2">${stack([
                    ['control_if_else', `${value('CONDITION', equal(eye('tcrt5000-1'), text(1)))
                    }<statement name="SUBSTACK">${stack([drive(5, 45)])}</statement>` +
                    `<statement name="SUBSTACK2">${stack([drive(45, 5)])}</statement>`]
                ])}</statement>`],
                ['control_wait', value('DURATION',
                    '<shadow type="math_positive_number"><field name="NUM">0.01</field></shadow>')]
            ])}</statement>`]
        ]).replace('<block ', '<block x="40" y="40" '),
        assembly: {
            version: 1,
            items: [
                {id: PLATE, use: 'plate-15x9', place: {at: [0, 43.75, 0], turn: TURNED}},
                sits('board', 'esp32-s3-devkitc-1', PLATE, 'top5.3', 'base'),
                sits('drv8833-1', 'drv8833', PLATE, 'top5.6', 'bottom'),
                sits('battery-4aa-1', 'battery-4aa', PLATE, 'top5.11', 'bottom', 90),
                sits('dc-motor-1', 'dc-motor', PLATE, 'bottom9.12', 'top.1', 180),
                sits('dc-motor-2', 'dc-motor', PLATE, 'bottom1.12', 'top.1', 180),
                sits('wheel-65+1', 'wheel-65', 'dc-motor-1', 'end', 'hub'),
                sits('wheel-65+2', 'wheel-65', 'dc-motor-2', 'spindle', 'hub'),
                sits('post+1', 'post', PLATE, 'bottom5.3', 'top'),
                sits('caster+1', 'caster', 'post+1', 'bottom', 'top.2'),
                sits('post+2', 'post', PLATE, 'bottom6.1', 'top'),
                sits('tcrt5000-1', 'tcrt5000', 'post+2', 'bottom', 'top', 90),
                sits('post+3', 'post', PLATE, 'bottom4.1', 'top'),
                sits('tcrt5000-2', 'tcrt5000', 'post+3', 'bottom', 'top', 90),
                sits('post+4', 'post', PLATE, 'bottom5.12', 'top'),
                sits('pen+1', 'pen', 'post+4', 'bottom', 'top'),
                // it drives to the viewer: the first tile lies under it, turned around
                ...route({at: [0, 0, 0], turn: [0, 1, 0, 0]}, 'straight', 'straight', 'curve-left', 'wave',
                    'curve-left', 'straight', 'straight', 'curve-left', 'wave', 'curve-left')
            ]
        }
    },
    // The dog walks on its legs and pushes a ball into a goal.
    'walk-the-dog': {
        device: DOG,
        blocks: stack([
            [`event_when${DOG}begin`, ''],
            eyeOfDog('left eye', 26),
            eyeOfDog('right eye', 80),
            word('Fetch!', 40),
            [`${DOG}_legs_walk`,
                field('DIRECTION', 'forward') + value('STEPS', number(8)) + value('SPEED', number(50))],
            [`${DOG}_animation_removeShape`, value('NAME', text('word'))],
            word('Goal!', 44),
            [`${DOG}_lights_setLamp`, colour('#00a040')],
            [`${DOG}_legs_wave`, value('TIMES', number(3))]
        ]).replace('<block ', '<block x="40" y="40" '),
        assembly: {
            version: 1,
            items: [
                stands('board', 'spotpear-s3-ai-dog', [0, 0, 0]),
                stands('sphere+1', 'sphere.40x40x40', [0, 0, 60], {material: 'plastic', color: '#f08c1a'}),
                stands('goal+1', 'goal.120x60x120', [0, 0, 230]),
                stands('wall+1', 'wall.136x50x6', [0, 0, 294], GOAL_NET),
                stands('wall+2', 'wall.6x50x120', [-65, 0, 230], GOAL_NET),
                stands('wall+3', 'wall.6x50x120', [65, 0, 230], GOAL_NET)
            ]
        }
    },
    // The Pybit follows a line until something is in its way: then it stops and its headlights turn red.
    'drive-the-pybit': {
        device: PYBIT,
        kit: 'microbit-pybit',
        blocks: withVariable('distance', stack([
            [`event_when${PYBIT}begin`, ''],
            headlights('#ffffff'),
            [`${PYBIT}_pybitCar_setWheelSpeeds`, value('LEFT', number(45)) + value('RIGHT', number(45))],
            ['control_repeat_until', `${value('CONDITION',
                `<block type="operator_and">${
                    value('OPERAND1', `<block type="operator_gt">${value('OPERAND1', text('') + variable('distance'))}${
                        value('OPERAND2', text(0))}</block>`)}${
                    value('OPERAND2', `<block type="operator_lt">${value('OPERAND1', text('') + variable('distance'))}${
                        value('OPERAND2', text(12))}</block>`)}</block>`)
            }<statement name="SUBSTACK">${stack([
                either(seesBlack('left'), [wheels(10, 50)], [either(seesBlack('right'), [wheels(50, 10)],
                    [wheels(45, 45)])]),
                measures
            ])}</statement>`],
            [`${PYBIT}_pybitCar_carStop`, ''],
            headlights('#ff0000')
        ]).replace('<block ', '<block x="40" y="40" ')),
        assembly: {
            version: 1,
            items: [
                {id: 'pybit', use: 'siyeenove-pybit', place: {at: [0, 0, 0], turn: TURNED}},
                {id: 'board', use: 'bbc-microbit', place: {to: 'pybit', spot: 'socket', by: 'edge', roll: 180}},
                stands('mat+1', 'mat.1200x1x800', [150, 0, -350], {picture: 'oval'}),
                {id: 'wall+1', use: 'wall.160x80x10', color: '#e8a33d', place: {at: [80, 0, -650], turn: TURNED}}
            ]
        }
    },
    // A ball rolls down a ramp, and the display shows what the camera sees of it.
    'watch-the-ball': {
        device: P4,
        wiring: LOOKOUT,
        blocks: stack([
            [`event_when${P4}begin`, ''],
            [`${P4}_camera_setup`, field('N', 1) + field('MODEL', 0) + field('PORT', 'CAMERA')],
            ['control_forever', `<statement name="SUBSTACK">${stack([
                [`${P4}_image_showFull`, value('IMAGE', `<block type="${P4}_camera_picture">${field('N', 1)}${
                    value('WIDTH', number(360))}${value('HEIGHT', number(640))}</block>`)]
            ])}</statement>`]
        ]).replace('<block ', '<block x="40" y="40" '),
        assembly: {
            version: 1,
            items: [
                stands('board', 'waveshare-esp32-p4-wifi6-dev-kit', [-160, 0, 90]),
                stands('display-1', 'waveshare-7-dsi-touch-a', [-30, 0, 90]),
                // it looks to the back
                {id: 'camera-1', use: 'raspberry-pi-camera', place: {at: [100, 0, 90], turn: [0, 1, 0, 0]}},
                {id: 'ramp+1', use: 'ramp.60x60x120', color: YELLOW, place: {at: [50, 0, -400], turn: TURNED}},
                stands('sphere+1', 'sphere.40x40x40', [5, 57, -400], {color: RED}),
                stands('block+1', 'block.20x50x80', [190, 0, -400], {color: BLUE})
            ]
        }
    },
    'talk-to-the-devkit': {
        packs: ['drv-ssd1306', 'drv-inmp441', 'c3-header-buzzer'],
        blocks: withVariable('loudness', stack([
            [`event_when${D}begin`, ''],
            [`${D}_ssd1306_setup`, field('ENGINE', 1)],
            [`${D}_mic_setup`, field('SD', 6) + field('SCK', 5) + field('WS', 4)],
            [`${D}_buzzer_setup`, field('N', 1) + value('PIN',
                `<shadow type="${D}_buzzer_menu_pins"><field name="pins">7</field></shadow>`)],
            say('Clap your hands!', 0),
            ['control_forever', `<statement name="SUBSTACK">${stack([
                setsVariable('loudness', `<block type="${D}_mic_loudness"></block>`),
                // the lit part and the dark part of the bar: nothing is cleared, so nothing flickers
                rect('', BAR.y, end, BAR.height, true),
                rect(end, BAR.y, '', BAR.height, false),
                ['control_if', `${value('CONDITION', `<block type="${D}_mic_clap"></block>`)
                }<statement name="SUBSTACK">${stack([
                    say('Hello!', 52),
                    [`${D}_buzzer_melody`, field('N', 1) + value('MELODY', text('C5:1 E5:1 G5:1 C6:2')) +
                        value('BPM', number(300))],
                    rect('', 52, '', 8, false)
                ])}</statement>`]
            ])}</statement>`]
        ]).replace('<block ', '<block x="40" y="40" ')),
        // [item, module, what it sits on, the spot there, the way it faces]
        build: [
            ['plate-15x9+1', 'plate-15x9'],
            ['board', 'esp32-s3-devkitc-1', 'plate-15x9+1', 'top5.4'],
            ['bracket+1', 'bracket', 'plate-15x9+1', 'top3.11', [0, Math.SQRT1_2, 0, Math.SQRT1_2]],
            ['ssd1306', 'ssd1306', 'bracket+1', 'side.2', [Math.SQRT1_2, 0, 0, Math.SQRT1_2]],
            ['buzzer', 'buzzer', 'plate-15x9+1', 'top8.9'],
            ['inmp441', 'inmp441', 'plate-15x9+1', 'top8.13']
        ]
    }
};

/**
 * Where everything sits.
 * @param {Array<Array>} build - of an example; instead of what it sits on, a place in the world
 * @param {function(string): string} idOf - the id of a wired part in the diagram, by its part
 * @returns {object} an assembly
 */
const assemblyOf = (build, idOf) => {
    const items = [];
    build.forEach(([name, use, on, spot, turn = [0, 0, 0, 1]]) => {
        const id = name.includes('+') || name === 'board' ? name : idOf(name);
        let place = {at: Array.isArray(on) ? on : [0, 0, 0], turn};
        if (on && !Array.isArray(on)) {
            const host = items.find(item => item.id === on);
            const joint = jointsOf(MODULES[host.use]).find(one => one.name === spot);
            const pose = posesOf({version: 1, items}, module => MODULES[module]).get(on);
            place = Object.assign({to: on, spot}, bestJoin(MODULES[use], turn, [0, 0, 0], pose, joint));
        }
        items.push({id, use, place});
    });
    return {version: 1, items};
};

const make = async (page, server, {device, kit, packs = [], parts: count, wiring, blocks, build, assembly}) => {
    const errors = await openEditor(page, server);
    await chooseBoard(page, kit ? `${device}-kit-${kit}` : device);
    if (kit) await page.getByTestId('makerblocks-variant-close').click();
    for (const pack of packs) {
        await page.evaluate(async id => {
            const {vm} = window.__makerblocksTestHooks;
            const found = await vm.runtime.packResolver({id, source: 'bundled'});
            vm.addBlockPack(found.pack, found.blocks, Object.assign({source: 'bundled'}, found));
        }, pack);
    }
    if (wiring) await page.evaluate(diagram => window.__makerblocksTestHooks.vm.replaceWiring(diagram), wiring);
    const awaited = new RegExp(`(?:${D}|${DOG}|${PYBIT}|${P4})_[a-zA-Z\\d]+_\\w+`, 'g');
    for (const [type] of blocks.matchAll(awaited)) await blocksOf(page, type);
    await addBlocks(page, blocks);
    await page.waitForFunction(all => {
        const {runtime} = window.__makerblocksTestHooks.vm;
        return all === 1 || (runtime.wiring && runtime.wiring.parts.length === all);
    }, wiring ? wiring.parts.length : count || packs.length + (kit ? 2 : 1));
    const parts = await page.evaluate(() => (window.__makerblocksTestHooks.vm.runtime.wiring || {parts: []}).parts);
    const made = assembly || assemblyOf(build, part => parts.find(one => one.part === part).id);
    const bytes = await page.evaluate(async items => {
        const {vm} = window.__makerblocksTestHooks;
        vm.setAssembly(items);
        return Array.from(new Uint8Array(await (await vm.saveProjectSb3()).arrayBuffer()));
    }, made);
    if (errors.length) throw new Error(errors.join('\n'));
    // The same project gives the same file, whenever it is made.
    const zip = await JSZip.loadAsync(Buffer.from(bytes));
    for (const file of Object.values(zip.files)) file.date = new Date(Date.UTC(1980, 0, 1));
    return zip.generateAsync({type: 'nodebuffer', compression: 'DEFLATE', compressionOptions: {level: 9}});
};

const main = async () => {
    const server = await serveBuild();
    const browser = await chromium.launch();
    try {
        fs.mkdirSync(OUT, {recursive: true});
        for (const [name, example] of Object.entries(EXAMPLES)) {
            if (process.argv.length > 2 && !process.argv.includes(name)) continue;
            const page = await browser.newPage();
            const file = path.join(OUT, `${name}.sb3`);
            fs.writeFileSync(file, await make(page, server, example));
            console.log(`wrote ${path.relative(process.cwd(), file)}`); // eslint-disable-line no-console
            await page.close();
        }
    } finally {
        await browser.close();
        server.close();
    }
};

main().catch(error => {
    console.error(error); // eslint-disable-line no-console
    process.exitCode = 1;
});
