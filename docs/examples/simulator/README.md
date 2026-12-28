# Examples for the Simulation tab

Projects with everything the simulator needs: the blocks, the board, the wiring and where the parts sit in the 3D view. Open one
with File > Load from your computer, go to the Simulation tab and click Run.

- **talk-to-the-devkit.sb3** (ESP32-S3-DevKitC-1, a small OLED, an INMP441 microphone, a passive buzzer): the loudness is a bar on the
  OLED, and a clap is answered with a melody. The microphone hears a test tone at first. Click its name under the 3D view for its
  card: a menu chooses what it hears (also your own microphone, on a page with https or on localhost), and a button claps.

`node scripts/make-simulator-examples.js` in `openblocks/packages/scratch-gui` makes them with the editor's own build
(`BUILD_TYPE=dev npx webpack` first); `test/playwright/simulation-example.spec.js` opens and runs them.
