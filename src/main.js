import { Renderer } from './engine/Renderer.js';
import { TerrainMesh } from './engine/TerrainMesh.js';

const overlay  = document.getElementById('overlay');
const hud      = document.getElementById('hud');
const noWebGL  = document.getElementById('no-webgl');
const container = document.getElementById('canvas-container');

const renderer = new Renderer(container);

if (!renderer.isWebGL2) {
  noWebGL.classList.add('visible');
  overlay.classList.add('hidden');
  throw new Error('WebGL2 not available');
}

const terrain = new TerrainMesh();
// Phase 1: use procedural terrain (no heightmap PNG needed yet)
terrain.buildProcedural();
terrain.addTo(renderer.scene);

let started = false;

overlay.addEventListener('click', () => {
  if (started) return;
  started = true;
  overlay.classList.add('hidden');
  hud.classList.add('visible');
});

function loop() {
  requestAnimationFrame(loop);
  renderer.render();
}

loop();
