# CLAUDE.md — Liquid Labyrinth

This file is the authoritative project spec. Read it fully before writing any code.
Claude Code should re-read this at the start of each session.

---

## What this game is

A physics puzzle game in the spirit of the physical BRIO Labyrinth toy, but played
with liquid instead of a marble, on a 3D undulating surface instead of a flat board
with holes. The player tilts a surface (via device gyroscope on mobile, mouse drag
on desktop) to guide a body of liquid toward one or more sink drains. The liquid
flows, splits around ridges, collects in valleys, and merges back together naturally.

Key differences from a standard marble game:
- Liquid, not a marble — splits, merges, pools, flows
- Undulating 3D terrain — peaks, valleys, ridges, saddle points
- Terrain can change dynamically mid-level (rising water, collapsing paths)
- Power-up pickups that change viscosity, color, or grant abilities
- Multi-level play: two connected levels, player can tilt-switch between them
- Goal: get ≥ N% of liquid into the sink(s), some may be left behind

---

## Tech stack (final — do not change)

| Concern | Choice | Notes |
|---|---|---|
| 3D rendering | Three.js (r165+) | Terrain mesh, liquid surface, lighting |
| Fluid simulation | Custom GPU shader | WebGL2 ping-pong textures, see Fluid Sim section |
| Audio | Howler.js (2.x) | SFX + music, spatial audio |
| Build tool | Vite (5.x) | Dev server + production build |
| Hosting | GitHub Pages | Static, free HTTPS |
| Language | Vanilla JS (ES modules) | No framework, no TypeScript |

Do **not** add a general physics engine (Rapier, Ammo, Cannon). The fluid simulation
is custom GPU code; rigid-body physics would add complexity without benefit here.

---

## Commands

```bash
# Install
npm install

# Development (hot reload, localhost:5173)
npm run dev

# Production build → dist/
npm run build

# Preview production build locally
npm run preview

# Deploy to GitHub Pages
npm run deploy
```

---

## package.json scripts and dependencies

```json
{
  "name": "liquid-labyrinth",
  "type": "module",
  "scripts": {
    "dev": "vite",
    "build": "vite build",
    "preview": "vite preview",
    "deploy": "npm run build && gh-pages -d dist"
  },
  "dependencies": {
    "three": "^0.165.0",
    "howler": "^2.2.4"
  },
  "devDependencies": {
    "vite": "^5.0.0",
    "gh-pages": "^6.0.0"
  }
}
```

---

## vite.config.js

```js
export default {
  base: '/liquid-labyrinth/',   // must match GitHub repo name exactly
  build: {
    outDir: 'dist',
    assetsDir: 'assets'
  }
}
```

---

## Directory structure

```
liquid-labyrinth/
├── CLAUDE.md                    ← this file
├── index.html                   ← single HTML entry point
├── package.json
├── vite.config.js
│
├── src/
│   ├── main.js                  ← entry: creates Game, starts loop
│   │
│   ├── engine/
│   │   ├── Renderer.js          ← Three.js scene, camera, lights, resize
│   │   ├── TerrainMesh.js       ← heightmap PNG → BufferGeometry plane
│   │   ├── LiquidMesh.js        ← water surface plane driven by sim texture
│   │   ├── FluidSim.js          ← GPU ping-pong simulation (see Fluid Sim section)
│   │   └── AudioManager.js      ← Howler.js wrapper, spatial sounds
│   │
│   ├── input/
│   │   ├── InputManager.js      ← unified API: emits {gravX, gravZ} each frame
│   │   ├── TiltInput.js         ← DeviceMotionEvent → gravity vector
│   │   └── MouseInput.js        ← mouse drag → synthetic gravity vector
│   │
│   ├── game/
│   │   ├── Game.js              ← main game loop (requestAnimationFrame)
│   │   ├── LevelManager.js      ← loads JSON, transitions, dual-level state
│   │   ├── GoalSystem.js        ← sink regions, fraction-collected scoring
│   │   └── PowerUpSystem.js     ← deposit pickups, timed effects
│   │
│   ├── shaders/
│   │   ├── fluidUpdate.frag     ← core simulation shader (ping-pong step)
│   │   ├── fluidUpdate.vert     ← passthrough vertex shader
│   │   ├── terrain.frag         ← terrain surface shading
│   │   └── liquid.frag          ← liquid surface (refraction, caustics hint)
│   │
│   └── levels/
│       ├── level-001.json
│       ├── level-002.json
│       └── ...
│
└── public/
    ├── assets/
    │   ├── heightmaps/          ← PNG heightmaps (R channel = elevation)
    │   │   ├── l001.png
    │   │   └── ...
    │   ├── textures/            ← terrain/liquid texture tiles
    │   └── audio/               ← .mp3 and .webm audio files
    └── favicon.ico
```

---

## Build phases

Build strictly in this order. Do not skip ahead. Each phase ends with a working,
testable state.

### Phase 1 — Scaffold & terrain (no fluid yet)

1. `index.html` with a canvas, a "Tap to start" overlay div, and a HUD div
2. `Renderer.js`: Three.js WebGLRenderer, PerspectiveCamera looking down at ~45°,
   AmbientLight + DirectionalLight. Camera is fixed; the terrain tilts, not the camera.
3. `TerrainMesh.js`: load a heightmap PNG via Three.js TextureLoader, sample pixel
   values in a PlaneGeometry (256×256 segments), displace Y vertices. Scale terrain
   elevation to ±2 units. Export mesh.
4. `main.js`: instantiate Renderer + TerrainMesh, render loop showing static terrain.

Deliverable: a rendered 3D undulating surface visible in browser.

### Phase 2 — Input system

1. `TiltInput.js`:
   - On iOS 13+: call `DeviceMotionEvent.requestPermission()` inside a touch handler
   - Listen to `devicemotion` event, read `accelerationIncludingGravity.x / .z`
   - Normalise to range [-1, 1], apply 0.1 smoothing (exponential moving average)
   - Output: `{ gravX, gravZ }` updated each event
2. `MouseInput.js`:
   - Track mouse position relative to canvas center
   - Map offset to [-1, 1] range, treat as synthetic tilt
   - Also support touch drag on desktop/fallback
3. `InputManager.js`:
   - Detects which input is available (prefers tilt if `window.DeviceMotionEvent` present)
   - Provides `getGravity()` → `{ gravX: float, gravZ: float }` each frame
4. Wire InputManager into the render loop so the terrain mesh rotates slightly with tilt
   (just for visual feedback — the terrain does NOT actually tilt in the final game;
   gravity direction changes instead. This rotation is a Phase 2 sanity check only,
   remove in Phase 3.)

Deliverable: terrain visually responds to phone tilt / mouse drag.

### Phase 3 — Fluid simulation

This is the hardest phase. See the Fluid Simulation section below for full details.

1. `FluidSim.js`: WebGL2 ping-pong simulation using Three.js RenderTarget
2. Wire InputManager gravity → FluidSim uniform each frame
3. `LiquidMesh.js`: a PlaneGeometry (same resolution as terrain) whose Y vertices
   are displaced each frame by reading the fluid sim output texture
4. Initial liquid: spawn a blob of water at the UV position defined in the level JSON

Deliverable: liquid flows across terrain in response to tilt.

### Phase 4 — Game logic

1. `GoalSystem.js`: each frame, sample fluid depth at sink UV positions; accumulate
   volume that flows over sink; trigger win condition when threshold met
2. `LevelManager.js`: load level JSON, initialise terrain + fluid state, handle
   win/lose transitions, load next level
3. Basic HUD: show liquid-remaining percentage, elapsed time

Deliverable: completable first level.

### Phase 5 — Polish & content

1. `AudioManager.js`: ambient water sounds (volume tied to total fluid kinetic energy),
   sink gurgle, win/fail stings
2 `PowerUpSystem.js`: deposit pickups (viscosity, extra liquid)
3. Multiple levels (at least 5)
4. Particle splash effects at waterfalls (Three.js Points)
5. Dynamic surface mutations (terrain heightmap lerps over time)
6. Dual-level mechanic (see Level Format section)

---

## Fluid simulation — technical spec

This is the core of the game. Implement it carefully.

### Concept

The terrain is a static 2D grid of heights `T[i,j]`. The fluid adds a depth layer
`H[i,j]` on top. The combined surface height is `S[i,j] = T[i,j] + H[i,j]`. Fluid
flows from cells where S is higher to cells where S is lower, plus a gravity bias
from the tilt sensor.

This is the **shallow water equations** (SWE) approximation, implemented as a
WebGL2 fragment shader running on the GPU each frame.

### Texture layout

```
terrainTex     : DataTexture, R32F, size = simResolution × simResolution
                 R = terrain height (static, loaded from heightmap PNG at level start)

stateA, stateB : WebGLRenderTarget, RGBAFormat, FloatType, same size
                 R = water depth  h  (≥ 0)
                 G = x-velocity   u
                 B = z-velocity   v
                 A = liquid tag   (0 = normal, 1..N = power-up tagged)
```

Ping-pong: each simulation step reads from stateA, writes to stateB, then swaps.

### Simulation step (fluidUpdate.frag)

```glsl
precision highp float;

uniform sampler2D uTerrain;
uniform sampler2D uState;
uniform vec2 uResolution;       // grid dimensions in texels
uniform vec2 uGravity;          // tilt gravity: (gravX, gravZ) from InputManager
uniform float uDt;              // timestep, typically 0.016
uniform float uDamping;         // 0.995 = water, 0.90 = honey, 1.0 = frictionless
uniform float uFlowRate;        // 0.5 default, reduces near sinks

varying vec2 vUv;

void main() {
  vec2 texel = 1.0 / uResolution;

  vec4 s  = texture2D(uState,   vUv);
  float T = texture2D(uTerrain, vUv).r;
  float h = max(0.0, s.r);
  float u = s.g;
  float v = s.b;

  // Sample neighbours
  vec4  sR = texture2D(uState,   vUv + vec2( texel.x, 0.0));
  float TR = texture2D(uTerrain, vUv + vec2( texel.x, 0.0)).r;
  vec4  sL = texture2D(uState,   vUv + vec2(-texel.x, 0.0));
  float TL = texture2D(uTerrain, vUv + vec2(-texel.x, 0.0)).r;
  vec4  sU = texture2D(uState,   vUv + vec2(0.0,  texel.y));
  float TU = texture2D(uTerrain, vUv + vec2(0.0,  texel.y)).r;
  vec4  sD = texture2D(uState,   vUv + vec2(0.0, -texel.y));
  float TD = texture2D(uTerrain, vUv + vec2(0.0, -texel.y)).r;

  // Surface height at each neighbour
  float SR = TR + max(0.0, sR.r);
  float SL = TL + max(0.0, sL.r);
  float SU = TU + max(0.0, sU.r);
  float SD = TD + max(0.0, sD.r);
  float SC = T  + h;

  // Pressure gradient (drives flow from high surface to low)
  float dSdx = (SR - SL) * 0.5;
  float dSdz = (SU - SD) * 0.5;

  // Gravity from tilt sensor shifts effective slope
  float ax = dSdx + uGravity.x;
  float az = dSdz + uGravity.y;

  // Update velocity
  u -= uDt * ax;
  v -= uDt * az;

  // Damp (viscosity / friction)
  u *= uDamping;
  v *= uDamping;

  // Advect depth: flux out of this cell
  float fluxOut = uDt * (
    max(0.0, u) * (h - max(0.0, sL.r)) +
    max(0.0,-u) * (h - max(0.0, sR.r)) +
    max(0.0, v) * (h - max(0.0, sD.r)) +
    max(0.0,-v) * (h - max(0.0, sU.r))
  ) * uFlowRate;

  float h_new = max(0.0, h - fluxOut);

  gl_FragColor = vec4(h_new, u, v, s.a);
}
```

### FluidSim.js skeleton

```js
import * as THREE from 'three';
import fluidVertSrc from '../shaders/fluidUpdate.vert?raw';
import fluidFragSrc from '../shaders/fluidUpdate.frag?raw';

export class FluidSim {
  constructor(renderer, simRes = 256) {
    this.renderer = renderer;
    this.res = simRes;
    this._buildTargets();
    this._buildMaterial();
  }

  _buildTargets() {
    const opts = {
      format: THREE.RGBAFormat,
      type: THREE.FloatType,
      minFilter: THREE.LinearFilter,
      magFilter: THREE.LinearFilter,
      depthBuffer: false,
    };
    this.rtA = new THREE.WebGLRenderTarget(this.res, this.res, opts);
    this.rtB = new THREE.WebGLRenderTarget(this.res, this.res, opts);
    this.scene = new THREE.Scene();
    this.camera = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
    this.quad = new THREE.Mesh(new THREE.PlaneGeometry(2, 2));
    this.scene.add(this.quad);
  }

  _buildMaterial() {
    this.mat = new THREE.RawShaderMaterial({
      vertexShader: fluidVertSrc,
      fragmentShader: fluidFragSrc,
      uniforms: {
        uTerrain:    { value: null },
        uState:      { value: null },
        uResolution: { value: new THREE.Vector2(this.res, this.res) },
        uGravity:    { value: new THREE.Vector2(0, 0) },
        uDt:         { value: 0.016 },
        uDamping:    { value: 0.995 },
        uFlowRate:   { value: 0.5 },
      },
      glslVersion: THREE.GLSL3,
    });
    this.quad.material = this.mat;
  }

  setTerrain(tex) { this.mat.uniforms.uTerrain.value = tex; }

  setGravity(gx, gz) {
    this.mat.uniforms.uGravity.value.set(gx, gz);
  }

  setViscosity(v) {
    // v = 0.0 (water) to 1.0 (honey) — maps to damping range
    this.mat.uniforms.uDamping.value = THREE.MathUtils.lerp(0.995, 0.88, v);
  }

  step() {
    this.mat.uniforms.uState.value = this.rtA.texture;
    this.renderer.setRenderTarget(this.rtB);
    this.renderer.render(this.scene, this.camera);
    this.renderer.setRenderTarget(null);
    [this.rtA, this.rtB] = [this.rtB, this.rtA];  // swap
  }

  get outputTexture() { return this.rtA.texture; }

  /** Spawn a circular blob of liquid at UV position (u,v) with given depth */
  spawnLiquid(u, v, radius, depth) {
    // Write to the state texture directly using a second pass or DataTexture
    // Implementation: use a THREE.DataTexture, set pixels in JS, upload to rtA
  }
}
```

### Terrain texture from heightmap PNG

```js
// In TerrainMesh.js — also used to feed FluidSim
async loadHeightmap(url) {
  const loader = new THREE.TextureLoader();
  const tex = await loader.loadAsync(url);
  tex.minFilter = THREE.NearestFilter;
  tex.magFilter = THREE.NearestFilter;
  return tex;   // pass directly to FluidSim.setTerrain() and sample in terrain shader
}
```

### Performance notes

- simResolution: 256 default. Allow 128 on low-power devices (detect via GPU tier heuristic).
- Run 2–4 sim steps per rendered frame on desktop, 1–2 on mobile, for stability.
- uDt should be fixed (0.016), not wall-clock delta, for simulation stability.
- The liquid mesh vertex shader samples outputTexture each frame — use vertex displacement
  in the shader, not CPU readback.

---

## Level format

Each level is a JSON file in `src/levels/`. The LevelManager loads it by index.

```jsonc
{
  "id": 1,
  "title": "The Crater",
  "simResolution": 256,                // override default if needed
  "terrain": "l001.png",              // filename in public/assets/heightmaps/
  "terrainScale": 2.0,                // vertical scale of heightmap (units)

  "liquidSpawn": [
    { "u": 0.5, "v": 0.2, "radius": 0.08, "depth": 0.6 }
  ],

  "sinks": [
    { "id": "main", "u": 0.75, "v": 0.80, "radius": 0.04 }
  ],

  "deposits": [
    // Pickups the liquid can flow over to gain properties
    { "u": 0.3, "v": 0.5, "radius": 0.03, "type": "viscosity", "value": 0.8, "duration": 10 },
    { "u": 0.6, "v": 0.3, "radius": 0.03, "type": "volume",    "value": 0.2  }
  ],

  "mutations": [
    // Dynamic changes to terrain during play
    { "triggerAt": 8.0,  "type": "risingFloor", "region": [0.6, 0.8, 0.2, 0.4], "rate": 0.001 },
    { "triggerAt": 20.0, "type": "collapse",    "region": [0.4, 0.6, 0.6, 0.8]  }
  ],

  "goal": {
    "type": "minFraction",   // "minFraction" | "allSinks" | "timeLimit"
    "fraction": 0.75,        // ≥75% of initial liquid volume must reach sinks
    "sinkIds": ["main"]
  },

  "connectedLevel": null,    // set to level id (int) to enable dual-level mechanic

  "audio": {
    "ambient": "river-low.mp3",
    "win": "level-win.mp3",
    "fail": "level-fail.mp3"
  }
}
```

### Dual-level mechanic

When `connectedLevel` is non-null:
- LevelManager loads both levels simultaneously and runs both FluidSim instances
- A "switch" button (or shake gesture) toggles which level receives tilt input
- The liquid in the inactive level continues simulating but with zero gravity (pools naturally)
- The sink in level A feeds into the spawn of level B (liquid drains from A, appears in B)
- Both levels render in a split-screen or picture-in-picture layout

---

## Input handling

### TiltInput.js

```js
export class TiltInput {
  constructor() {
    this.gx = 0; this.gz = 0;
    this.alpha = 0.1;   // smoothing factor
  }

  async requestPermission() {
    if (typeof DeviceMotionEvent?.requestPermission === 'function') {
      const result = await DeviceMotionEvent.requestPermission();
      if (result !== 'granted') return false;
    }
    window.addEventListener('devicemotion', e => this._onMotion(e));
    return true;
  }

  _onMotion(e) {
    const g = e.accelerationIncludingGravity;
    if (!g) return;
    // Smooth and normalise: device gravity is ≈9.8 m/s², clamp to [-1, 1]
    const rawX = THREE.MathUtils.clamp(g.x / 9.8, -1, 1);
    const rawZ = THREE.MathUtils.clamp(g.z / 9.8, -1, 1);
    this.gx = this.gx * (1 - this.alpha) + rawX * this.alpha;
    this.gz = this.gz * (1 - this.alpha) + rawZ * this.alpha;
  }

  getGravity() { return { gravX: this.gx, gravZ: this.gz }; }
}
```

### MouseInput.js

```js
export class MouseInput {
  constructor(canvas) {
    this.gx = 0; this.gz = 0;
    this.maxTilt = 0.5;   // sensitivity: fraction of half-canvas = max tilt
    canvas.addEventListener('mousemove', e => this._onMove(e, canvas));
    canvas.addEventListener('touchmove', e => this._onTouch(e, canvas), { passive: true });
  }

  _onMove(e, canvas) {
    const r = canvas.getBoundingClientRect();
    const cx = r.left + r.width / 2;
    const cz = r.top  + r.height / 2;
    this.gx = THREE.MathUtils.clamp((e.clientX - cx) / (r.width  / 2), -1, 1) * this.maxTilt;
    this.gz = THREE.MathUtils.clamp((e.clientY - cz) / (r.height / 2), -1, 1) * this.maxTilt;
  }

  _onTouch(e, canvas) {
    this._onMove(e.touches[0], canvas);
  }

  getGravity() { return { gravX: this.gx, gravZ: this.gz }; }
}
```

---

## GitHub Pages deployment

### One-time setup

1. Create a GitHub repo named `liquid-labyrinth` (public, for free Pages)
2. Confirm `vite.config.js` has `base: '/liquid-labyrinth/'`
3. `npm install` installs `gh-pages` as a dev dependency
4. `npm run deploy` runs `vite build && gh-pages -d dist`
5. In GitHub repo Settings → Pages → set Source to `gh-pages` branch, root `/`
6. Game is live at `https://<your-username>.github.io/liquid-labyrinth/`

### Auto-deploy via GitHub Actions (optional but recommended)

Create `.github/workflows/deploy.yml`:

```yaml
name: Deploy to GitHub Pages

on:
  push:
    branches: [main]

jobs:
  deploy:
    runs-on: ubuntu-latest
    permissions:
      contents: write
    steps:
      - uses: actions/checkout@v4
      - uses: actions/setup-node@v4
        with:
          node-version: 20
          cache: npm
      - run: npm ci
      - run: npm run build
      - uses: peaceiris/actions-gh-pages@v4
        with:
          github_token: ${{ secrets.GITHUB_TOKEN }}
          publish_dir: ./dist
```

### Why GitHub Pages works well here

- HTTPS by default — required for `DeviceMotionEvent.requestPermission()` on iOS 13+
- Free for public repos, unlimited bandwidth for static assets
- Vite's build output is a self-contained static site with no server-side requirements
- Asset paths in the build are automatically prefixed with the `base` URL from vite.config.js

---

## Key constraints and gotchas

**DeviceMotion requires HTTPS.** The game will silently not tilt on HTTP origins.
GitHub Pages provides HTTPS automatically. For local dev, `vite` uses HTTP on localhost,
which browsers still allow DeviceMotion on (localhost is treated as secure). Do not
use `127.0.0.1` during dev — use `localhost`.

**iOS 13+ requires a user gesture to request motion permission.** The "Tap to start"
overlay handles this. Call `TiltInput.requestPermission()` inside a touchend or click
handler — it will be rejected if called outside a user gesture.

**WebGL2 is required.** The ping-pong simulation uses `FloatType` render targets,
which require WebGL2. All modern iOS (Safari 15+) and Android support this.
Add a fallback message if `renderer.capabilities.isWebGL2` is false.

**Heightmaps must be power-of-two dimensions.** Use 512×512 or 256×256 PNGs.
The R channel is elevation; G/B/A are ignored. Generate heightmaps in any image
editor or use a noise library (the `simplex-noise` npm package works well).

**Simulation stability.** Keep uDt ≤ 0.02. If liquid explodes or oscillates,
reduce uDt or increase damping. Never use wall-clock delta as uDt.

**Memory.** Each WebGLRenderTarget at 256×256 RGBA Float = 1 MB. With two targets
per level and two levels loaded for the dual-level mechanic, budget ≈4 MB for sim
textures, well within mobile limits.

**Audio autoplay.** Howler.js handles autoplay unlocking. Start ambient audio
inside the same "Tap to start" gesture handler as tilt permission.

**Asset paths in production.** All assets in `public/` are copied to `dist/` at
build time. Use paths like `/liquid-labyrinth/assets/heightmaps/l001.png` in
level JSON, or use a helper that prepends `import.meta.env.BASE_URL`.

---

## First session checklist for Claude Code

When starting a new coding session on this project:

1. Read this file fully
2. Check which phase is complete: look for existence of `src/engine/FluidSim.js`
   (Phase 3 done) and `src/game/GoalSystem.js` (Phase 4 done)
3. Continue from the next incomplete phase
4. After writing any shader file, verify it compiles by checking the browser console
   for WebGL errors before proceeding
5. Test on a real mobile device or Chrome DevTools device emulation (enables
   `DeviceMotion` simulation) after completing each phase
