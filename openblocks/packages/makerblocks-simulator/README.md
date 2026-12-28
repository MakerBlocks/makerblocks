# @makerblocks/simulator

Runs a board's program in the browser: the pinned MicroPython compiled to WebAssembly, the board's own `makerblocks.py`, and
pretend hardware made of modules. The design is in `docs/design-simulation.md`.

| Where                       | What                                                                                                    |
| --------------------------- | ------------------------------------------------------------------------------------------------------- |
| `modules/*.yaml`            | modules, by the id of the part or board: size and shape in millimetres, spots, behaviour, inner modules |
| `src/devices.ts`            | the built-in behaviours a module chooses from                                                           |
| `src/machine.ts`            | the pins, what drives them, I2C, timers, and the clock the interpreter waits by                         |
| `src/circuit.ts`            | the devices and connections of a wiring diagram                                                         |
| `modules/pieces/*.yaml`     | the constructor's building pieces                                                                       |
| `src/assembly.ts`           | where the parts and pieces sit: joints, poses, edits, reading a project's                               |
| `src/shapes.ts`             | the objects of the world, by kind and size                                                              |
| `src/physics.ts`            | the world as MuJoCo moves it: weight, contact, servos with a strength, goals                            |
| `src/worker.ts`             | the half that runs in a Web Worker (`serveSimulator(self)`)                                             |
| `python/`                   | `machine` and `neopixel` for the pretend hardware                                                       |
| `scripts/bundle-boards.mjs` | gathers a board's Python files from `board-firmware`                                                    |
| `scripts/build-wasm.sh`     | builds `wasm/`; `npm run check:wasm` compares the committed build with its checksums                    |

`npm run build`, `npm test` and `npm run lint` as in the other packages.

A board is added in `scripts/bundle-boards.mjs`, `SIMULATED_BOARDS` and `modules/<board id>.yaml`. Boards with a screen of their own
are not simulated yet. Wi-Fi, Bluetooth and sound do nothing: their modules are the stand-ins of the firmware's tests.
