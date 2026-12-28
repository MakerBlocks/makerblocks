# Design: the Simulation tab (2026-12-28)

A tab where a program runs without the board: robots move, sensors can be turned and set, displays show what the program draws.
Status: design, and one experiment (below). Nothing is in the editor yet.

## Decisions (2026-12-28, the user)

1. **Two uses, equal in weight:** learning without a board, and checking and debugging a program before it is uploaded.
2. **2D and 3D.** The world is 3D. Any sensor or display in it can be popped out as a 2D control.
3. **Movement is measured, not computed from physics,** for every robot.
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
Robots stop at walls; they do not push things or fall over. A physics engine is left out until that is wanted.

## Circuits

1. **Levels:** high, low, floating, pull-ups; from the nets the wiring checks already work out.
2. **A small solver for steady currents:** supplies, resistors, LEDs, diodes, potentiometers, light sensors, transistors as
   switches. Gives an LED's brightness, a divider's voltage, and "80 mA: this LED would burn out".
3. **Time steps** for capacitors and coils.
4. SPICE is not planned: it is slow beside PWM and can fail to find an answer without a reason a child can use.

PWM counts as its average. Chips and modules are described by what they do. Only resistors, diodes, capacitors and switches have
an `element` today; transistors and potentiometers need one.

## MakeCode extensions

- The TypeScript is Python after the import, and runs.
- C++ needs a second build for WebAssembly with a stand-in for CODAL. README.MakeCode.md expects about 74 of 132 to work.
- A known I2C device answers with its registers, so any driver for it works. For an unknown one the tab shows what was sent, and
  the user sets what it answers.

## The camera

`makerblocks_camera.capture(width, height)` is the only way to a picture, so its source can be the world, a picture, a video or
the webcam. In the world, faces, hands and QR codes are known from its objects. For the other sources a browser model looks for
them; its results differ from the board's model, and the tab says so. Webcam pictures stay in the browser: not in the project, not
to the AI assistant, and a sign shows while the camera is on.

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
- **Parts:** push button, button module, LED, LED module, NeoPixel strip, potentiometer, servo, SSD1306 screen, buzzer, loudspeaker, INMP441
  microphone, sound sensor. The tab names the
  wired parts it does not simulate.
- **Drawing:** each module from above, from its own shape and spots; the 3D view uses the same file.
- **Circuit:** wires and resistors in their line, pull resistors, floating pins, the current of an LED on one pin. No solver yet: two
  parts in one line, dividers of plain resistors and transistors are not worked out.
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
  makes its own tone. The project's sounds are encoded as for an upload and lie in `/assets/sounds`.
- **To the page:** the worker works out 48,000 samples a second and sends them in pieces of about 20 ms with their simulated time.
  The page puts each on the sound card's clock, 80 ms later, so that one ends where the next begins; a piece that comes too late
  begins anew with a short fade.
- **Only in real time:** at another speed the tab says so. Pause and Stop are silent at once. Mute is remembered in the browser.
- **The card** shows the wave and the pitch. A loudspeaker straight on a pin is heard, with a warning of the current.
- **Left out:** the loudspeaker's own tone colour; transistors and amplifiers between pin and loudspeaker (then it is silent and the
  tab says that its ends are not connected).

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
  them and drops the oldest when its buffer is full; an output takes its time and is not heard; it has no `irq`.
- **What it hears** is chosen in the part's card: a test tone that swells and fades, quiet, a sound file (its first minute, again and
  again), or the computer's own microphone; and a button claps. The sound sensor (KY-037, KY-038) hears the same: A0 swings
  around half the supply, D0 is high while it is loud. Nobody has compared D0's direction with a real one, and a program that
  waits for D0 with an interrupt gets none.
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
- **Left out so far:** wires in 3D; pieces go through each other; saving a construction as a module; joining without a pointer (moving,
  turning and removing work with the keyboard); a wheel drives nothing; parts lie beside the board, also those plugged into a breadboard.

## Order of work

1. The module format; the run, its clock and controls; pins, buttons, LEDs, potentiometers, servos and an I2C screen as 2D controls
   made from the modules. Then circuit steps 1 and 2.
2. Displays; a picture or a video as the camera.
3. The 3D view and the assembly (built); a board that is turned, with its motion sensor.
4. The world: walls, floor pictures, light. Pybit, measured, with distance and line sensors.
5. MakeCode extensions (TypeScript); eArm; AI Dog, measured; the camera in the world.
6. Capacitors and coils; MakeCode C++; webcam, faces and hands.

## For lessons, later

Two or more boards that talk by radio or Wi-Fi; graphs and data logging (early: it is small); wheel encoders and a heading for
feedback control; sound to hear and a microphone level; tasks that check themselves, with a goal, a time limit and hints; a recorded
run to step through and to compare with the real robot; a battery that runs down; everything reachable by keyboard and without 3D.
Not compared with a curriculum yet.

## Open

- After step 2: the turned board or Pybit first?
- Worlds: ready-made ones with objects to move, or worlds users build?
- How LVGL screens are drawn: a stand-in for the calls our modules make, or LVGL itself compiled to WebAssembly.
- The AI assistant's trial run is a block interpreter of its own. Both should give the same result for the same test programs.
