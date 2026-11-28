// The WebGL1 face of Wickdeep. It draws one buffer per 16-cube chunk of the world,
// lights every vertex from the world's own light field, adds the moving lantern as a
// second light in the shader, and fogs everything into the same indigo the sky ends
// at. There is no texture anywhere: the material is per-block tint, face shade and
// the block's own emissive value.

import { CONFIG, PALETTE } from './config.js';
import { W, H, D, CH, CX, CZ, CY } from './world.js';
import { buildChunkMesh, buildWireBox } from './mesher.js';

// --------------------------------------------------------------------- matrix
function perspective(fovy, aspect, near, far) {
  const f = 1 / Math.tan(fovy / 2);
  const nf = 1 / (near - far);
  return new Float32Array([
    f / aspect, 0, 0, 0,
    0, f, 0, 0,
    0, 0, (far + near) * nf, -1,
    0, 0, 2 * far * near * nf, 0,
  ]);
}

function lookAt(eye, target, up) {
  let zx = eye[0] - target[0];
  let zy = eye[1] - target[1];
  let zz = eye[2] - target[2];
  let len = Math.hypot(zx, zy, zz) || 1;
  zx /= len; zy /= len; zz /= len;
  let xx = up[1] * zz - up[2] * zy;
  let xy = up[2] * zx - up[0] * zz;
  let xz = up[0] * zy - up[1] * zx;
  len = Math.hypot(xx, xy, xz) || 1;
  xx /= len; xy /= len; xz /= len;
  const yx = zy * xz - zz * xy;
  const yy = zz * xx - zx * xz;
  const yz = zx * xy - zy * xx;
  return new Float32Array([
    xx, yx, zx, 0,
    xy, yy, zy, 0,
    xz, yz, zz, 0,
    -(xx * eye[0] + xy * eye[1] + xz * eye[2]),
    -(yx * eye[0] + yy * eye[1] + yz * eye[2]),
    -(zx * eye[0] + zy * eye[1] + zz * eye[2]),
    1,
  ]);
}

function multiply(a, b) {
  const out = new Float32Array(16);
  for (let c = 0; c < 4; c++) {
    const bc = c * 4;
    for (let r = 0; r < 4; r++) {
      out[bc + r] =
        a[r] * b[bc] +
        a[4 + r] * b[bc + 1] +
        a[8 + r] * b[bc + 2] +
        a[12 + r] * b[bc + 3];
    }
  }
  return out;
}

// -------------------------------------------------------------------- shaders
const VERT = `
attribute vec3 aPos;
attribute vec3 aColor;
attribute float aLight;
attribute float aEmissive;
uniform mat4 uViewProj;
uniform vec3 uCam;
varying vec3 vColor;
varying vec3 vWorld;
varying float vLight;
varying float vEmissive;
varying float vDist;
void main() {
  vColor = aColor;
  vWorld = aPos;
  vLight = aLight;
  vEmissive = aEmissive;
  vDist = distance(aPos, uCam);
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const FRAG = `
precision mediump float;
varying vec3 vColor;
varying vec3 vWorld;
varying float vLight;
varying float vEmissive;
varying float vDist;
uniform vec3 uFogColor;
uniform vec2 uFogRange;
uniform vec3 uLanternColor;
uniform float uLantern;
uniform float uLanternRange;
uniform float uTime;
void main() {
  float lamp = uLantern * pow(max(0.0, 1.0 - vDist / uLanternRange), 1.55);
  lamp *= 0.93 + 0.07 * sin(uTime * 9.0 + vDist * 1.7);
  float lit = max(vLight, lamp);
  vec3 base = vColor * (0.075 + lit * 0.86);
  base += uLanternColor * lamp * 0.44 * vColor;
  // Quarter-block grain: the stone is one colour per block, so the surface detail has
  // to come from the shader. It reads as compacted ash rather than flat plastic.
  vec3 cell = floor(vWorld * 4.0);
  float grain = fract(sin(dot(cell, vec3(12.9898, 78.233, 37.719))) * 43758.5453);
  base *= 0.88 + 0.24 * grain;
  float seam = smoothstep(0.0, 0.05, min(min(fract(vWorld.x), fract(vWorld.y)), fract(vWorld.z)));
  base *= 0.94 + 0.06 * seam;
  // Emissive blocks keep their own hue instead of clipping to white.
  base += vColor * vEmissive * 0.34;
  float fog = smoothstep(uFogRange.x, uFogRange.y, vDist);
  vec3 col = mix(base, uFogColor, fog);
  // A whisper of dither keeps big dark faces from banding.
  float d = fract(sin(dot(gl_FragCoord.xy, vec2(12.9898, 78.233))) * 43758.5453);
  col += (d - 0.5) * 0.006;
  gl_FragColor = vec4(col, 1.0);
}`;

const SKY_VERT = `
attribute vec2 aPos;
void main() { gl_Position = vec4(aPos, 0.0, 1.0); }`;

const SKY_FRAG = `
precision mediump float;
uniform vec2 uRes;
uniform float uTime;
uniform vec3 uTop;
uniform vec3 uHorizon;
float hash(vec2 p) {
  return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
}
void main() {
  vec2 uv = gl_FragCoord.xy / uRes;
  float h = uv.y;
  vec3 col = mix(uHorizon, uTop, smoothstep(0.05, 0.92, h));
  // Low band of gloam light behind the seam, like weather under the horizon.
  float band = exp(-pow((h - 0.24) * 7.5, 2.0));
  col += vec3(0.16, 0.055, 0.21) * band * (0.5 + 0.5 * sin(uv.x * 5.0 + uTime * 0.08));
  // Stars, sparse and cold, only high up.
  vec2 cells = floor(gl_FragCoord.xy / 3.0);
  float s = hash(cells);
  float star = step(0.9965, s) * smoothstep(0.42, 0.9, h);
  float tw = 0.55 + 0.45 * sin(uTime * 0.9 + s * 40.0);
  col += vec3(0.72, 0.8, 0.95) * star * tw * 0.8;
  // Two faint aurora veils in the gloam's colour.
  float veil = sin(uv.x * 4.0 + uv.y * 7.0 + uTime * 0.05) * 0.5 + 0.5;
  col += vec3(0.12, 0.03, 0.18) * veil * smoothstep(0.2, 0.55, h) * 0.16;
  gl_FragColor = vec4(col, 1.0);
}`;

const LINE_VERT = `
attribute vec3 aPos;
uniform mat4 uViewProj;
uniform vec3 uCam;
varying float vDist;
void main() {
  vDist = distance(aPos, uCam);
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const LINE_FRAG = `
precision mediump float;
varying float vDist;
uniform vec3 uColor;
uniform float uOpacity;
void main() {
  float fade = 1.0 - smoothstep(2.0, 8.0, vDist);
  gl_FragColor = vec4(uColor, uOpacity * (0.55 + 0.45 * fade));
}`;

const PART_VERT = `
attribute vec3 aPos;
attribute vec3 aColor;
attribute float aSize;
attribute float aLife;
uniform mat4 uViewProj;
uniform vec3 uCam;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vColor = aColor;
  vAlpha = clamp(aLife, 0.0, 1.0);
  float d = distance(aPos, uCam);
  gl_PointSize = clamp(aSize * (110.0 / max(1.0, d)), 1.5, 9.0);
  gl_Position = uViewProj * vec4(aPos, 1.0);
}`;

const PART_FRAG = `
precision mediump float;
varying vec3 vColor;
varying float vAlpha;
void main() {
  vec2 p = gl_PointCoord - vec2(0.5);
  float r = length(p);
  if (r > 0.5) discard;
  float a = smoothstep(0.5, 0.05, r) * vAlpha;
  gl_FragColor = vec4(vColor * (0.85 + 0.6 * a), a);
}`;

// -------------------------------------------------------------------- helpers
function compile(gl, type, source) {
  const shader = gl.createShader(type);
  gl.shaderSource(shader, source);
  gl.compileShader(shader);
  if (!gl.getShaderParameter(shader, gl.COMPILE_STATUS)) {
    const log = gl.getShaderInfoLog(shader);
    gl.deleteShader(shader);
    throw new Error(`Wickdeep shader failed to compile: ${log}`);
  }
  return shader;
}

function program(gl, vert, frag) {
  const p = gl.createProgram();
  gl.attachShader(p, compile(gl, gl.VERTEX_SHADER, vert));
  gl.attachShader(p, compile(gl, gl.FRAGMENT_SHADER, frag));
  gl.linkProgram(p);
  if (!gl.getProgramParameter(p, gl.LINK_STATUS)) {
    throw new Error(`Wickdeep shader failed to link: ${gl.getProgramInfoLog(p)}`);
  }
  return p;
}

export class Renderer {
  constructor(canvas, world) {
    this.canvas = canvas;
    this.world = world;
    this.gl = canvas.getContext('webgl', {
      alpha: false,
      antialias: true,
      depth: true,
      stencil: false,
      powerPreference: 'high-performance',
      preserveDrawingBuffer: true,
    });
    if (!this.gl) throw new Error('WebGL is not available in this browser');
    const gl = this.gl;
    this.dpr = 1;

    this.worldProgram = program(gl, VERT, FRAG);
    this.uWorld = {
      viewProj: gl.getUniformLocation(this.worldProgram, 'uViewProj'),
      cam: gl.getUniformLocation(this.worldProgram, 'uCam'),
      fogColor: gl.getUniformLocation(this.worldProgram, 'uFogColor'),
      fogRange: gl.getUniformLocation(this.worldProgram, 'uFogRange'),
      lanternColor: gl.getUniformLocation(this.worldProgram, 'uLanternColor'),
      lantern: gl.getUniformLocation(this.worldProgram, 'uLantern'),
      lanternRange: gl.getUniformLocation(this.worldProgram, 'uLanternRange'),
      time: gl.getUniformLocation(this.worldProgram, 'uTime'),
    };
    this.aWorld = {
      pos: gl.getAttribLocation(this.worldProgram, 'aPos'),
      color: gl.getAttribLocation(this.worldProgram, 'aColor'),
      light: gl.getAttribLocation(this.worldProgram, 'aLight'),
      emissive: gl.getAttribLocation(this.worldProgram, 'aEmissive'),
    };

    this.skyProgram = program(gl, SKY_VERT, SKY_FRAG);
    this.uSky = {
      res: gl.getUniformLocation(this.skyProgram, 'uRes'),
      time: gl.getUniformLocation(this.skyProgram, 'uTime'),
      top: gl.getUniformLocation(this.skyProgram, 'uTop'),
      horizon: gl.getUniformLocation(this.skyProgram, 'uHorizon'),
    };
    this.aSky = gl.getAttribLocation(this.skyProgram, 'aPos');
    this.skyBuffer = gl.createBuffer();
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW);

    this.lineProgram = program(gl, LINE_VERT, LINE_FRAG);
    this.uLine = {
      viewProj: gl.getUniformLocation(this.lineProgram, 'uViewProj'),
      cam: gl.getUniformLocation(this.lineProgram, 'uCam'),
      color: gl.getUniformLocation(this.lineProgram, 'uColor'),
      opacity: gl.getUniformLocation(this.lineProgram, 'uOpacity'),
    };
    this.aLine = gl.getAttribLocation(this.lineProgram, 'aPos');
    this.selectionBuffer = gl.createBuffer();
    this.selectionKey = null;

    this.partProgram = program(gl, PART_VERT, PART_FRAG);
    this.uPart = {
      viewProj: gl.getUniformLocation(this.partProgram, 'uViewProj'),
      cam: gl.getUniformLocation(this.partProgram, 'uCam'),
    };
    this.aPart = {
      pos: gl.getAttribLocation(this.partProgram, 'aPos'),
      color: gl.getAttribLocation(this.partProgram, 'aColor'),
      size: gl.getAttribLocation(this.partProgram, 'aSize'),
      life: gl.getAttribLocation(this.partProgram, 'aLife'),
    };
    this.partBuffer = gl.createBuffer();
    this.partData = new Float32Array(CONFIG.sand.maxActive * 8 + 8);
    this.partLen = 0;

    this.chunks = new Map();
    this.buildAll();
  }

  setWorld(world) {
    const gl = this.gl;
    for (const { buffer } of this.chunks.values()) gl.deleteBuffer(buffer);
    this.chunks.clear();
    this.world = world;
    this.selectionKey = null;
    this.buildAll();
  }

  resize() {
    const dpr = Math.min(window.devicePixelRatio || 1, 1.5);
    const width = Math.max(1, Math.floor(this.canvas.clientWidth * dpr));
    const height = Math.max(1, Math.floor(this.canvas.clientHeight * dpr));
    if (this.canvas.width !== width || this.canvas.height !== height) {
      this.canvas.width = width;
      this.canvas.height = height;
    }
    this.dpr = dpr;
  }

  buildAll() {
    const world = this.world;
    for (let cy = 0; cy < CY; cy++) {
      for (let cz = 0; cz < CZ; cz++) {
        for (let cx = 0; cx < CX; cx++) {
          const key = (cy * CZ + cz) * CX + cx;
          this.buildChunk(cx, cy, cz, key);
        }
      }
    }
    world.dirtyChunks.clear();
  }

  buildChunk(cx, cy, cz, key) {
    const gl = this.gl;
    const mesh = buildChunkMesh(this.world, cx, cy, cz);
    const existing = this.chunks.get(key);
    if (mesh.length === 0) {
      if (existing) {
        gl.deleteBuffer(existing.buffer);
        this.chunks.delete(key);
      }
      return;
    }
    let entry = existing;
    if (!entry) {
      entry = { buffer: gl.createBuffer(), count: 0 };
      this.chunks.set(key, entry);
    }
    gl.bindBuffer(gl.ARRAY_BUFFER, entry.buffer);
    gl.bufferData(gl.ARRAY_BUFFER, mesh, gl.DYNAMIC_DRAW);
    entry.count = mesh.length / 8;
  }

  flushDirty(budget = 4) {
    const dirty = this.world.dirtyChunks;
    if (dirty.size === 0) return;
    let done = 0;
    for (const key of dirty) {
      const cx = key % CX;
      const rest = (key / CX) | 0;
      const cz = rest % CZ;
      const cy = (rest / CZ) | 0;
      this.buildChunk(cx, cy, cz, key);
      dirty.delete(key);
      if (++done >= budget) break;
    }
  }

  render(view) {
    const gl = this.gl;
    this.resize();
    const width = this.canvas.width;
    const height = this.canvas.height;

    this.flushDirty(6);

    const proj = perspective((view.camera.fov * Math.PI) / 180, width / height, CONFIG.camera.near, CONFIG.camera.far);
    const viewMat = lookAt(view.camera.position, view.camera.target, [0, 1, 0]);
    const viewProj = multiply(proj, viewMat);
    const cam = view.camera.position;

    gl.viewport(0, 0, width, height);
    gl.clearColor(PALETTE.ink[0], PALETTE.ink[1], PALETTE.ink[2], 1);
    gl.enable(gl.DEPTH_TEST);
    gl.depthFunc(gl.LEQUAL);
    gl.disable(gl.BLEND);
    gl.clear(gl.COLOR_BUFFER_BIT | gl.DEPTH_BUFFER_BIT);

    // Sky first, with depth writing off so it never covers the seam.
    gl.disable(gl.DEPTH_TEST);
    gl.depthMask(false);
    gl.useProgram(this.skyProgram);
    gl.uniform2f(this.uSky.res, width, height);
    gl.uniform1f(this.uSky.time, view.time);
    gl.uniform3fv(this.uSky.top, PALETTE.skyTop);
    gl.uniform3fv(this.uSky.horizon, PALETTE.skyHorizon);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.skyBuffer);
    gl.enableVertexAttribArray(this.aSky);
    gl.vertexAttribPointer(this.aSky, 2, gl.FLOAT, false, 0, 0);
    gl.drawArrays(gl.TRIANGLES, 0, 3);
    gl.disableVertexAttribArray(this.aSky);
    gl.depthMask(true);
    gl.enable(gl.DEPTH_TEST);

    // The seam itself.
    gl.useProgram(this.worldProgram);
    gl.uniformMatrix4fv(this.uWorld.viewProj, false, viewProj);
    gl.uniform3fv(this.uWorld.cam, cam);
    gl.uniform3fv(this.uWorld.fogColor, PALETTE.fog);
    gl.uniform2f(this.uWorld.fogRange, CONFIG.fog.start, CONFIG.fog.end);
    gl.uniform3fv(this.uWorld.lanternColor, PALETTE.amber);
    gl.uniform1f(this.uWorld.lantern, view.lanternPower ?? CONFIG.lantern.power);
    gl.uniform1f(this.uWorld.lanternRange, CONFIG.lantern.range);
    gl.uniform1f(this.uWorld.time, view.time);

    for (const { buffer, count } of this.chunks.values()) {
      gl.bindBuffer(gl.ARRAY_BUFFER, buffer);
      gl.enableVertexAttribArray(this.aWorld.pos);
      gl.enableVertexAttribArray(this.aWorld.color);
      gl.enableVertexAttribArray(this.aWorld.light);
      gl.enableVertexAttribArray(this.aWorld.emissive);
      const stride = 8 * 4;
      gl.vertexAttribPointer(this.aWorld.pos, 3, gl.FLOAT, false, stride, 0);
      gl.vertexAttribPointer(this.aWorld.color, 3, gl.FLOAT, false, stride, 12);
      gl.vertexAttribPointer(this.aWorld.light, 1, gl.FLOAT, false, stride, 24);
      gl.vertexAttribPointer(this.aWorld.emissive, 1, gl.FLOAT, false, stride, 28);
      gl.drawArrays(gl.TRIANGLES, 0, count);
    }

    // The block under the crosshair.
    if (view.selection) {
      const key = `${view.selection.x},${view.selection.y},${view.selection.z}`;
      if (key !== this.selectionKey) {
        this.selectionKey = key;
        const wire = buildWireBox(view.selection.x, view.selection.y, view.selection.z);
        gl.bindBuffer(gl.ARRAY_BUFFER, this.selectionBuffer);
        gl.bufferData(gl.ARRAY_BUFFER, wire, gl.DYNAMIC_DRAW);
      }
      gl.useProgram(this.lineProgram);
      gl.uniformMatrix4fv(this.uLine.viewProj, false, viewProj);
      gl.uniform3fv(this.uLine.cam, cam);
      gl.uniform3fv(this.uLine.color, PALETTE.amber);
      gl.uniform1f(this.uLine.opacity, 0.62 + Math.sin(view.time * 6) * 0.08);
      gl.bindBuffer(gl.ARRAY_BUFFER, this.selectionBuffer);
      gl.enableVertexAttribArray(this.aLine);
      gl.vertexAttribPointer(this.aLine, 3, gl.FLOAT, false, 0, 0);
      gl.drawArrays(gl.LINES, 0, 24);
      gl.disableVertexAttribArray(this.aLine);
    }

    // Ember dust, break sparks and the gate's slow motes.
    this.drawParticles(view.particles ?? [], viewProj, cam);
  }

  drawParticles(particles, viewProj, cam) {
    if (particles.length === 0) return;
    const gl = this.gl;
    const data = this.partData;
    let n = 0;
    for (const p of particles) {
      if (n + 8 > data.length) break;
      data[n++] = p.x;
      data[n++] = p.y;
      data[n++] = p.z;
      data[n++] = p.color[0];
      data[n++] = p.color[1];
      data[n++] = p.color[2];
      data[n++] = p.size;
      data[n++] = p.life / p.max;
    }
    if (n === 0) return;
    gl.useProgram(this.partProgram);
    gl.uniformMatrix4fv(this.uPart.viewProj, false, viewProj);
    gl.uniform3fv(this.uPart.cam, cam);
    gl.bindBuffer(gl.ARRAY_BUFFER, this.partBuffer);
    gl.bufferData(gl.ARRAY_BUFFER, data.subarray(0, n), gl.DYNAMIC_DRAW);
    const stride = 8 * 4;
    gl.enableVertexAttribArray(this.aPart.pos);
    gl.enableVertexAttribArray(this.aPart.color);
    gl.enableVertexAttribArray(this.aPart.size);
    gl.enableVertexAttribArray(this.aPart.life);
    gl.vertexAttribPointer(this.aPart.pos, 3, gl.FLOAT, false, stride, 0);
    gl.vertexAttribPointer(this.aPart.color, 3, gl.FLOAT, false, stride, 12);
    gl.vertexAttribPointer(this.aPart.size, 1, gl.FLOAT, false, stride, 24);
    gl.vertexAttribPointer(this.aPart.life, 1, gl.FLOAT, false, stride, 28);
    gl.enable(gl.BLEND);
    gl.blendFunc(gl.SRC_ALPHA, gl.ONE);
    gl.depthMask(false);
    gl.drawArrays(gl.POINTS, 0, n / 8);
    gl.depthMask(true);
    gl.disable(gl.BLEND);
    gl.disableVertexAttribArray(this.aPart.pos);
    gl.disableVertexAttribArray(this.aPart.color);
    gl.disableVertexAttribArray(this.aPart.size);
    gl.disableVertexAttribArray(this.aPart.life);
  }
}
