import WorldScene from '../../../../openblocks/packages/scratch-gui/src/lib/simulation/world-scene.js';
import {MODULES} from '@makerblocks/simulator';
window.sizeOf = use => MODULES[use]?.size;
window.show = ({use, turn = [0, 0, 0, 1], at = [0, 0, 0], from, target = [0, 5, 0], fov = 30, size: [w, h], states = {}, near = 2, grid = true}) => {
  if (states['board/screen'] === 'demo') {
    const {width, height} = MODULES[MODULES[use].modules.screen.use].behaviour.settings;
    const picture = new Uint16Array(width * height).map((_, i) => { const x = (i % width) / width * 128, y = Math.floor(i / width) / height * 128;
      return Math.hypot((x - 40) * width / height, y - 44) < 22 ? 0xffe0 : y > 100 ? 0x0540 : x > 90 && y > 60 ? 0xf800 : 0x03df; });
    states = {...states, 'board/screen': {on: true, width, height, light: 1, picture}};
  }
  if (window.world) window.world.dispose();
  const old = document.querySelector('canvas'); if (old) old.remove();
  const canvas = document.createElement('canvas'); document.body.append(canvas);
  canvas.style.cssText = `width:${w}px;height:${h}px;display:block`;
  const world = window.world = new WorldScene(canvas, () => {});
  world.resize(w, h);
  world.setItems([{id: 'a', use, module: MODULES[use], isPiece: false}]);
  world.show(new Map([['a', {at, turn}]]), states, 0);
  world.controls.minDistance = 1; world.controls.maxPolarAngle = Math.PI;
  world.camera.fov = fov; world.camera.near = near; world.camera.updateProjectionMatrix();
  world.controls.target.set(...target); world.camera.position.set(...from); world.controls.update();
  world.grids.forEach(g => { g.visible = grid; });
  const t = performance.now(); world.render(); world.render();
  const {calls, triangles} = world.renderer.info.render;
  return {ms: Math.round(performance.now() - t), calls, triangles};
};
