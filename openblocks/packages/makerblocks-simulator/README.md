# @makerblocks/simulator

Runs a board's program in the browser: the pinned MicroPython compiled to WebAssembly, the board's own `makerblocks.py`, and
pretend hardware made of modules. The design is in `docs/design-simulation.md`.

| Where                       | What                                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------- |
| `modules/*.yaml`            | modules, by the id of the part or board: size and shape in millimetres, spots, behaviour, inner modules |
| `src/devices.ts`            | the built-in behaviours a module chooses from; `src/sh1106.ts` and `src/battery.ts` hold two of them    |
| `src/colour-screen.ts`      | a colour screen on SPI: the commands the ST7735, ST7789, GC9A01 and CO5300 share                        |
| `src/chip.ts`               | a chip on I2C as registers; `touch`, `clock-chip`, `tilt`, `power-chip` and `vibration` are made of it  |
| `src/dsi-screen.ts`         | a display on a ribbon cable: what the firmware's DSI driver is given                                    |
| `src/sd-card.ts`            | memory cards: a module on SPI, and the slot of a board                                                  |
| `src/camera.ts`             | a camera: asks the page for its pictures                                                                |
| `src/machine.ts`            | the pins, what drives them, I2C, timers, and the clock the interpreter waits by                         |
| `src/circuit.ts`            | the devices and connections of a wiring diagram                                                         |
| `modules/pieces/*.yaml`     | the constructor's building pieces                                                                       |
| `modules/looks/*.yaml`      | what boards and parts have in common, as it is drawn: a push button, a socket, a chip                   |
| `src/assembly.ts`           | where the parts and pieces sit: joints, poses, edits, reading a project's                               |
| `src/shapes.ts`             | the objects of the world, by kind and size                                                              |
| `src/tiles.ts`              | the tiles with a line for line followers: what is drawn on each, and where its line leaves              |
| `src/route.ts`              | how tiles go on from each other: the next one, snapping, moving a whole route                           |
| `src/prints.ts`             | the pictures that lie on an item, as sensors, the 3D view and paper need them: a bridge has two         |
| `src/course.ts`             | the ready-made and the random courses                                                                   |
| `src/robot.ts`              | which things are the robot, where its front is, and putting it on a tile                                |
| `src/race.ts`               | its time on a course, its laps, and how often it left the line                                          |
| `src/physics.ts`            | the world as MuJoCo moves it: weight, contact, servos with a strength, goals                            |
| `src/plain-block.ts`        | what stands in for a part nobody has made: pins, and any address on I2C                                 |
| `src/native.ts`             | the C++ of MakeCode extensions, built to WebAssembly, on the machine's pins, buses and clock            |
| `src/native-names.ts`       | what that C++ may call, and what is known against it before it runs (`doubtsOf`)                        |
| `src/microbit.ts`           | what sits on a micro:bit; `python/microbit` has its modules                                             |
| `src/pybit.ts`              | the helper chip of the Pybit car: its motors, headlights and battery                                    |
| `src/web.ts`                | the network: the browser gets what the program asks a web server for (`python/socket.py`)               |
| `src/worker.ts`             | the half that runs in a Web Worker (`serveSimulator(self)`)                                             |
| `python/`                   | `machine` and `neopixel` for the pretend hardware; `sim_screen`: LVGL at a program's end                |
| `src/boards.json`           | the boards that can be simulated, and which firmware each runs                                          |
| `scripts/bundle-boards.mjs` | gathers a firmware's Python files from `board-firmware`                                                 |
| `scripts/build-wasm.sh`     | builds `wasm/`; `npm run check:wasm` compares the committed build with its checksums                    |

`npm run build`, `npm test` and `npm run lint` as in the other packages.

`wasm/makerblocks-simulator.*` is what an extension's C++ is compiled with (`scripts/make-simulator.ts` of
`@makerblocks/native-build`), and `test/fixtures/native` has C++ that is built already.

`wasm/` has two builds of MicroPython: `micropython` and, for boards whose firmware draws with LVGL, `micropython-lvgl`. The licences of
what is in them are in `wasm/LICENSES.txt`.

A board is added in `src/boards.json` (its id and the folder of its firmware in `board-firmware`, which boards can share) and as
`modules/<board id>.yaml`, which puts components (`tact-button`, `rgb-led-3535`, `oled-0.42`) in their places and draws the rest with
looks that boards share (`modules/looks`: `esp32-s3-wroom-1`, `usb-c`, `sot-223`). A firmware that draws with LVGL gets `hasLvgl` in
`scripts/bundle-boards.mjs`. `nanoesp32-c6` is an example.

The board is in a Wi-Fi network from the start, and the browser gets what a program asks a web server for, if that server lets web
pages read it. Nothing else of Wi-Fi, Bluetooth and the radio does anything: their modules are the stand-ins of the firmware's
tests. The native modules of packs (`board-firmware/natmods`) are part of both builds; `BUILT_IN_MODULES` names them.
