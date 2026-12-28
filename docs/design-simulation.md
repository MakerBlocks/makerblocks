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

## Order of work

1. The run, its clock and controls, pins, buttons, LEDs, potentiometers, servos; popped-out 2D controls; circuit steps 1 and 2.
2. Displays; a picture or a video as the camera.
3. The 3D view and the assembly; a board that is turned, with its motion sensor.
4. The world: walls, floor pictures, light. Pybit, measured, with distance and line sensors.
5. MakeCode extensions (TypeScript); eArm; AI Dog, measured; the camera in the world.
6. Capacitors and coils; MakeCode C++; webcam, faces and hands.

## Open

- After step 2: the turned board or Pybit first?
- Worlds: ready-made ones with objects to move, or worlds users build?
- How LVGL screens are drawn: a stand-in for the calls our modules make, or LVGL itself compiled to WebAssembly.
- The AI assistant's trial run is a block interpreter of its own. Both should give the same result for the same test programs.
