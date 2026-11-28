// The voxel world: one seam of Ashstone the size of a small hill, its caves, its
// ember pockets, the gate, the light field the Gloam cannot cross, and the two
// simulations that keep it alive — gloam rot creeping into unlit stone, and sand
// falling the moment nothing holds it up.

import { CONFIG } from './config.js';
import { B, BLOCKS } from './blocks.js';

export const W = CONFIG.world.width;
export const H = CONFIG.world.height;
export const D = CONFIG.world.depth;
export const CH = CONFIG.world.chunk;
export const CX = W / CH;
export const CY = H / CH;
export const CZ = D / CH;

const idx = (x, y, z) => (y * D + z) * W + x;
export { idx as voxelIndex };

// ---------------------------------------------------------------- seeded noise
function mulberry32(a) {
  return function () {
    a |= 0;
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function hash3(x, y, z, s) {
  let h = Math.imul(x | 0, 0x27d4eb2d) ^ Math.imul(y | 0, 0x165667b1) ^ Math.imul(z | 0, 0x9e3779b1) ^ Math.imul(s | 0, 0x85ebca6b);
  h ^= h >>> 15;
  h = Math.imul(h, 0x2545f491);
  h ^= h >>> 13;
  return (h >>> 0) / 4294967295;
}

const smooth = (t) => t * t * (3 - 2 * t);
const lerp = (a, b, t) => a + (b - a) * t;

function noise2(x, y, s) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const u = smooth(x - xi);
  const v = smooth(y - yi);
  return lerp(
    lerp(hash3(xi, yi, 0, s), hash3(xi + 1, yi, 0, s), u),
    lerp(hash3(xi, yi + 1, 0, s), hash3(xi + 1, yi + 1, 0, s), u),
    v,
  );
}

function noise3(x, y, z, s) {
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  const zi = Math.floor(z);
  const u = smooth(x - xi);
  const v = smooth(y - yi);
  const w = smooth(z - zi);
  const c000 = hash3(xi, yi, zi, s);
  const c100 = hash3(xi + 1, yi, zi, s);
  const c010 = hash3(xi, yi + 1, zi, s);
  const c110 = hash3(xi + 1, yi + 1, zi, s);
  const c001 = hash3(xi, yi, zi + 1, s);
  const c101 = hash3(xi + 1, yi, zi + 1, s);
  const c011 = hash3(xi, yi + 1, zi + 1, s);
  const c111 = hash3(xi + 1, yi + 1, zi + 1, s);
  return lerp(
    lerp(lerp(c000, c100, u), lerp(c010, c110, u), v),
    lerp(lerp(c001, c101, u), lerp(c011, c111, u), v),
    w,
  );
}

const fbm2 = (x, z, s) => noise2(x, z, s) * 0.62 + noise2(x * 2.1, z * 2.1, s + 7) * 0.28 + noise2(x * 4.4, z * 4.4, s + 19) * 0.1;
const fbm3 = (x, y, z, s) => noise3(x, y, z, s) * 0.65 + noise3(x * 2.3, y * 2.3, z * 2.3, s + 31) * 0.35;

export class World {
  constructor(seed = CONFIG.seed) {
    this.seed = seed >>> 0;
    this.blocks = new Uint8Array(W * H * D);
    this.light = new Uint8Array(W * H * D);
    this.heights = new Uint8Array(W * D);
    this.dirtyChunks = new Set();
    this.lightDirty = true;
    this.gloamCells = [];
    this.activeSand = new Set();
    this.sandTimer = 0;
    this.gloamTimer = 0;
    this.emberCount = 0;
    this.gloamConverted = 0;
    this.gate = { x: W >> 1, y: 0, z: D - 10 };
    this.spawn = { x: W / 2 + 0.5, y: 0, z: D - 15.5 };
    this.generate();
  }

  // ------------------------------------------------------------- basic access
  inBounds(x, y, z) {
    return x >= 0 && x < W && y >= 0 && y < H && z >= 0 && z < D;
  }

  get(x, y, z) {
    if (y < 0) return B.BEDROCK;
    if (x < 0 || x >= W || z < 0 || z >= D) return B.BEDROCK;
    if (y >= H) return B.AIR;
    return this.blocks[idx(x, y, z)];
  }

  isSolid(x, y, z) {
    return this.get(x, y, z) !== B.AIR;
  }

  lightAt(x, y, z) {
    if (x < 0 || x >= W || z < 0 || z >= D) return 0;
    if (y < 0 || y >= H) return 0;
    return this.light[idx(x, y, z)];
  }

  heightAt(x, z) {
    if (x < 0 || x >= W || z < 0 || z >= D) return 0;
    return this.heights[z * W + x];
  }

  chunkKey(x, y, z) {
    return (((y / CH) | 0) * CZ + ((z / CH) | 0)) * CX + ((x / CH) | 0);
  }

  markDirty(x, y, z) {
    for (let dy = -1; dy <= 1; dy++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          // Floor to chunk indices: a fractional key would make the mesher walk a
          // fractional voxel range and read undefined ids.
          const cx = Math.floor((x + dx) / CH);
          const cy = Math.floor((y + dy) / CH);
          const cz = Math.floor((z + dz) / CH);
          if (cx < 0 || cz < 0 || cy < 0 || cx >= CX || cz >= CZ || cy >= CY) continue;
          this.dirtyChunks.add((cy * CZ + cz) * CX + cx);
        }
      }
    }
  }

  // Put a block in the world. Everything that reads the world (mesh, light, sand)
  // is told to catch up rather than catching up here.
  set(x, y, z, id, { silent = false } = {}) {
    if (!this.inBounds(x, y, z)) return false;
    const i = idx(x, y, z);
    const prev = this.blocks[i];
    if (prev === id) return false;
    this.blocks[i] = id;
    if (!silent) this.markDirty(x, y, z);
    this.lightDirty = true;
    if (BLOCKS[prev]?.falls) this.activeSand.delete(i);
    if (BLOCKS[id]?.falls) this.activeSand.add(i);
    if (BLOCKS[id]?.gloam) this.gloamCells.push(i);
    // Anything resting on a removed block starts to fall.
    if (id === B.AIR) {
      for (let k = 1; k <= 3; k++) {
        if (BLOCKS[this.get(x, y + k, z)]?.falls) this.activeSand.add(idx(x, y + k, z));
      }
    }
    if (BLOCKS[id]?.light) {
      for (let k = 1; k <= 3; k++) {
        if (BLOCKS[this.get(x, y + k, z)]?.falls) this.activeSand.add(idx(x, y + k, z));
      }
    }
    return true;
  }

  // ---------------------------------------------------------------- generation
  generate() {
    const rand = mulberry32(this.seed);
    const s = this.seed & 0x7fff;
    const mid = CONFIG.world.surface;

    for (let z = 0; z < D; z++) {
      for (let x = 0; x < W; x++) {
        const ridge = fbm2(x * 0.042, z * 0.042, s);
        const detail = fbm2(x * 0.15, z * 0.15, s + 3);
        let h = Math.round(mid + (ridge - 0.5) * 15 + (detail - 0.5) * 3);
        h = Math.max(22, Math.min(H - 6, h));
        this.heights[z * W + x] = h;
        for (let y = 0; y <= h; y++) {
          let id = B.ASH;
          if (y === 0) id = B.BEDROCK;
          else if (y === h) id = B.LICHEN;
          else if (y >= h - 2 && noise2(x * 0.2, z * 0.2, s + 11) > 0.62) id = B.SAND;
          this.blocks[idx(x, y, z)] = id;
        }
      }
    }

    // Caves: two octaves of 3D noise, plus a handful of carved chambers.
    for (let z = 0; z < D; z++) {
      for (let x = 0; x < W; x++) {
        const h = this.heights[z * W + x];
        for (let y = 2; y < h - 2; y++) {
          const n = fbm3(x * 0.085, y * 0.13, z * 0.085, s + 5);
          if (n > 0.635) this.blocks[idx(x, y, z)] = B.AIR;
        }
      }
    }

    const chambers = [];
    for (let i = 0; i < 7; i++) {
      const cx = 8 + Math.floor(rand() * (W - 16));
      const cz = 8 + Math.floor(rand() * (D - 22));
      const cy = 6 + Math.floor(rand() * 13);
      const r = 2.8 + rand() * 2.6;
      chambers.push({ x: cx, y: cy, z: cz });
      this.carveSphere(cx, cy, cz, r);
    }

    // Ashvein veins: the only source of Lampstones, threaded through the stone.
    for (let v = 0; v < 130; v++) {
      let x = 2 + Math.floor(rand() * (W - 4));
      let z = 2 + Math.floor(rand() * (D - 4));
      let y = 2 + Math.floor(rand() * (this.heights[z * W + x] - 5));
      const len = 4 + Math.floor(rand() * 7);
      for (let i = 0; i < len; i++) {
        if (this.inBounds(x, y, z) && this.blocks[idx(x, y, z)] === B.ASH) {
          this.blocks[idx(x, y, z)] = B.ASHVEIN;
        }
        x += Math.floor(rand() * 3) - 1;
        y += Math.floor(rand() * 3) - 1;
        z += Math.floor(rand() * 3) - 1;
        y = Math.max(2, Math.min(H - 2, y));
      }
    }

    // Ember pockets: a lit hollow with an ember on its floor and ashvein around. The
    // third is the Emberhall, deliberately carved wide: a room you can see across, with
    // old lampstones in its corners and Gloam eating its unlit walls.
    this.emberSpots = [];
    const spots = [
      [12, 11, 14],
      [49, 8, 21],
      [22, 13, 40],
      [44, 6, 47],
      [17, 9, 55],
    ];
    for (const [ex, ey, ez] of spots) {
      const hall = ex === 22 && ez === 40;
      const radius = hall ? 6.4 : 3.9;
      this.carveSphere(ex, ey, ez, radius);
      if (hall) {
        // A level brick floor across the carved bowl, so the hall can be walked and
        // seen across. The ember sits on a one-block dais at chest height.
        for (let dx = -5; dx <= 5; dx++) {
          for (let dz = -5; dz <= 5; dz++) {
            if (dx * dx + dz * dz > 30) continue;
            this.blocks[idx(ex + dx, ey - 2, ez + dz)] = B.BRICK;
            this.blocks[idx(ex + dx, ey - 3, ez + dz)] = B.ASH;
          }
        }
        for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            this.blocks[idx(ex + dx, ey - 1, ez + dz)] = B.BRICK;
          }
        }
        this.blocks[idx(ex, ey, ez)] = B.EMBER;
      } else {
        // A brick dais under each ember, so the room reads as found, not accidental.
        for (let dx = -1; dx <= 1; dx++) {
          for (let dz = -1; dz <= 1; dz++) {
            this.blocks[idx(ex + dx, ey - 2, ez + dz)] = B.BRICK;
          }
        }
        this.blocks[idx(ex, ey - 1, ez)] = B.EMBER;
      }
      for (let k = 0; k < 26; k++) {
        const ox = ex + Math.floor(rand() * 9) - 4;
        const oy = ey + Math.floor(rand() * 7) - 3;
        const oz = ez + Math.floor(rand() * 9) - 4;
        if (this.get(ox, oy, oz) === B.ASH) this.set(ox, oy, oz, B.ASHVEIN, { silent: true });
      }
      if (hall) {
        for (const [lx, ly, lz] of [
          [ex - 4, ey + 2, ez - 3], [ex + 4, ey + 2, ez - 3],
          [ex - 4, ey + 2, ez + 3], [ex + 4, ey + 2, ez + 3],
        ]) {
          this.blocks[idx(lx, ly, lz)] = B.LAMP;
          for (let dy = 1; dy <= 3; dy++) this.blocks[idx(lx, ly - dy, lz)] = B.BRICK;
        }
      }
      // Gloam fingerprints on the walls the lamps do not reach.
      for (let k = 0; k < 10; k++) {
        const a = rand() * Math.PI * 2;
        const b = rand() * Math.PI - Math.PI / 2;
        const gx2 = Math.round(ex + Math.cos(a) * Math.cos(b) * (radius + 0.5));
        const gy2 = Math.round(ey + Math.sin(b) * (radius + 0.5));
        const gz2 = Math.round(ez + Math.sin(a) * Math.cos(b) * (radius + 0.5));
        const here = this.get(gx2, gy2, gz2);
        if (here === B.ASH || here === B.LICHEN) {
          this.blocks[idx(gx2, gy2, gz2)] = B.GLOAM;
          this.gloamCells.push(idx(gx2, gy2, gz2));
        }
      }
      this.emberSpots.push({ x: ex, y: ey, z: ez });
    }

    // Gloam seeds at the bottom of the seam: the rot starts deep and climbs.
    for (let i = 0; i < 110; i++) {
      const gx = 2 + Math.floor(rand() * (W - 4));
      const gz = 2 + Math.floor(rand() * (D - 4));
      const gy = 1 + Math.floor(rand() * 7);
      const here = this.blocks[idx(gx, gy, gz)];
      if (here === B.ASH || here === B.GLOAM) {
        this.blocks[idx(gx, gy, gz)] = B.GLOAM;
        this.gloamCells.push(idx(gx, gy, gz));
      }
    }

    this.buildGate();
    this.digEntrance(rand);
    this.seedWaylamps(rand);

    for (let z = 0; z < D; z++) {
      for (let x = 0; x < W; x++) {
        let h = 0;
        for (let y = H - 1; y >= 0; y--) {
          if (this.blocks[idx(x, y, z)] !== B.AIR) {
            h = y;
            break;
          }
        }
        this.heights[z * W + x] = h;
      }
    }

    this.dirtyChunks.clear();
    for (let cy = 0; cy < CY; cy++) {
      for (let cz = 0; cz < CZ; cz++) {
        for (let cx = 0; cx < CX; cx++) this.dirtyChunks.add((cy * CZ + cz) * CX + cx);
      }
    }
    this.recomputeLight();
    this.lightDirty = false;
  }

  carveSphere(cx, cy, cz, r) {
    const r2 = r * r;
    for (let y = Math.max(1, Math.floor(cy - r)); y <= Math.min(H - 1, Math.ceil(cy + r)); y++) {
      for (let z = Math.max(0, Math.floor(cz - r)); z <= Math.min(D - 1, Math.ceil(cz + r)); z++) {
        for (let x = Math.max(0, Math.floor(cx - r)); x <= Math.min(W - 1, Math.ceil(cx + r)); x++) {
          const dx = x - cx;
          const dy = y - cy;
          const dz = z - cz;
          if (dx * dx + dy * dy + dz * dz <= r2) this.blocks[idx(x, y, z)] = B.AIR;
        }
      }
    }
  }

  buildGate() {
    const gx = this.gate.x;
    const gz = this.gate.z;
    const ground = this.heights[gz * W + gx];
    this.gate.y = ground + 1;

    // A paved yard in front of the gate, so the threshold reads at a glance.
    for (let z = Math.max(2, gz - 9); z <= Math.min(D - 1, gz + 1); z++) {
      for (let x = Math.max(2, gx - 6); x <= Math.min(W - 3, gx + 6); x++) {
        for (let y = Math.max(1, ground - 1); y <= ground; y++) {
          this.blocks[idx(x, y, z)] = B.BRICK;
        }
        for (let y = ground + 1; y <= Math.min(H - 1, ground + 7); y++) {
          this.blocks[idx(x, y, z)] = B.AIR;
        }
      }
    }

    // Two pillars and a lintel: 3 wide, 4 tall, glowing warm.
    for (let y = ground + 1; y <= ground + 4; y++) {
      this.blocks[idx(gx - 2, y, gz)] = B.GATE;
      this.blocks[idx(gx + 2, y, gz)] = B.GATE;
    }
    for (let x = gx - 2; x <= gx + 2; x++) this.blocks[idx(x, ground + 5, gz)] = B.GATE;
    for (let x = gx - 1; x <= gx + 1; x++) {
      for (let y = ground + 1; y <= ground + 4; y++) this.blocks[idx(x, y, gz)] = B.AIR;
    }
    this.blocks[idx(gx, ground + 5, gz)] = B.LAMP;
    this.spawn = { x: gx + 0.5, y: ground + 1.05, z: gz - 8.5 };
  }

  // A crevice beside the gate: the first way down, already faintly lit.
  digEntrance(rand) {
    const gx = this.gate.x;
    const gz = this.gate.z;
    const top = this.heights[gz * W + gx];
    const x0 = gx - 7;
    const z0 = gz - 4;
    for (let y = top; y >= top - 13; y--) {
      const wobble = Math.floor(rand() * 2);
      for (let x = x0; x <= x0 + 2; x++) {
        for (let z = z0; z <= z0 + 2 + wobble; z++) {
          this.blocks[idx(x, y, z)] = B.AIR;
        }
      }
    }
    for (let y = top - 13; y >= top - 18; y--) {
      for (let x = x0 - 2; x <= x0 + 3; x++) {
        for (let z = z0; z <= z0 + 4; z++) {
          if (Math.abs(x - x0) < 3) this.blocks[idx(x, y, z)] = B.AIR;
        }
      }
    }
    this.crevice = { x: x0 + 1, y: top - 4, z: z0 + 1 };
  }

  // Old lampstones left in the rock: safe rooms to aim for while descending.
  seedWaylamps(rand) {
    this.waylamps = [];
    const gx = this.gate.x;
    const gz = this.gate.z;
    const top = this.heights[gz * W + gx];
    const spots = [
      [gx - 6, top - 5, gz - 2],
      [gx - 6, top - 13, gz - 2],
      [gx - 12, top - 19, gz - 12],
      [gx + 9, top - 21, gz - 24],
    ];
    for (const [x, y, z] of spots) {
      const px = Math.max(1, Math.min(W - 2, x));
      const pz = Math.max(1, Math.min(D - 2, z));
      if (this.blocks[idx(px, y, pz)] !== B.AIR) this.blocks[idx(px, y, pz)] = B.AIR;
      const ny = Math.max(2, Math.min(H - 2, y));
      this.blocks[idx(px, ny, pz)] = B.LAMP;
      this.waylamps.push({ x: px, y: ny, z: pz });
    }
  }

  // ------------------------------------------------------------------- light
  // A plain flood fill from every glowing block. Light 15 is a Lampstone, and each
  // step costs the block it enters: the Gloam's cost of 9 is why its hollows go black.
  recomputeLight() {
    const light = this.light;
    light.fill(0);
    const queue = [];
    for (let i = 0; i < this.blocks.length; i++) {
      const id = this.blocks[i];
      const emit = id === B.AIR ? 0 : BLOCKS[id].light;
      if (emit) {
        light[i] = emit;
        queue.push(i);
      }
    }
    let head = 0;
    const area = W * D;
    while (head < queue.length) {
      const i = queue[head++];
      const level = light[i];
      if (level <= 1) continue;
      const y = (i / area) | 0;
      const rest = i - y * area;
      const z = (rest / W) | 0;
      const x = rest - z * W;
      for (let d = 0; d < 6; d++) {
        const nx = x + (d === 0 ? 1 : d === 1 ? -1 : 0);
        const ny = y + (d === 2 ? 1 : d === 3 ? -1 : 0);
        const nz = z + (d === 4 ? 1 : d === 5 ? -1 : 0);
        if (nx < 0 || nx >= W || ny < 0 || ny >= H || nz < 0 || nz >= D) continue;
        const ni = (ny * D + nz) * W + nx;
        const id = this.blocks[ni];
        const cost = id === B.AIR ? 1 : BLOCKS[id].lightCost;
        const nl = level - cost;
        if (nl > light[ni]) {
          light[ni] = nl;
          queue.push(ni);
        }
      }
    }
    this.lightDirty = false;
  }

  // How much gloam crowds a point: 0 calm, 1 drowning. Drives the wick drain.
  gloamPressure(x, y, z, radius = CONFIG.wick.creepRadius) {
    let hits = 0;
    let total = 0;
    const r = Math.ceil(radius);
    for (let dy = -r; dy <= r; dy += 1) {
      for (let dz = -r; dz <= r; dz += 1) {
        for (let dx = -r; dx <= r; dx += 1) {
          const d2 = dx * dx + dy * dy + dz * dz;
          if (d2 > radius * radius) continue;
          total++;
          if (this.get(Math.floor(x) + dx, Math.floor(y) + dy, Math.floor(z) + dz) === B.GLOAM) hits++;
        }
      }
    }
    return total ? Math.min(1, (hits / total) * 9) : 0;
  }

  // ------------------------------------------------------------------- gloam
  // Rot spreads from gloam into unlit stone. Lit stone is safe, so every lamp you
  // place is a wall the rot cannot pass.
  tickGloam(dt, intensity = 1) {
    this.gloamTimer += dt;
    const period = CONFIG.gloam.period / Math.max(0.5, intensity);
    if (this.gloamTimer < period) return null;
    this.gloamTimer = 0;
    if (!this.gloamCells.length) return null;
    const want = Math.max(1, Math.round(CONFIG.gloam.conversions * Math.min(2, intensity)));
    let converted = 0;
    let touched = null;
    for (let attempt = 0; attempt < 120 && converted < want; attempt++) {
      const pick = this.gloamCells[(Math.random() * this.gloamCells.length) | 0];
      const y = (pick / (W * D)) | 0;
      const rest = pick - y * W * D;
      const z = (rest / W) | 0;
      const x = rest - z * W;
      // A mined gloam cell is still in the list; it must not keep seeding rot from air.
      if (this.get(x, y, z) !== B.GLOAM) continue;
      const dir = (Math.random() * 6) | 0;
      const nx = x + (dir === 0 ? 1 : dir === 1 ? -1 : 0);
      const ny = y + (dir === 2 ? 1 : dir === 3 ? -1 : 0);
      const nz = z + (dir === 4 ? 1 : dir === 5 ? -1 : 0);
      if (!this.inBounds(nx, ny, nz)) continue;
      const id = this.get(nx, ny, nz);
      if (id === B.AIR || id === B.BEDROCK || id === B.GATE || id === B.LAMP || id === B.EMBER) continue;
      if (id === B.GLOAM) continue;
      if (this.lightAt(nx, ny, nz) > CONFIG.gloam.maxLight) continue;
      this.set(nx, ny, nz, B.GLOAM, { silent: true });
      this.markDirty(nx, ny, nz);
      converted++;
      touched = { x: nx, y: ny, z: nz };
    }
    if (converted) {
      this.gloamConverted += converted;
      this.lightDirty = true;
      return touched;
    }
    return null;
  }

  // --------------------------------------------------------------------- sand
  tickSand(dt) {
    this.sandTimer += dt;
    if (this.sandTimer < CONFIG.sand.step) return false;
    this.sandTimer = 0;
    if (!this.activeSand.size) return false;
    let moved = false;
    const next = new Set();
    let budget = CONFIG.sand.maxActive;
    for (const i of this.activeSand) {
      if (budget-- <= 0) break;
      const y = (i / (W * D)) | 0;
      const rest = i - y * W * D;
      const z = (rest / W) | 0;
      const x = rest - z * W;
      if (this.get(x, y, z) !== B.SAND) continue;
      const below = this.get(x, y - 1, z);
      if (below === B.AIR) {
        this.set(x, y, z, B.AIR, { silent: false });
        this.set(x, y - 1, z, B.SAND, { silent: true });
        this.markDirty(x, y, z);
        next.add(idx(x, y - 1, z));
        moved = true;
      } else {
        next.add(i);
      }
    }
    this.activeSand = next;
    return moved;
  }

  wakeSandAround(x, y, z) {
    for (let dy = 1; dy <= 3; dy++) {
      for (let dz = -1; dz <= 1; dz++) {
        for (let dx = -1; dx <= 1; dx++) {
          if (this.get(x + dx, y + dy, z + dz) === B.SAND) this.activeSand.add(idx(x + dx, y + dy, z + dz));
        }
      }
    }
  }

  // Nearest lit point to stand near (lamp, gate, ember) — used by the HUD compass.
  nearestBeacon(x, y, z) {
    let best = null;
    let bestD = Infinity;
    const consider = (candidates) => {
      for (const p of candidates) {
        const d = (p.x - x) ** 2 + (p.y - y) ** 2 + (p.z - z) ** 2;
        if (d < bestD) {
          bestD = d;
          best = p;
        }
      }
    };
    consider([{ x: this.gate.x, y: this.gate.y, z: this.gate.z }]);
    if (this.waylamps) consider(this.waylamps);
    if (this.emberSpots) consider(this.emberSpots);
    return best ? { point: best, distance: Math.sqrt(bestD) } : null;
  }
}
