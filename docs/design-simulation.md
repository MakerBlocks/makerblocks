# Design: the Simulation tab (2026-12-28)

A tab where a program runs without the board: robots move, sensors can be turned and set, displays show what the program draws.
Status: built up to "The world moves" below, and released since v1.4.0; the rest is design.

## Decisions (2026-12-28, the user)

1. **Two uses, equal in weight:** learning without a board, and checking and debugging a program before it is uploaded.
2. **2D and 3D.** The world is 3D. Any sensor or display in it can be popped out as a 2D control.
3. **The world moves by weight and force** (2026-12-29; before that: measured movement only). A robot whose movement was measured
   keeps its measurements, and they are what the physics is checked against.
4. The camera sees the simulated world, or a picture, a video or the webcam in its place.

## How it works

**The simulated part is the hardware, not the blocks.** The program is the Python the editor uploads. It runs in MicroPython
compiled to WebAssembly, with the board's own `makerblocks.py`, and pretend `machine`, I2C, screen and camera modules answer it.
Blocks, hand-written Python and translated MakeCode extensions so take the same way. `board-firmware/tests/fakes` already has
most of these modules.

**One worker per run.** The program runs in a web worker; the page keeps the world and the drawing. Stop ends the worker, so it
works for every program. `sleep` and the interpreter's own poll let messages in (button presses, pin changes, pause).

**A clock of its own.** `sleep`, `ticks_ms` and the movement read the simulated clock, which can pause, run slowly or run fast.

**One state, several views.** A part has one state in the simulation (a distance, a colour, a picture). The 3D view, the
popped-out 2D control and the program read and change that same state, so they cannot disagree:

| Part | In the 3D world | Popped out |
|---|---|---|
| Display | drawn on the board | large, with touch by mouse |
| Distance, light, temperature | comes from the world | slider; moving it overrides the world until "follow the world" is chosen |
| Motion sensor | the board is turned with the mouse | angles, and flat / on its side / upside down / shake |
| Button, potentiometer, joystick | clicked or turned on the part | the same control, larger |
| Motor, servo | turns | speed or angle, read only |
| Camera | sees the world | its picture, and the choice of world, picture, video or webcam |

A computer without 3D graphics gets the popped-out controls and a flat view from above only.

## Where parts sit: the assembly

The wiring diagram says what is connected, not where it sits. The assembly is saved beside it in the project:

- a tree of rigid groups; a part has a place and a direction in its group;
- parts plugged into a board or breadboard belong to its group; a part on loose wires is a group of its own, lying flat and
  facing as the board does, until it is turned or attached to something (a sensor on a servo's horn);
- kits bring a finished assembly;
- deleting a part deletes its place, as part and block are kept in step now.

Part files get two facts: which way the part looks (`front`), and how the axes of a motion sensor lie on the board (`axes`).

## Modules

A board, a part, a robot and a user's own construction are all modules, and a module can be made of modules (decided 2026-12-28).
Everything but the name is optional:

| Layer | Says |
|---|---|
| Connections | its pins, and which pin of which inner module each one reaches |
| Inner modules | which module, where it sits and which way it faces, in millimetres |
| Mechanics | joints between inner modules: fixed, hinge (with limits), swivel, slider; what drives a joint (a servo's spindle) |
| Shape | a 3D model or simple bodies, with named spots: surface (a screen), light, spindle, button, eye (a sensor), anchor, connector |
| Behaviour | one of the built-in behaviours, with its settings |
| Blocks | the id of the pack that has them, never a copy |

Rules:

- A fact has one home: a board's pins stay in `manifest.json`, a part's pins in `part.yaml`; a module points to them.
- The drawings of the Wiring tab are not to scale, so a module has sizes of its own in millimetres: x to the right, y up, z to
  the front.
- A part without a shape is a box with its drawing on top.
- As deep as a user can see, use or learn from; not every resistor.
- Behaviour has two halves: the device beside the program in the worker (an I2C read is answered at once), and the view on the page.
- A module from outside brings data only, never code: it chooses a behaviour and its settings.
- A finished construction can be saved as a module and used again.
- A module can have a fault on purpose (a bad contact), for lessons in finding it.
- The boards' hardware tests should run on the simulated board too; where the results differ, the simulation is wrong.

**First test:** the ESP32-S3-DevKitC-1 (chip, colour LED, button) with an OLED, a servo and a potentiometer. Second: the AI Dog.

## The constructor

Beams, plates, brackets, wheels and housings that snap together at their anchors; joints as above. Joints form a tree: a closed
chain (a four-bar linkage) needs a solver and is left out. A construction with wheels has no measurements: its movement comes from
the size and distance of the wheels and is marked "estimated". One with legs shows its poses only.

## The world

- Drawn in the editor: lines, boxes, spheres, cylinders, signs with a picture, lamps, a start and goal zones. The floor is a picture
  for the paint editor.
- Imported: glTF 2.0 binary (`.glb`), with textures and animation, for objects and shapes; `.stl` for shapes without either. Named
  nodes of a `.glb` can be a module's spots. There is a limit on size, and sensors see a simplified outline.
- Animated objects follow the simulated clock, so they pause with it and every run is the same. A robot moves by its motors only.
- A goal zone says whether the robot got there, for tests and classroom tasks.
- Walls and obstacles are what sensors see. One function answers all of them: a ray from a place in a direction gives the distance,
  the colour and the object it meets. A distance sensor sends a small cone of rays, a lidar a sweep around, a line or colour sensor
  a short one downwards; a lamp is seen by a light sensor when no object is between them.
- A surface can be hard to detect: soft for ultrasound, black or glass for a laser.

## Movement

Each robot has a table of measurements in its kit or board: what it was told, and what the real one did.

| Robot | Measured |
|---|---|
| Wheels (Pybit) | speed over the floor and turning rate at several motor speeds; how long it rolls on |
| Legs (AI Dog) | distance and turn of a step, per walk and speed; poses come from the servo angles |
| Arm (eArm) | how fast a joint moves; its place comes from the angles and the length of the parts |
| A loose motor or servo | its speed, or a standard value of its part |

Values between two measurements are interpolated. A robot nobody has measured says "not measured" and uses a standard value.
An optional setting adds the spread the measurements had, so that programs meet robots that do not drive quite straight.
What the table gives and what the physics gives are compared; where they differ, the measured robot is right.

## Circuits

1. **Levels:** high, low, floating, pull-ups; from the nets the wiring checks already work out.
2. **A small solver for steady currents:** supplies, resistors, LEDs, diodes, potentiometers, light sensors, transistors as
   switches. Gives an LED's brightness, a divider's voltage, and "80 mA: this LED would burn out".
3. **Time steps** for capacitors and coils.
4. SPICE is not planned: it is slow beside PWM and can fail to find an answer without a reason a child can use.

How far this is built: "Built: circuits and the parts of the catalogue". Time steps are not.

## MakeCode extensions

- The TypeScript is Python after the import, and runs.
- The C++ is built for WebAssembly at the import, and runs on the simulated pins, buses and clock: README.MakeCode.md, "MakeCode C++
  in the simulator". A block whose C++ may not work there says so and why (`lib/simulation/doubts.js`): on the block, in the import
  report and on the tab.
- A known I2C device answers with its registers, so any driver for it works.
- **Which part an extension works** is asked after the import and can be changed on its card (`containers/part-choice.jsx`): the
  three closest parts that are simulated, by the chip its texts and code name, then an I2C address in its code, then the kind
  of part (`lib/wiring/closest-parts.js`). Each says which of the three it is: only the same chip can be trusted.
- **The plain block** (`plain-block`) is the last choice: pins for a supply, I2C and four signals. It takes everything at any
  address no other part has and answers 0, and the tab says so.
- The part gets the pack's id as `extension` (docs/design-wiring.md).

## The camera

`makerblocks_camera.capture(width, height)` is the only way to a picture, so its source can be the world, a picture, a video or
the webcam. Webcam pictures stay in the browser: not in the project, not to the AI assistant, and a sign shows while the camera
is on. Built, see "the ESP32-P4 board and the camera" below.

## For debugging

- pause, slow and fast; a time line of pins, prints and sensor values;
- the block that runs now, and the block an error came from (TODO E6);
- modules and functions the chosen board does not have give the board's own error;
- each part is marked simulated, partly simulated or not simulated. Free memory, speed, radio and electrical noise are not the
  board's, and the tab says so.

## Experiment 1: MicroPython in the browser (2026-12-28)

Question: can a program with `sleep` or an endless loop be paused, answered and stopped on a site without special server
settings? **Yes.** The pinned MicroPython (483a622c44) was built with emscripten 7.0.5 in two ways. A test page ran it in a worker
with `boards/ESP32S3DEVKIT`'s modules and `tests/fakes`, without a shared memory or isolation headers.

| | Asyncify, Chromium 151 | JSPI, Chromium 151 | Asyncify, Firefox 153 | JSPI, Firefox 153 |
|---|---|---|---|---|
| Size, gzip | 214 KB | 153 KB | 214 KB | 153 KB |
| Start | 25 ms | 55 ms | 87 ms | 76 ms |
| `set_pin` and `sleep(200)`: a step | 200–204 ms | 200–204 ms | 200–201 ms | 200–201 ms |
| Input to output, loop without a wait (20 presses) | 4.7 ms, worst 5.0 | 4.4 ms, worst 5.0 | 7.0 ms, worst 9.0 | 7.0 ms, worst 8.0 |
| Pin interrupt | in `sleep` and in a loop | same | same | same |
| Pause in an endless loop; ten times the speed | works | works | works | works |
| Longest frame of the page during an endless loop | 17 ms | 17 ms | 18 ms | 18 ms |
| Python loop, 100,000 rounds | 14–22 ms | 6 ms | 61–63 ms | 25–26 ms |

Measured once each on a fast desktop computer. Not tried: Safari, a school computer, a display, a large program.

Asyncify works without a new browser feature, so it is the one to build on; JSPI can replace it where a browser has it.

## Built (2026-12-28)

`openblocks/packages/makerblocks-simulator` runs the program; the **Simulation tab** (`components/simulation-tab`,
`containers/simulation-tab.jsx`, `lib/simulation`) shows it.

- **Board:** ESP32-S3-DevKitC-1, with its colour light and BOOT button.
- **Parts:** push button, button module, LED, LED module, NeoPixel strip, potentiometer, servo, SSD1306 screen, buzzer, loudspeaker,
  INMP441 microphone, sound sensor. The tab names the wired parts it does not simulate.
- **Drawing:** each module from above, from its own shape and spots; the 3D view uses the same file.
- **Circuit:** wires and resistors in their line, pull resistors, floating pins, the current of an LED on one pin. The solver came later.
- **Program:** that of the code panel, with the text drivers of its extensions. A driver compiled for the board's processor is
  named as missing. The program goes on answering buttons and timers after its last line, as on a board.
- **Tested** with programs in the package's tests, and in the editor in a browser: typed code and blocks. Not compared with a real
  board yet: servo speed is from a data sheet, module sizes are approximate.

### A screen for the DevKitC-1 (2026-12-29)

The OLED's blocks (`drv-ssd1306`) are offered for the DevKitC-1 and the other S3 and C6 development boards. Their firmware has no
LVGL, so the compatibility layer has a second `makerblocks_screens` for them that draws with the driver's framebuf
(docs/design-driver-import.md, "Without LVGL"); the blocks that hand the drawing blocks to the OLED are not offered there. When a
wired screen stays dark, the tab says why: no power, SDA or SCL not wired or swapped, a program on other pins or at another address
(`src/screen-hint.ts`).

### Sound (2026-12-29)

A passive buzzer and a loudspeaker are heard (`src/sound.ts`, `src/pdm-port.ts`; on the page `lib/simulation/sound.js`):

- **Where it comes from:** the voltage between the two ends. PWM is a square wave of its pitch and duty; a pin switched by hand
  clicks; the sampled output (`makerblocks_pdm`) queues and plays its buffers at the simulated time, asks the program for more, and
  makes its own tone; an amplifier plays what `machine.I2S` sends over its three wires (`src/i2s-wire.ts`), of two channels the
  middle. The project's sounds are encoded as for an upload and lie in `/assets/sounds`.
- **To the page:** the worker works out 48,000 samples a second and sends them in pieces of about 20 ms with their simulated time.
  The page puts each on the sound card's clock, 80 ms later, so that one ends where the next begins; a piece that comes too late
  begins anew with a short fade.
- **Only in real time:** at another speed the tab says so. Pause and Stop are silent at once. Mute is remembered in the browser.
- **The card** shows the wave and the pitch. A loudspeaker straight on a pin is heard, with a warning of the current.
- **Left out:** the loudspeaker's own tone colour; analog amplifiers between pin and loudspeaker. A transistor between them is
  simulated.

### Microphone (2026-12-29)

The INMP441, the usual I2S microphone board, is a part (`inmp441`) with blocks (`packs/drv-inmp441`, plain MicroPython on
`machine.I2S`): loudness 0 to 100, louder than, a clap, record up to 10 seconds and play it on a sampled output.

- **Boards:** the four ESP32-S3 development boards. The microphone has I2S controller 1, the PDM output 0; the C6 has one only.
- **Loudness** is in decibels: 0 is about 34 dB (a quiet room), 100 about 94 dB, for a microphone as in its data sheet.
- **A clap** is a sound that is loud at once and over within an eighth of a second. The program hears only while it asks: a quarter
  of a second waits for it. After a longer pause what waits is dropped, so a melody the program plays is not taken for a clap, and
  a program that waits longer than that in its loop misses claps.
- **A recording** has 8,000 samples a second of 16 bits (16 KB a second) in pieces of 4 KB; when the memory is too small an error
  says so.
- **L/R** must be at ground: the blocks listen to the left channel. A pack's link names such pins (`ground` in blocks.json).
- **In the simulator** (`src/microphone.ts`) `machine.I2S` is a pretend one: an input gives samples as the simulated time makes
  them and drops the oldest when its buffer is full; an output takes its time, and is heard through an amplifier on its pins,
  the one of a board or the part MAX98357A; it begins with a quarter of a second of silence, as the real one does; it has no `irq`.
- **What it hears** is chosen in the part's card: a test tone that swells and fades, quiet, a sound file (its first minute, again and
  again), or the computer's own microphone; and a button claps. The sound sensor (KY-037, KY-038) hears the same: A0 swings
  around half the supply, D0 is high while it is loud. Nobody has compared D0's direction with a real one, and a program that
  waits for D0 with an interrupt gets none.
- **The MAX9814** (`max9814`, 2027-01-02) is the sound sensor's model with `chip: max9814`: its output rests at 1.23 V, and the chip turns
  itself down above 2 V of swing by up to 20 dB and up again in 4 s; GAIN and A/R do what the data sheet says. Its blocks
  (`packs/drv-analog-mic`) also work the sound sensor's A0. The simulated A0 is stronger than most real ones.
- **The computer's microphone** is on only while a program runs whose microphone is set to it, with a note that says so; Stop
  or leaving the tab lets it go. It needs https or localhost and the speed 1x. Its sound goes to the simulator's worker and
  nowhere else, and nothing of it, nor of a sound file, is in the project.

An example with the OLED, the microphone and a buzzer is in `docs/examples/simulator`.

## Built: the 3D view and the constructor (2026-12-29)

`src/assembly.ts` of the package says where everything is (no drawing, tested without a browser); `lib/simulation/world-scene.js`
draws it with three.js 0.187 (MIT), in a chunk that loads with the view; `components/simulation-tab/world-view.jsx` has the pointer
and the keys, `build-panel.jsx` the pieces.

- **Two ways to look:** 3D, or each part flat as before (a choice kept in the browser; also what a browser without WebGL gets). In
  3D a click on a part opens its flat control beside the world. Buttons are pressed and knobs turned on the parts too.
- **The assembly** is a list of items: the wired parts by their id in the diagram, and building pieces (`beam-5+1`; no part's id has a
  `+`). An item stands free (a place and a turn) or is joined: its anchor `by` on the spot `spot` of the item `to`, turned by `roll`. It
  is saved as `makerblocks.assembly` in the project and read back with a check. A new part gets a free place on the floor; when one
  leaves the diagram, what sat on it stays where it was.
- **What can be joined:** `anchor` spots (a row has `step` and `count`), a servo's `spindle`, a `knob`, and a `swivel`: a hinge or
  turntable turned by hand within its limits. A module without anchors has one at its base. A servo so moves everything that sits on its
  spindle.
- **Pieces:** beams with 3, 5, 9 and 15 holes, plates, angle bracket, post, turntable, hinge, wheel, ball, open box; holes 8 mm apart, in
  eight colours. They are module files as well (`modules/pieces`).
- **Snapping** keeps the way a piece faces as far as it can. What was changed stands on the floor again with its lowest piece.
- **Parts without a module** are plain boxes as large as their drawing.
- **Left out so far:** wires in 3D; saving a construction as a module; joining without a pointer (moving,
  turning and removing work with the keyboard); parts lie beside the board, also those plugged into a breadboard.

### Handles (2026-12-31)

Around the selected thing, as in other 3D programs. `lib/simulation/handles.js` says where they are and what a drag does (no drawing,
tested without a browser), `components/simulation-tab/world-handles.jsx` draws them over the canvas.

- **Turn:** three round arrows, below for around the upright axis, left and right for the two level ones. A drag shows two rings: over the
  inner one it turns in steps of 45°, over the outer one of 15°, outside them of 1°; with Shift always 45°. A ring seen from its edge is
  no ring: there the thing follows the pointer. What is joined has one arrow, around its joint; a plug has none.
- **Lift:** the cone above. What was lifted has `raised` in the assembly and keeps its height when it is moved or turned, until it is let
  down to what is under it, joined, or put down with D. A loose object of the world falls when the program runs; all else stays in the
  air (`isFixed`), unless "Stays where it is" is switched off.
- **Size:** squares on the corners, the edges and the top, for shapes of the world only (a ready-made object or an own model grows as a
  whole). The side opposite to the hand stays.
- **Move:** the thing itself is dragged as before, in whole millimetres, and says how far it went. With Shift it goes along one side only
  and snaps to nothing.
- Escape ends a drag and leaves everything as it was; each drag is one step to undo. Everything but the free angle can be done in the
  panel too, with numbers and by keyboard.

### Pictures and videos that stand (2026-12-31)

`picture.<w>x<h>x6` of the world: a framed picture for a camera in the world to see, also what a servo turns (it has an anchor at its
base). It shows one of the simulator's pictures (`pictures.ts`, the landscape at first), an own picture, or an own video; its shape
follows that of the file. Videos are kept in the project (`videos` of the assembly, up to 6 MB each, 5 at most), leave it with the last picture that shows
them, and stay in the browser: a run does without them (`forRun`). They play with the simulated time, as fast as the program runs; a file
that does not say how long it is just plays. The page draws them, so only cameras see them: to a colour or line sensor the picture has the colour
of its frame.

## Built: the world moves (2026-12-29)

Physics is MuJoCo 4.2.0 (`@mujoco/mujoco`, Apache-2.0), a WebAssembly file of 6 MB (1.8 MB compressed) that is loaded at the first
Run of a world with pieces or objects in it. `src/physics.ts` of the package describes the assembly to it and moves it on.

- **One clock.** The physics runs in the program's worker in steps of 2 ms of the simulated time, up to the program's time, at most
  8 ms at once. The program is never more than 40 ms (real time) ahead of it: on a slow computer the simulated time slows down, and the
  tab says how much. When nothing moves, no steps are made. After the program's end things get up to 10 s to come to rest.
- **What moves:** everything that is joined is one thing, with the weight of its parts; what sits on a servo's spindle turns against the
  servo and pushes back on it. Whatever is not fixed can slide, fall over, or tip because of what it carries. Pieces that were built
  into each other do not touch each other.
- **A servo** gives at most its data sheet's strength (1.8 kgf cm for the SG90), less the faster it turns, and stays behind when that is not
  enough; blocked for 0.3 s, its flat control says so. Without a pulse it only holds what its gears hold.
- **The world's objects** (`src/shapes.ts`): box, ball, cylinder, pyramid, bar, pole, wall, ramp, base plate with places to snap to, and a goal
  that says what is in it. An item's `use` has the size (`block.30x30x30`); `material` (`src/materials.ts`: weight and grip) and
  `fixed` are optional. Loose ones lie on what is under them; walls, ramps and base plates are fixed to the table unless told otherwise.
- **A gripper** (a piece) sits on a servo's spindle: 180 degrees opens its two jaws, less closes them, until they are stopped by what is
  between them. `scratch-gui/test/fixtures/robot-arm.sb3` is a robot arm with four servos on a 5 V supply of their own; its blocks take a
  ball from the table and put it in a box. The browser test loads that file and runs it.
- **Run starts from the arrangement that was built.** "Back to the start", building and editing go back to it.
- **Trials before this was built:** Rapier 0.21 sagged in the joints of an arm; MuJoCo held them. Two jaws that slide hold a ball, jaws that
  turn squeeze it out. A dog with the AI Dog's gait, one servo per leg, walks 2.5 to 3.5 cm a step and turns to the right side at any grip
  from 0.3 to 0.9.
- **Not compared with real things yet:** strengths, weights and grips are from data sheets and tables.

## Built: sensors, lights and motors (2026-12-29)

- **What sensors see** is one look into the physics (`src/senses.ts`): a cone of rays from the module's `eye` spot to the nearest thing,
  with its distance, colour, material and slant. A sensor looks when the program asks it, and every 50 ms for the page. Its card
  shows the reading, the 3D view a line to what it met. The reading can be set by hand instead ("What I set here"), also without 3D.

  | Sensor | Part | What it does |
  |---|---|---|
  | Ultrasound | HC-SR04 | 2 cm to 4 m, 15 degrees to each side; foam, and surfaces turned away by more than 40 degrees, give no echo |
  | Laser | VL53L0X | to 2 m on white and 0.5 m on black; looks through glass and ice |
  | Distance grid | VL53L5CX, VL53L7CX, VL53L8CX | 8x8 or 4x4 directions over 45 degrees (60 for the VL53L7CX), to 4 m on white and 1 m on black; its card shows all of them as colours |
  | Line | TCRT5000 | the infrared light that comes back from under it; DO is high over a black line |
  | Light | photoresistor module | the room's light and every lamp that nothing hides, in lux; more light gives less voltage |
  | Colour | TCS34725 | the surface in front in the light of its own LED and the room's, as the raw counts its driver reads |
  | Motion | PIR sensor | something that moves in front of it, for three seconds; here every moving thing counts as warm |
  | Magnet | reed switch, A3144 Hall sensor | a magnet close by; the A3144 feels one of its poles only |

- **Lamps:** a bulb and a spotlight with a colour and a brightness; the room's light goes from dark to twice the usual 300 lux.
- **Mats** lie flat and have a picture: lines to follow (oval, eight, crossing), stripes, colour fields, shades of grey, a target, a
  grid of 5 cm, one colour, or a picture of the person's own (at most 512 points wide, saved in the project). Sensors see the picture.
- **Tiles** make routes for line followers (`src/tiles.ts` draws them, `src/route.ts` says where they go): 30 cm squares with a line of 19 mm
  that leaves in the middle of a side. There are straight ones, curves and right angles to the left and right, branches, "left or right",
  a crossing, a roundabout, a wave, a zigzag, a gap, a colour field, start, finish, dead end and a white one, wide curves over two by two
  tiles, a ramp and a bridge. A click in the list
  continues the line from the selected tile, else from the nearest open end of its route; left and right are those of a robot that
  drives along. A dragged tile snaps to the side of the nearest one; a new one turns so that the lines meet, one that lay there keeps
  its way. "Whole route" moves, turns and removes all tiles that lie side by side; the width always changes all of them. Tiles stay
  things of their own in the assembly: nothing joins them but their places. Sensors see them as they see a mat.
  - *Looks:* each tile, or the whole route, is a line, a road with a dashed middle, walls without a line, or walls and a line. The colours
    of the line, the ground, the walls and the square on start, finish and colour field are free, and "Swap the two colors" makes a white
    line on black. Walls are 80 mm high, 20 to 300 on request. A new tile takes the look of the one it goes on from.
  - *Markers:* a green square before a crossing says where to turn, as in the rescue contests: left, right, or both for turning back.
  - *Ramp and bridge:* the ramp rises by a quarter of its width (75 mm at 30 cm, 14°). At a third (18°) a light car with its weight at the
    back tips over. A route goes on up there, over the bridge and below it; raised tiles stand on four legs.
  - *Courses* (`src/course.ts`): ring, figure eight with a bridge, a challenge, random ones (easy, medium, hard) and a random maze. A course
    takes the place of the tiles, and Undo brings them back. "Put the robot on the start" (`src/robot.ts`) finds the robot by its motors
    and its front by the sensors that look down; a robot without them drives towards its z side.
  - *Timing* (`src/race.ts`): the time starts when the robot moves and ends when its sensors are on the finish; a round course counts laps.
    The tab also says how often the robot lost the line; a gap does not count.
  - *Paper:* the browser's print window gets every tile in real size on A4 or Letter, with a ruler to check that nothing was scaled. A tile
    of up to 19 cm fits on one sheet, one of 30 cm takes four. Walls are dashed outlines to put blocks on.
- **Materials** that matter to sensors: foam swallows sound, glass and ice let a laser through, magnets pull steel and each other.
- **Motors:** a yellow gear motor (TT, 200 turns a minute and 0.8 kgf cm at 6 V) turns with the voltage its driver gives it: DRV8833,
  L298N (takes 2 V for itself), L293D or TB6612. Its strength falls with its speed. On a pin of the board it does not turn, and a
  note says why. A wheel on its shaft drives the car by its grip on the floor. Both ends of the shaft turn.
- **Pieces:** a wheel of 65 mm, a ball caster, and a pen that draws its way on the floor.
- **Goals** say after what time a thing got there. **Random start:** a thing can start up to 50 cm from its place, turned to any
  side; each Run draws lots again, so that a program does not only work once.
- `machine.time_pulse_us` measures a simulated pulse exactly, also when the computer is busy.
- **Tried:** with the real drivers of the VL53L0X, TCS34725 and HC-SR04; a car with two line sensors drives a lap of an oval mat of 120 by
  80 cm in about 20 s of simulated time, and rings of tiles with curves, waves and right angles.
- **Not compared with real things:** ranges, cones, strengths and speeds are from data sheets, sellers' pages or estimates.

## Built: ready-made objects and own 3D models (2026-12-29)

- **Ready-made objects** are module files (`modules/objects`), drawn for this project, so nobody else's licence applies: traffic cone, cup,
  drinks can, bottle, book, crate, gate, bridge, stairs, table, tree and house. A cup and a crate are hollow: things fall into them.
  An item's `use` has the longest side (`cup.64`), and the whole object grows with it. A module file with a `material` is such an object;
  `fixed: true` makes it stay where it is.
- **Own models:** "My own 3D model…" in the World list reads a `.glb`, a `.gltf` in one file, or an `.stl` of up to 6 MB and 200,000
  triangles, with its colours and textures. A glTF file counts in metres, an `.stl` in millimetres with z up; a model whose longest
  side is under 5 mm or over 500 mm comes in with 100 mm. Nothing is fetched and nothing leaves the browser: a model that needs other
  files is refused, as are those compressed with Draco, Meshopt or KTX2.
- **The file goes with the project**, in `models` of the assembly, as long as something in the world is made of it. Whoever gives a project
  away gives the model away too.
- **What a model is for the physics and the sensors** (`src/outline.ts`): up to 24 convex bodies, each with the average colour of its
  surface. MuJoCo takes a mesh as its convex hull, in which a cup has no inside. So each connected piece is cut into cells at its own flat
  sides, and the cells are joined again as long as that fills in hardly anything. Small dents and holes are lost. The weight is that
  of the bodies in the chosen material.
- **Animation:** the first one in the file plays over and over with the simulated time, pauses with it, and pushes what is in
  its way. Its moving parts are bodies that nothing can stop (MuJoCo's `mocap`), up to 60 s at 20 places a second. An animated model
  stays where it was put. The shape of a figure with a skeleton is that of its first moment; only its picture moves.
- **Run leaves the building panel**, which shows everything at the start.
- **Left out:** places in a model to snap things to, joints in a model, saving a construction as a module, and robot
  descriptions (URDF, MJCF).
- **Tried:** with a mug, an arch, a mill and simple shapes made for the tests, not with models from shops or exchanges.

## Built: boards with LVGL, the AI Dog (2026-12-29)

A board whose firmware draws with LVGL runs with LVGL itself: `makerblocks.py`, `makerblocks_draw.py` and the board's screen driver are
the firmware's files, unchanged, and what they send over I2C is the picture.

- **Two builds** by `scripts/build-wasm.sh`; the page loads the one the board needs. LVGL, its binding, our patches, fonts and picture
  type are those the firmware pins, at the dog's 16 bits per pixel; the licences are in `wasm/LICENSES.txt`.

  | | Without LVGL | With LVGL |
  |---|---|---|
  | `.wasm` | 621 KB, 204 KB gzip | 2214 KB, 637 KB gzip |
  | Its loader | 106 KB, 27 KB gzip | 107 KB, 27 KB gzip |
  | Start to the first printed line, Node (first run; later ones) | 53 ms; 9 ms | 64 ms; 7–10 ms |
  | A click on Run to its end, for a program of one line, Chromium, local server | 94–129 ms | 134–176 ms |

  Four runs each on a fast desktop computer that was busy with other work. `init_display()` takes 50–70 ms more.

- **Code for the board's processor:** a function marked `viper` or `native` runs as bytecode, which gives the same result, slower.
  Assembler (`asm_thumb`, `asm_xtensa`) does not run.
- **LVGL's event loop** is a timer that never ends. It does not keep a finished program running; an animation does, until it is over.
- **A module file** can also say: `seen`, the side of its flat drawing (`above`, `front`, `left`, `right`); `arm`, what turns with a
  spindle; `settings`, the board settings its firmware reads, each with the value that stands for "nothing chosen".
- **A look** (`look` in a module file, `src/looks.ts`) is drawn in the 3D view in place of the module's `shape`. The `shape` stays what
  the physics, the sensors and the flat drawing use, so a detailed look costs them nothing. A look is a list of parts: the bodies of a
  shape, a `plate` (round corners, holes) or an `outline`, printed text (`print`), a wire mesh (`grille`), and `use`, which stands for
  all parts of a file in `modules/looks`. `round` rounds edges, `finish` is `matt`, `satin`, `gloss`, `metal` or `glass`, `count` and
  `step` make a row. What is below 0 (legs, pins) goes into the board or table that the module sits on. In the frame of a part y is up
  out of its face; `axis` turns it, `[0, -1, 0]` onto an underside, where x is then to the left.
- **Looks are drawn for this project.** Photos serve only as a reference and are not in the project. The head of each file says where
  its sizes are from: a data sheet, a measurement, or a photo with something of known size in it.
- **The AI Dog:** the SH1106 screen (132 columns of memory, the glass the other way up), four leg servos (`board/leg-front-left` and so
  on), the status light, the two lights of the lamp, the speaker, the microphone, and the battery, whose voltage is set with a slider. What its front view does not
  show has a control of its own. Its board settings for the screen are used.
- **Measures:** the leg is measured (20 mm tall, 10 mm wide at the top, 3 mm at the toe). The hip is taken as the middle of the top
  circle, 15 mm above the floor. The body, the places of the lights and the battery are estimated.
- **It walks:** there is no table of steps. The program of the firmware turns the four servos, and the physics does the rest: the toes
  hold on to the floor, or slip. A board with servos of its own always has physics, also with nothing else in the world. Simulated: 4
  steps forward at speed 50 or 100 are 7 to 9.5 cm, 4 backward 5.5 to 9.7 cm, 4 turning steps 114 to 166 degrees to the side asked for.
  It stays upright, also when it sits, bows, lies down or waves.
- **Estimated for the walk:** the grip of the toes (0.6; from 0.35 to 0.9 the dog walks alike) and the weight (89 g, from the volume of
  the body). Once a real dog's steps are measured, these two are to be corrected.
- **Example:** `docs/examples/simulator/walk-the-dog.sb3`, the dog pushes a ball into a goal. The browser test runs it.
- **Tried:** drawing, text, shapes that glide, sprites with costumes from files, pictures, poses, steps, waving, single legs, lights,
  battery, tones, the microphone's level and a recording, light and deep sleep, an error in the program. Not compared with a real dog.
- **Not simulated:** Wi-Fi, Bluetooth and the radio, which answer as in the firmware's tests; the touch
  button, tail and fan that some versions of the dog have; the choice of an SSD1306 screen, which shows a shifted picture here.

## Built: boards made of shared components (2026-12-29)

- **Three layers:** looks (`modules/looks`: only how something is drawn), components (a module with a behaviour: a side button, a
  screen, an LED) and boards or parts, which are components in their places with their connections. Whatever has the same button has the
  same press.
- **A module in a module** has `at`, `axis` (where its own up points) and `yaw`, and can have modules itself. Its device is
  `board/<name>/<name>`. In `connect`, `{ pin: DIN }` stands for whatever that pin of the module around it is joined to.
- **A button's `cap`** is a look of its own that goes in by `travel` while it is pressed. Without it the cap is round and black.
- **The flat drawing** shows a button, a knob or a screen only where it faces the person. What faces another side (`seen`) has a control
  of its own there.
- **A colour screen** (`src/colour-screen.ts`) answers the commands the ST7735, ST7789 and GC9A01 families share: area, pixels, order of
  the memory, inverted colours, sleep, on and off, reset, backlight. The board's own driver fills it over `machine.SPI`. Its module file
  says how large the controller's memory is, which part of it the glass shows, and the order of its colours. Not simulated: colours of
  other than 16 bits, reading back, scrolling, voltages and frame rates, the time the bus takes.
- **The C3 MiniTV** is the first board like that: a 1.44" screen, K1, K2 and BOOT as three side buttons, and the LED on IO11. RESET is only
  drawn. Its firmware's LVGL swaps the two bytes of each colour itself (`LV_COLOR_16_SWAP`), the simulator's does not, so
  `scripts/bundle-boards.mjs` changes that one line of its driver.

## Built: the boards with pins and no colour screen (2026-12-29)

- **Seven more boards:** ESP32-S3 N8R2, Freenove ESP32-S3 WROOM Lite, YD-ESP32-S3, ESP32-C6-DevKitC-1, nanoESP32-C6, MakerGO
  ESP32-C3 SuperMini and the ESP32-C3 with a 0.42" OLED. The ESP32-S3-DevKitC-1 is made of the same components now.
- **Later (2026-12-31):** the XIAO ESP32-S3, with a smaller push button and an orange LED, and the ESP32 DevKit (ESP32-WROOM-32E),
  drawn as Espressif's DevKitC V4 with the two LEDs that boards like it have; the board setting says which of them lights.
- **Shared components:** the small push button, colour LEDs in three sizes, a blue LED, the 0.42" OLED; and only as looks: the ESP32
  module, the USB-C socket, voltage regulators, chips, diodes, capacitors, soldered pins, empty holes.
- **Firmware:** `src/boards.json` says which firmware a board runs. Boards that share one in life share it here.
- **What works on them:** pins, the LED and the BOOT button (the Freenove board's blue LED on IO2 as well), and the OLED. RESET, the
  lights for power and for the serial line, and the USB sockets are only drawn.
- **Which way up:** as the print or the picture on the screen is read. The OLED's data sheet has its cable below the picture, and the
  cable points to the USB socket, so that is at the bottom.
- **The 0.42" OLED** is an SSD1306 that is written page by page, so it has the behaviour `sh1106` with 128 `columns`.
- **Rows of pin names:** `print` takes a list, one text a `step` after the other.
- **Not compared with real boards.** Sizes come from drawings with measures and from photos; each module file says which.

## Built: the boards with a colour screen (2026-12-29)

- **Six more boards:** LilyGO T-Dongle S3, SpotPear's 1.28" box and 1.43" AMOLED, Waveshare's ESP32-S3-Touch-LCD-1.69, LilyGO T-Watch 2020
  V3 and T-Watch S3. The firmware of the T-Dongle and of the box was tested on real ones; the AMOLED, Waveshare's board and the watches have
  never run on hardware, so the simulation shows what the firmware does, not that it is right.
- **A touch screen** is a component of its own over the screen, with a spot of the kind `touch`: the pointer is the finger, in 3D and in
  the flat drawing; Enter and the space bar touch the middle. `src/touch.ts` is a CST816 or an FT6336. Gestures are named as the person
  makes them. One finger only.
- **Round and rounded screens:** `corner` of a `surface` or `touch` spot says how round its corners are; half the width makes a disc. The
  program still draws all pixels, as on the real one.
- **An AMOLED** has no pin that tells commands from colours: they come in frames of four bytes and more, and a command sets the
  brightness.
- **The motion sensor** (`src/tilt.ts`, a QMI8658 or a BMA423) follows how the board lies in the 3D world, or two sliders, and a button
  shakes it. It does not feel how the board speeds up. `axes` says how the chip sits; for Waveshare's board and the watches that is taken
  from their firmware, which nobody has tried.
- **The clock** starts with the time of the computer and goes with the simulated time.
- **The power chip of a watch** (AXP202, AXP2101) has the battery, the crown and switched supplies. What such a supply feeds has
  `{ module: crown, out: SPEAKER }` in its `connect`. Switching the watch off is not simulated.
- **Vibration** is shown as a strength. **The codecs** ES8311 and ES7210 know volume and mute, nothing else.
- **Controls of their own** in the flat view: what is inside the case (battery, motion sensor, clock, speaker, microphone, vibration motor),
  and buttons and lights that the drawing does not show.
- **`start`** in `scripts/bundle-boards.mjs` is what a firmware's `_boot.py` does before the program and the simulation needs.
- **Not simulated:** memory cards, the watches' microphone, infrared light and LoRa radio, the PWR button of the box and of the
  AMOLED.

## Built: circuits and the parts of the catalogue (2026-12-29)

- **The solver** (`src/electric.ts`) works out steady voltages: supplies, pins, and what each device says it is between its pins (`links`:
  a resistance, a resistance with a voltage of its own such as an LED, or a voltage against ground). It solves again until every diode
  and transistor has found its state. A circuit that remembers (two gates in a ring) keeps its state.
- **Groups:** only what is joined is solved together, and only when something about it changed.
- **PWM** is solved for each half of the pulse, so that an LED behind a transistor has the right current and brightness, and a measured
  voltage is the average. Up to three pulse trains in one circuit.
- **As switches:** transistors, MOSFETs, optocouplers and relays conduct or do not. Diodes and Zener diodes take a fixed voltage.
- **At rest only:** a capacitor is a gap and a coil is a wire; the tab says so. Smoothing, filters, oscillators and amplifiers with
  feedback are not simulated. That needs time steps.
- **Bare sensors** (thermistor, flex sensor, force sensor) are resistors that change, for dividers of the person's own.
- **Chips** (`src/logic.ts`): gates, decoders, shift registers and counters act on their inputs; a shift register gets every bit of an
  SPI message. Multiplexers join their channels. An LM358 only compares; as an amplifier it is marked as not simulated.
- **A 555** (`src/timer.ts`) is recognised in its two usual circuits, from the resistors and the capacitor around it. A program that
  counts its pulses with an interrupt hears of every edge.
- **I2C** follows the wires: a chip is found also behind a small resistor, a level shifter or an open channel of a multiplexer, and a
  part may have several chips.
- **Sensors with registers** (`src/climate.ts`, `src/clock-chip.ts`, `src/one-wire.ts`): BME280, BMP280, AHT20, SHT3x, DS1307,
  DS3231, DS18B20 and DHT11/22 answer as the real ones do, tested with the drivers that the blocks fetch.
- **Sensor boards with a voltage** (`src/gauges.ts`): typical curves, not measured ones. The screw sets when the digital output
  switches. One whose supply is too low says so. An ACS712 measures the current of its circuit.
- **What is around a sensor** (`src/quantities.ts`: temperature, humidity, pressure, water, gas, bend, force) is set with sliders on its
  card. The 3D world has none of it.
- **What a hand moves** (`src/inputs.ts`): a joystick leans to where it is dragged, in 3D and in the flat drawing, and a click presses
  it. A rotary encoder closes its contacts in the order of its direction. A 4 × 4 keypad joins rows and columns; several held keys
  give the wrong ones that a real one gives, too.
- **Bus helpers** (`src/bus-parts.ts`): a PCF8574 with its weak high level and its INT, a TCA9548A, a level shifter that carries a level
  both ways.
- **Infrared** (`src/infrared.ts`): the receiver hears a remote control with 21 buttons (NEC) and an infrared LED of the same circuit
  at 33–43 kHz.
- **Pulses with an exact length** (infrared, encoder; `isExact`): the clock waits at each edge until the program knows of it, so that the
  computer's speed does not change what a program measures. An interrupt's function has 20 ms of real time to answer.
- **Serial lines** (`src/serial.ts`): `machine.UART` between two pins, and to an HC-05, whose phone is a text field. At the wrong speed
  there are wrong letters. Bytes arrive at once: how long they take is not simulated.
- **A 28BYJ-48** (`src/stepper.ts`) follows its coils in half and whole steps, turns what is on its shaft, and loses steps when they come
  faster than 0.75 ms for half a step (estimated).
- **A microSD card** (`src/sd-card.ts`) of 32 MB on SPI, empty and formatted at each start.
- **Displays of lamps** (`src/lamp-displays.ts`): a TM1637 clock display hears its two wires and answers each byte, MAX7219 matrices pass
  their bits on in a chain, an HT16K33 answers on I2C with the odd wiring of its matrix. Blinking is not simulated. Which way up a
  MAX7219 module shows its picture is assumed: row 1 at the top, bit 7 on the left.
- **E-paper** (`src/epaper.ts`, `src/epaper-panels.ts`): the driver HATs with the 31 panels of the e-paper blocks, run by their driver as
  it is. The simulator has the two families of controllers, with full, quick and partial refreshes, deep sleep and BUSY. The panel
  has its true size in 3D, its long side across; how a real one lies to its cable differs. The picture comes at the end of the
  refresh, without the flicker, and the times are typical ones. Each run starts with a white sheet.
- **A colour screen as a part** (`st7789`, 2027-01-02) is the boards' own `colour-screen` with the size, colours and backlight of the part's settings
  (`src/tft-panels.ts`, the same table as in the blocks' driver). Its glass has its true size beside the strip with its pins, its long side across. Which way up a
  real one shows its picture is not known. A screen that gets a picture while its backlight is off says so.
- **Open-drain pins** only pull down: without a pull resistor a high level is a floating pin.
- **Consequence:** an LED without a resistor pulls down the voltage of its pin, and other parts on that pin get less, as in life.
- **Models** are drawn from data sheets, and from sizes read off photos where there is no data sheet; each file says which.

## Built: the eArm (2026-12-29)

- **A module on a spindle:** inside a module, `on: <name>` puts an inner module on the spindle of one before it in the list. Its `at`
  is given in the outer module, for that servo at 90 degrees. So the four servos of the eArm (`siyeenove-earm.yaml`) sit on each
  other: `base`, `rear-arm`, `forearm`, `gripper`. In the physics they are a chain of hinges, in 3D they are drawn on each other, and
  in the flat view each has a card.
- **`armLook`** is how what turns with a spindle is drawn in 3D; `arm` stays its plain shape. **`gearedTo`** with `ratio` is a spindle
  that another one turns by gears: the gripper's wheel of 16 teeth turns the claws of 12, 4/3 as far. They meet at about 23 degrees.
- **Its joysticks** are the catalogue's, turned round, so that their voltages rise to the left and up as on the real one.
- **Tested:** the joints with and without weight, the joysticks, the buzzer, and a wooden block lifted from a post and let go.
- **Shared looks:** the servo (`servo-9g`) and the joystick are drawn alike in the arm and as parts of the catalogue.
- **Not checked on a real arm:** which way joints 2 and 3 turn. The maker's program and drawing agree: more degrees raise the rear arm and
  lower the forearm. The guide's text says the opposite for the rear arm. The torque is that of a data sheet.
- **Not simulated:** the battery, its lights and the switch, only drawn: the arm always has power. The plate with the joysticks is loose
  in reality; here it is one piece with the base.
- The firmware lets the gripper go 40 seconds after its last move. So a program that moved it goes on for that long after its last line.

## Built: the micro:bit (2026-12-29)

- **Its modules:** MicroPython for the micro:bit has modules of its own (`microbit`, `music`, `audio`, `radio`, `neopixel` …).
  `python/microbit` in the simulator's package stands in for them, written after its C sources; pictures, letters, tunes and sounds are the
  firmware's own (MIT License, notices in the files). `scripts/bundle-boards.mjs` bundles them as `BBCMICROBIT`.
- **Without a pin between:** those modules ask what sits on the board by name: `_sim.ask("heading")` goes to the first device with an
  answer of that name (`answers` in `src/devices.ts`). The devices are in `src/microbit.ts`, `src/tilt.ts` and `src/microphone.ts`.
- **Pins** have the numbers printed on the edge. A pin that the display, a button or I2C uses refuses other uses, as on the real board.
- **Display:** 25 lamps with ten strengths, scrolling and animations at the firmware's speed. The same lamps measure light.
- **Touch:** the logo feels a finger. So do the rings P0 to P2, or a wire to GND.
- **Motion:** gestures are told as the board's runtime does it (CODAL): the same samples, limits and pauses. The compass takes the back of
  the 3D world for north and is calibrated from the start.
- **Sound:** the speaker and the pin P0 play tones, tunes, own samples, and the sound effects, which `src/sound-effect.ts` makes after CODAL.
- **Radio:** the person is a second micro:bit on the same group. A packet that comes while the radio is off or its queue is full is lost.
- **It lies tilted by about 4 degrees** on a floor, on its battery socket, as a real one does.
- **Always a V2,** also when the V1 is chosen: the tab says so. Not simulated: speech, the file of the log (its rows are printed when
  mirroring is on), and what lighting the lamps does to the pins they share.
- **Typical, not measured:** how light, loudness and the earth's field become numbers. **Not compared with a real board:** the sign of
  the y axis (taken from CODAL: positive with the logo up).
- **Sizes:** the whole and the heights from the maker, the rest measured in photos.

## Built: the Pybit, a car that a micro:bit plugs into (2026-12-29)

- **Parts can be made of devices too,** not only boards: whatever a part's module has in `modules` is a device `<part>/<name>`
  (`pybit/sonar`), and `{ pin: P14 }` in its `connect` is whatever the wiring joins to that pin of the part. Such a part and what is
  hidden on it have cards of their own.
- **Plugs:** a `connector` spot has the name of the part's header in the catalogue. What the wiring diagram plugs into something also sits
  there in the 3D world, and can be pulled out and put back in Build.
- **On the car:** two gear motors with wheels, three line sensors with their lamps, an HC-SR04 on its socket, an infrared receiver, two WS2812
  lights underneath, and the helper chip (`src/pybit.ts`), which works the motors and the headlights and measures the battery.
- **From the maker:** the wheels (53 mm), the whole car (97 x 117.5 x 70 mm), 120 turns a minute, what the line sensors say (1 on
  white). The places are read off the maker's drawings, the registers off its MakeCode extension.
- **Estimated:** the voltage at which the motors turn that fast (6 V) and their torque, how far the line sensors see, what counts as an empty
  battery, which of the two lights underneath is the first. **Never compared with a real car,** nor its speed.
- **Not simulated:** its three servo sockets and sensor sockets (the catalogue has no pins for them), the switch, the lamp's
  blinking when the battery is low. A battery does not run down. The compass of a micro:bit that stands upright points nowhere.

## Built: drawn looks for the first parts too (2026-12-29)

- The 23 parts that were there before the library (LEDs, buttons, motor drivers, the 0.96" OLED, the first sensors, …) are drawn like the
  rest, from the same shared looks. What only a board uses and nobody sees has none, and the AI Dog still has its simple shape.
- **Other than before:** the reed switch is the bare glass tube of the catalogue, no board; the button of `button-module` sits on a board of
  18.5 x 15 mm; the microphone of the INMP441 is underneath; the colour sensor is where Adafruit's board has it.
- **Estimated:** the places of the small parts on the L298N, the VL53L0X and the TCRT5000 board, and the whole board of the VL53L5CX.

## Built: the I2S loudspeaker (2026-12-31)

- **The part** `max98357a` is the amplifier's board with a small loudspeaker at its screw terminal; `packs/drv-i2s-speaker` has its
  block. It plays what `machine.I2S` sends over BCLK, LRC and DIN, and is silent without power, while SD is low, or on other pins.
- **Left out:** GAIN changes nothing, and a supply of 3.3 V is as loud as 5 V. It plays the middle of the two channels.
- **Estimated:** the board's size (19.4 x 17.8 mm) and the places of its parts are after the common board, the loudspeaker is one of
  28 mm.

## Built: the Bluetooth adapter (2026-12-31)

- **The part** `bluetooth-adapter` is a second board with the firmware in `bluetooth-adapter/`, for the pack `packs/bluetooth-sound`. That
  firmware does not run here: `src/bluetooth.ts` answers its commands on the serial line in the same words, and plays what comes over I2S
  while something is connected, as loud as `volume` says.
- **A speaker and a headset** that only exist in the simulator are always found, in this order. The card under the board says what the adapter
  does, and has the headset's buttons. The board's blue light shows it as the real one does.
- **Times** for connecting and pairing are about those of a small speaker on 2026-12-31. A search takes as long as the program asks for.
- **Left out:** pairings are gone when the program starts again, no connection fails or breaks off, `play`, `wire` and `test`, and the
  speaker's own volume.

## Built: the ESP32-P4 board and the camera (2026-12-29)

- **The board** (Waveshare ESP32-P4-WIFI6-DEV-KIT): its 23 pins, BOOT, the microphone and a loudspeaker at the SPK socket (its ES8311),
  and the slot for a memory card. The network, USB-A and I2C sockets are only drawn.
- **Parts on a ribbon cable:** the displays 7-DSI-TOUCH-A (720x1280) and 10.1-DSI-TOUCH-A (800x1280) with their touch panels, and the
  Raspberry Pi Camera Module 1, 2 or 3, are parts of the catalogue. One wire stands for the whole cable; `ribbons` in the module of
  a board says which pins are in it, and a part names them `RIBBON.SCL`. A display also needs 5V and GND.
- **Memory card** (`src/sd-card.ts`): a FAT card of 32 MB, empty at each start of a program. The BOX and the T-Dongle have it too. In its
  card it can be taken out and put in. Files on it have no real times.
- **The camera** (`src/camera.ts`): the worker asks the page for each picture (`wanted` in the camera's state), the page answers with
  `frame`, and the program's clock stands still until then. A page that needs longer says so once a second; after three seconds of
  silence the picture is black and a note says why. The page's side is `lib/simulation/camera-eyes.js`:
  - *the 3D world*, drawn a second time from the `eye` of the camera's module, also when the parts are shown flat;
  - *a picture* or *a video* from a file. A picture is held into the view as a whole, a video fills it; it goes on with the program;
  - *the computer's camera*, on only while a program runs. While the browser asks for it the program waits.
- **Any board can have a camera:** a module with `behaviour: { is: camera }` and an `eye` spot. The firmware's side is
  `python/makerblocks_camera.py`, so far for the ESP32-P4 only.
- **QR codes** are read by quirc, which the firmware uses too. **Faces and hands are not recognised:** the person puts a frame into
  the picture where one is and chooses what the hand shows; `makerblocks_vision` gives the program those. The card says so.
- **What a camera sees** is Raspberry Pi's angle less what the firmware's drivers cut off: 34.6 x 34.6, 62.2 x 48.8 and 56.8 x 34.6 degrees.
  A program gets the middle of that in the shape it asks for.
- **The camera stands in a small stand of our own**: on the edge of its 1 mm board it would fall over once the program runs.
- **Estimated or left out:** which end of the displays is up; one finger only (the mouse); the off-centre cut of Camera Module 1; blur, noise
  and exposure. The displays were never tested on a real board, the camera was, but not compared.

## Built: streams, the web and card modules (2026-12-31)

- **Native modules of packs:** a `.mpy` with machine code does not load in WebAssembly, so `makerblocks_dsp` and `makerblocks_mp3` are
  compiled into both builds from the same C files (`scripts/micropython/modules/sim_natmods`). `BUILT_IN_MODULES` names them, and the tab
  does not say of them that they cannot run.
- **The web:** the board is in a Wi-Fi network from the start. `python/socket.py` takes the request a program writes to a web server and
  the browser fetches it (`src/web.ts`); `http` is tried as `https` when the page may not read `http`. No cookies and no referrer go
  along. A server has to let web pages read it (CORS); where one does not, the tab says so and why. The web blocks work by the same way
  (`python/requests.py`). Nobody can visit the board, so a shared stream has no listeners.
- **Why a site gives nothing** (2027-01-01): a browser does not tell a page. `src/web.ts` asks a second time without wanting to read
  the answer (`no-cors`, `HEAD`): if that comes back, the site is there and refuses; else nothing answers, or not over https. Names and
  addresses of a home network, a computer that is offline, connections that are not for web pages, and sending are known without asking.
  The message `blocked` brings host and reason to the page (`web-notes.jsx`), once each. Not planned: a relay server, visitors of
  the simulated board, messages between simulated boards; such programs are tried on a real board.
- **The radio blocks** run again: the boards' own `espnow.py` had taken the place of the stand-in and stopped them with an error.
- **Card modules:** `machine.SDCard` with pins finds the card module that is wired to these pins.
- **Examples:** `listen-to-the-radio`, `music-lights` and `walkie-talkie` in `docs/examples/simulator`; the browser test runs them.
- **Tried:** MP3 over a playlist, a real station for 8 s (its position kept up with the clock), a recording of the microphone onto the card
  and back. **Not simulated:** the other board of a link, metadata inside a stream (the browser would have to ask for it with a header most
  servers refuse).

## Built: keys, gestures and several fingers (2027-01-01)

A mouse presses one thing at a time, so K1 and K2 of the C3 MiniTV could not be pressed together.

- **Keys** (`lib/simulation/keys.js`, `use-keys.js`, `components/simulation-tab/key-field.jsx`). A target is what one key does: `button-1`, or
  `keypad-1:5`, `joystick-1:left`, `board/touch:swipe-up` for a device that has several. Only the choices of the person are saved, as `keys` beside the
  assembly: `{target: code}`, null for none; the code is the key's place on the keyboard (`KeyQ`), so an input method does not matter, and the label is
  the letter of the person's own layout. Without a choice, the devices with a single button get `Digit1` to `Digit9` in their order, except a digit
  that was given to something else. Keys are no step to undo, and changing one does not reset a running world.
- They are heard while the program runs and the tab is open, not in a field, not with Ctrl, Alt or Cmd, and not while building. Leaving the window lets everything go.
- **Gestures** (`gesture-card.jsx`, `TOUCH_GESTURES` and `Finger` in `src/touch.ts`): `{gesture: 'swipe-up'}` sets a finger going in simulated time; the
  chip makes a gesture of its way as of a person's. A touch by hand ends it. The CST816 tells of a gesture for about 50 ms, as a real one did
  ([design-events.md](design-events.md)); it used to do so until the next touch.
- **Several fingers in 3D:** `world-view.jsx` keeps what each pointer holds.
- **Turning** (`turnTo` in `world-scene.js`): a click on a name below the view tries turns around the board, then from lower and higher, and takes the smallest from which
  at least three quarters of the best view of the button is seen. Nothing moves if it is seen well already.
- **A register is read in one go** (`i2c_read_mem`). Before, a timer that read the same chip could come in between, and the program got zeros.
- **Not built:** pinching (one finger per chip so far), and a list of movements for the micro:bit.

## Order of work

1. The module format; the run, its clock and controls; pins, buttons, LEDs, potentiometers, servos and an I2C screen as 2D controls
   made from the modules. Then circuit steps 1 and 2.
2. Displays.
3. The 3D view and the assembly (built); a board that is turned, with its motion sensor (built).
4. The world: walls, floor pictures, light. Pybit (built, not measured yet), with distance and line sensors.
5. MakeCode extensions (TypeScript); eArm; AI Dog, measured; the camera in the world, a file or the webcam (built).
6. Capacitors and coils; MakeCode C++; a model that finds faces and hands.

## For lessons, later

Two or more boards that talk by radio or Wi-Fi; graphs and data logging (early: it is small); wheel encoders and a heading for
feedback control; sound to hear and a microphone level; tasks that check themselves, with a goal, a time limit and hints; a recorded
run to step through and to compare with the real robot; a battery that runs down; everything reachable by keyboard and without 3D.
Not compared with a curriculum yet.

## Open

- After step 2: the turned board or Pybit first?
- Worlds: ready-made ones with objects to move, or worlds users build?
- The AI assistant's trial run is a block interpreter of its own. Both should give the same result for the same test programs.
