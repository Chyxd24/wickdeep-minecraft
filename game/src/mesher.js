// Turns a 16x16x16 chunk of the voxel array into triangles: one quad per exposed
// face, shaded by which way the face points, darkened at its corners by the blocks
// around it, and lit by the world's light field. Nothing is drawn inside solid rock.

import { BLOCKS } from './blocks.js';
import { W, H, D, CH } from './world.js';

const STRIDE = 8; // x y z  r g b  light  emissive

// face normal axis (0=x 1=y 2=z), sign, and how bright that face is.
const FACES = [
  { axis: 0, sign: 1, shade: 0.82 },
  { axis: 0, sign: -1, shade: 0.7 },
  { axis: 1, sign: 1, shade: 1.0 },
  { axis: 1, sign: -1, shade: 0.48 },
  { axis: 2, sign: 1, shade: 0.88 },
  { axis: 2, sign: -1, shade: 0.64 },
];

const AO_LEVELS = [0.46, 0.66, 0.84, 1.0];

// Per-block colour jitter so a wall of Ashstone is not one flat colour.
function blockTint(id, x, y, z) {
  const def = BLOCKS[id];
  const base = def.color;
  const alt = def.speckle ?? base;
  let h = Math.imul(x + 13, 0x9e3779b1) ^ Math.imul(y + 7, 0x85ebca6b) ^ Math.imul(z + 29, 0xc2b2ae35);
  h ^= h >>> 15;
  const t = ((h >>> 0) % 1000) / 1000;
  const mix = 0.22 + t * 0.55;
  return [
    base[0] + (alt[0] - base[0]) * mix,
    base[1] + (alt[1] - base[1]) * mix,
    base[2] + (alt[2] - base[2]) * mix,
  ];
}

const solidAt = (world, x, y, z) => world.get(x, y, z) !== 0;

export function buildChunkMesh(world, cx, cy, cz) {
  const out = [];
  const x0 = cx * CH;
  const y0 = cy * CH;
  const z0 = cz * CH;

  for (let y = y0; y < y0 + CH; y++) {
    for (let z = z0; z < z0 + CH; z++) {
      for (let x = x0; x < x0 + CH; x++) {
        const id = world.blocks[(y * D + z) * W + x];
        if (id === 0) continue;
        const def = BLOCKS[id];
        const tint = blockTint(id, x, y, z);

        for (let f = 0; f < 6; f++) {
          const face = FACES[f];
          const nx = x + (face.axis === 0 ? face.sign : 0);
          const ny = y + (face.axis === 1 ? face.sign : 0);
          const nz = z + (face.axis === 2 ? face.sign : 0);
          if (solidAt(world, nx, ny, nz)) continue;

          const light = Math.min(15, world.light[(ny * D + nz) * W + nx] ?? 0) / 15;
          const bAxis = face.axis === 0 ? 1 : 0;
          const cAxis = face.axis === 2 ? 1 : 2;
          const base = [nx, ny, nz];

          const corners = [
            [0, 0],
            [1, 0],
            [1, 1],
            [0, 1],
          ];
          const verts = [];
          for (const [bo, co] of corners) {
            const u = bo === 1 ? 1 : -1;
            const v = co === 1 ? 1 : -1;
            const s1 = probe(world, base, bAxis, u);
            const s2 = probe(world, base, cAxis, v);
            const cn = probe2(world, base, bAxis, u, cAxis, v);
            const ao = AO_LEVELS[3 - (s1 + s2 + cn)];

            const px = [0, 0, 0];
            px[face.axis] = face.sign === 1 ? 1 : 0;
            px[bAxis] = bo;
            px[cAxis] = co;

            const shade = face.shade * ao;
            verts.push([
              x + px[0],
              y + px[1],
              z + px[2],
              tint[0] * shade,
              tint[1] * shade,
              tint[2] * shade,
              light,
              def.emissive ?? 0,
            ]);
          }
          for (const [a, b, c] of [[0, 1, 2], [0, 2, 3]]) {
            for (const k of [a, b, c]) out.push(...verts[k]);
          }
        }
      }
    }
  }

  return new Float32Array(out);
}

function probe(world, base, axis, dir) {
  const x = base[0] + (axis === 0 ? dir : 0);
  const y = base[1] + (axis === 1 ? dir : 0);
  const z = base[2] + (axis === 2 ? dir : 0);
  return solidAt(world, x, y, z) ? 1 : 0;
}

function probe2(world, base, axisA, dirA, axisB, dirB) {
  const x = base[0] + (axisA === 0 ? dirA : 0) + (axisB === 0 ? dirB : 0);
  const y = base[1] + (axisA === 1 ? dirA : 0) + (axisB === 1 ? dirB : 0);
  const z = base[2] + (axisA === 2 ? dirA : 0) + (axisB === 2 ? dirB : 0);
  return solidAt(world, x, y, z) ? 1 : 0;
}

export const VERTEX_STRIDE = STRIDE;

// A wireframe box around the block under the crosshair: two floats per vertex
// (position + a little pull toward the camera happens in the shader).
export function buildWireBox(x, y, z) {
  const e = 0.004;
  const lo = [x - e, y - e, z - e];
  const hi = [x + 1 + e, y + 1 + e, z + 1 + e];
  const c = [
    [lo[0], lo[1], lo[2]],
    [hi[0], lo[1], lo[2]],
    [hi[0], lo[1], hi[2]],
    [lo[0], lo[1], hi[2]],
    [lo[0], hi[1], lo[2]],
    [hi[0], hi[1], lo[2]],
    [hi[0], hi[1], hi[2]],
    [lo[0], hi[1], hi[2]],
  ];
  const edges = [
    [0, 1], [1, 2], [2, 3], [3, 0],
    [4, 5], [5, 6], [6, 7], [7, 4],
    [0, 4], [1, 5], [2, 6], [3, 7],
  ];
  const out = [];
  for (const [a, b] of edges) {
    out.push(...c[a], ...c[b]);
  }
  return new Float32Array(out);
}
