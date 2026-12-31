# Examples for the Simulation tab

Projects with everything the simulator needs: the blocks, the board, the wiring and where the parts sit in the 3D view. Open one
with File > Load from your computer, go to the Simulation tab and click Run.

- **drive-the-pybit.sb3** (a BBC micro:bit V2 in Siyeenove's Pybit robot car): the car follows the black line until its ultrasonic
  sensor finds a wall in the way; then it stops and its headlights turn red. Put the wall somewhere else in Build.
- **follow-the-line.sb3** (ESP32-S3-DevKitC-1, two gear motors with a DRV8833 motor driver and four AA cells, two TCRT5000 line
  sensors): a car follows the black line of ten tiles, and a pen draws its way. The side whose sensor sees the line slows down.
  Try other speeds, or in Build another route: the list Line tiles has curves, corners, branches, gaps, a bridge and
  more, and "Courses, start and paper" lays whole courses and prints them for a real robot. At a right angle both
  sensors lose the line at once: the program then needs a rule of its own, such as turning until the line is there again.
- **listen-to-the-radio.sb3** (ESP32-S3-DevKitC-1, a MAX98357A amplifier with its loudspeaker, a small OLED): internet radio, with the name
  of the station and its loudness on the OLED. The station is Radio Paradise; write another MP3 address into the block for yours. A real
  board has to know your Wi-Fi network. In the simulator the browser gets the music, and not every station allows that.
- **music-lights.sb3** (ESP32-S3-DevKitC-1, an INMP441 microphone, eight NeoPixels): as many lights as the music is loud, in a colour
  that follows its loudest pitch. In the simulator the microphone's card chooses a sound file or your own microphone.
- **radio-on-bluetooth.sb3** (ESP32-S3-DevKitC-1, a second board with an ESP32-WROOM as its Bluetooth adapter): the same radio on a
  Bluetooth speaker. It connects to the speaker from last time, or else to the first one it finds, so switch yours to pairing mode. The
  play button of a headset stops the music and lets it go on. The simulator has a speaker and a headset that only exist there.
- **talk-to-the-devkit.sb3** (ESP32-S3-DevKitC-1, a small OLED, an INMP441 microphone, a passive buzzer): the loudness is a bar on the
  OLED, and a clap is answered with a melody. The microphone hears a test tone at first. Click its name under the 3D view for its
  card: a menu chooses what it hears (also your own microphone, on a page with https or on localhost), and a button claps.
- **walk-the-dog.sb3** (SpotPear's S3 AI Dog): the dog walks on its four legs and pushes a ball into a goal, with a face on its screen.
  Try other speeds, let it turn, or put the ball somewhere else in Build.
- **walkie-talkie.sb3** (two ESP32-S3-DevKitC-1, each with an INMP441 microphone and a MAX98357A amplifier): both boards get this
  program. Hold BOOT and talk; the other board plays it, without a Wi-Fi network. The simulator has one board, so nobody answers there.
- **watch-the-ball.sb3** (Waveshare's ESP32-P4-WIFI6-DEV-KIT, its 7" display, a Raspberry Pi camera): a ball rolls down a ramp, and the
  display shows what the camera sees of it. Click Camera under the 3D view for its card: a menu chooses what it sees (the 3D world, a
  picture, a video, or your own camera, on a page with https or on localhost).

`node scripts/make-simulator-examples.js` in `openblocks/packages/scratch-gui` makes them with the editor's own build
(`BUILD_TYPE=dev npx webpack` first); `test/playwright/simulation-example.spec.js` opens and runs them.
