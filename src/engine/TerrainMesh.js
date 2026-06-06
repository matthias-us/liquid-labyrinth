import * as THREE from 'three';

const TERRAIN_SIZE = 10;       // world units across X and Z
const TERRAIN_SEGMENTS = 255;  // 256×256 vertex grid

export class TerrainMesh {
  constructor() {
    this.mesh = null;
    this.heightmapTexture = null;
    this._elevationScale = 2.0;
  }

  async load(url, elevationScale = 2.0) {
    this._elevationScale = elevationScale;
    this.heightmapTexture = await this._loadTexture(url);
    this._buildMesh();
    return this;
  }

  /** Build a procedural fallback mesh (simplex-ish noise) when no heightmap is ready */
  buildProcedural() {
    this._buildMesh(true);
    return this;
  }

  _buildMesh(procedural = false) {
    const geo = new THREE.PlaneGeometry(
      TERRAIN_SIZE, TERRAIN_SIZE,
      TERRAIN_SEGMENTS, TERRAIN_SEGMENTS
    );
    // PlaneGeometry is XY; rotate to XZ so Y is up
    geo.rotateX(-Math.PI / 2);

    if (procedural) {
      this._displaceProcedural(geo);
    } else {
      this._displace(geo);
    }

    geo.computeVertexNormals();

    const mat = new THREE.MeshStandardMaterial({
      color: 0x8b7355,
      roughness: 0.85,
      metalness: 0.05,
      wireframe: false,
    });

    this.mesh = new THREE.Mesh(geo, mat);
    this.mesh.receiveShadow = true;
    this.mesh.castShadow = false;
  }

  _displace(geo) {
    // Sample the heightmap texture on CPU using a canvas
    const tex = this.heightmapTexture;
    const img = tex.image;

    const canvas = document.createElement('canvas');
    const size = img.naturalWidth || img.width;
    canvas.width = size;
    canvas.height = size;
    const ctx = canvas.getContext('2d');
    ctx.drawImage(img, 0, 0);
    const data = ctx.getImageData(0, 0, size, size).data;

    const positions = geo.attributes.position;
    const vCount = TERRAIN_SEGMENTS + 1;

    for (let iz = 0; iz < vCount; iz++) {
      for (let ix = 0; ix < vCount; ix++) {
        const vi = iz * vCount + ix;
        const px = Math.round((ix / TERRAIN_SEGMENTS) * (size - 1));
        const pz = Math.round((iz / TERRAIN_SEGMENTS) * (size - 1));
        const pi = (pz * size + px) * 4;
        const elevation = (data[pi] / 255) * this._elevationScale * 2 - this._elevationScale;
        positions.setY(vi, elevation);
      }
    }
    positions.needsUpdate = true;
  }

  _displaceProcedural(geo) {
    const positions = geo.attributes.position;
    const vCount = TERRAIN_SEGMENTS + 1;

    for (let iz = 0; iz < vCount; iz++) {
      for (let ix = 0; ix < vCount; ix++) {
        const vi = iz * vCount + ix;
        const nx = ix / TERRAIN_SEGMENTS;
        const nz = iz / TERRAIN_SEGMENTS;
        const elevation = this._noise(nx * 3, nz * 3) * this._elevationScale
                        + this._noise(nx * 7, nz * 7) * this._elevationScale * 0.3;
        positions.setY(vi, elevation);
      }
    }
    positions.needsUpdate = true;
  }

  // Simple value noise (no external dep needed for Phase 1)
  _noise(x, z) {
    const ix = Math.floor(x); const fx = x - ix;
    const iz = Math.floor(z); const fz = z - iz;
    const ux = fx * fx * (3 - 2 * fx);
    const uz = fz * fz * (3 - 2 * fz);
    const r = (a, b) => {
      let n = Math.sin(a * 127.1 + b * 311.7) * 43758.5453;
      return n - Math.floor(n);
    };
    return (
      r(ix,     iz    ) * (1 - ux) * (1 - uz) +
      r(ix + 1, iz    ) *      ux  * (1 - uz) +
      r(ix,     iz + 1) * (1 - ux) *      uz  +
      r(ix + 1, iz + 1) *      ux  *      uz
    ) * 2 - 1;
  }

  _loadTexture(url) {
    return new THREE.TextureLoader().loadAsync(url).then(tex => {
      tex.minFilter = THREE.NearestFilter;
      tex.magFilter = THREE.NearestFilter;
      return tex;
    });
  }

  addTo(scene) {
    scene.add(this.mesh);
    return this;
  }
}
