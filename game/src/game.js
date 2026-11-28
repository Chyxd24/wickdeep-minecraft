// Wickdeep's run: title, play, pause, the gate and the snuffing. The world module owns
// the blocks and the rot, the player owns the body, the renderer owns the picture, the
// HUD owns the numbers — this file is the rule that ties them together. The twist lives
// in three places here: the wick only recovers in light, lamps are permanent walls the
// Gloam cannot pass, and embers are only banked by carrying them back to the gate.

import { CONFIG } from './config.js';
import { B, HOTBAR, blockOf } from './blocks.js';
import { World } from './world.js';
import { Player } from './player.js';
import { Renderer } from './render.js';
import { HUD } from './hud.js';
import { AudioEngine } from './audio.js';

const clamp = (v, lo, hi) => Math.max(lo, Math.min(hi, v));
const hypot = (x, z) => Math.sqrt(x * x + z * z);

function timeText(seconds) {
  const s = Math.max(0, Math.floor(seconds));
  return `${String(Math.floor(s / 60)).padStart(2, '0')}:${String(s % 60).padStart(2, '0')}`;
}

export class Game {
  constructor(canvas) {
    this.canvas = canvas;
    this.seed = CONFIG.seed;
    this.world = new World(this.seed);
    this.player = new Player(this.world);
    this.renderer = new Renderer(canvas, this.world);
    this.hud = new HUD();
    this.audio = new AudioEngine();

    this.state = 'title';
    this.time = 0;
    this.elapsed = 0;
    this.lastFrame = performance.now();
    this.lightClock = 0;
    this.pressureClock = 0;
    this.pressure = 0;
    this.particles = [];
    this.moteClock = 0;
    this.toastClock = 0;
    this.soundClock = 0;
    this.lockHeld = false;
    this.ignoreUnlock = false;

    this.keys = new Set();
    this.mouse = { left: false, right: false };
    this.active = 0;
    this.inventory = { lamp: CONFIG.goal.startLamps, brick: 24, sand: 16 };
    this.wick = CONFIG.wick.max;
    this.carried = 0;
    this.banked = 0;
    this.target = null;
    this.targetName = '';
    this.mining = { progress: 0, key: '' };
    this.stats = { mined: 0, placed: 0, deepest: 0, embers: 0 };
    this.gateDistance = 0;
    this.compass = 0;
    this.rotToastAt = -10;

    this.bind();
    this.hud.setVisible(false);
    this.updateSeedLabel();
    requestAnimationFrame((now) => this.frame(now));
  }

  // ------------------------------------------------------------------ plumbing
  bind() {
    document.getElementById('start').addEventListener('click', () => this.start());
    document.getElementById('resume').addEventListener('click', () => this.resume());
    document.getElementById('restart').addEventListener('click', () => this.start());
    document.getElementById('restart-pause').addEventListener('click', () => this.start());

    window.addEventListener('keydown', (event) => {
      if (event.code === 'Space' || event.code === 'Tab') event.preventDefault();
      this.keys.add(event.code);
      if (event.repeat) return;
      if (event.code === 'Digit1' || event.code === 'Digit2' || event.code === 'Digit3') {
        this.active = Number(event.code.slice(-1)) - 1;
        return;
      }
      if (event.code === 'KeyE' && this.state === 'playing') this.bankEmbers();
      if (event.code === 'Escape') {
        if (this.state === 'playing') this.pause();
        else if (this.state === 'paused') this.resume();
      }
      if (event.code === 'KeyM') {
        const muted = this.audio.toggleMute();
        this.hud.toast(muted ? 'Sound muted' : 'Sound on', muted ? 'warn' : 'good');
      }
      if ((event.code === 'KeyR' || event.code === 'Enter') && (this.state === 'won' || this.state === 'dead')) {
        this.start();
      }
    });

    window.addEventListener('keyup', (event) => this.keys.delete(event.code));
    window.addEventListener('blur', () => {
      this.keys.clear();
      this.mouse.left = false;
      if (this.state === 'playing') this.pause();
    });

    document.addEventListener('mousemove', (event) => {
      if (this.state !== 'playing') return;
      if (document.pointerLockElement !== this.canvas) return;
      this.player.look(event.movementX, event.movementY);
    });

    this.canvas.addEventListener('mousedown', (event) => {
      if (this.state !== 'playing') return;
      this.audio.unlock();
      if (document.pointerLockElement !== this.canvas) this.lock();
      if (event.button === 0) this.mouse.left = true;
      if (event.button === 2) this.mouse.right = true;
    });
    window.addEventListener('mouseup', (event) => {
      if (event.button === 0) this.mouse.left = false;
      if (event.button === 2) this.mouse.right = false;
    });
    this.canvas.addEventListener('contextmenu', (event) => event.preventDefault());

    this.canvas.addEventListener('wheel', (event) => {
      if (this.state !== 'playing') return;
      event.preventDefault();
      this.active = (this.active + (event.deltaY > 0 ? 1 : HOTBAR.length - 1)) % HOTBAR.length;
    }, { passive: false });

    document.addEventListener('pointerlockchange', () => {
      const locked = document.pointerLockElement === this.canvas;
      if (locked) {
        this.lockHeld = true;
        return;
      }
      const had = this.lockHeld;
      this.lockHeld = false;
      if (had && this.state === 'playing' && !this.ignoreUnlock) this.pause();
      this.ignoreUnlock = false;
    });
  }

  lock() {
    // Browsers require a live user gesture. A debug start has none, so skip rather than
    // leave an unhandled rejection in the console; the game is still fully playable.
    if (!navigator.userActivation || !navigator.userActivation.isActive) return;
    try {
      const request = this.canvas.requestPointerLock({ unadjustedMovement: true });
      if (request && typeof request.catch === 'function') {
        request.catch(() => {
          try {
            const retry = this.canvas.requestPointerLock();
            if (retry && typeof retry.catch === 'function') retry.catch(() => {});
          } catch { /* mouse look is optional; the keyboard never needs it */ }
        });
      }
    } catch {
      /* The game still runs without mouse capture. */
    }
  }

  updateSeedLabel() {
    const label = document.getElementById('seed-label');
    if (label) label.textContent = String(this.seed);
  }

  // ---------------------------------------------------------------- run states
  start() {
    this.audio.unlock();
    this.resetRun();
    this.state = 'playing';
    this.elapsed = 0;
    this.lastFrame = performance.now();
    document.getElementById('title').hidden = true;
    document.getElementById('end').hidden = true;
    document.getElementById('pause').hidden = true;
    this.hud.setVisible(true);
    this.hud.reset();
    document.body.classList.add('playing');
    this.lock();
    this.hud.toast('The wick is lit. Five embers wait in the dark.', 'good');
    setTimeout(() => this.hud.toast('Mine Ashvein for Lampstones. Place them — light is a wall.'), 2600);
  }

  resetRun() {
    this.world = new World(this.seed);
    this.renderer.setWorld(this.world);
    this.player.world = this.world;
    this.player.reset(this.world.spawn);
    this.inventory = { lamp: CONFIG.goal.startLamps, brick: 24, sand: 16 };
    this.wick = CONFIG.wick.max;
    this.carried = 0;
    this.banked = 0;
    this.particles = [];
    this.target = null;
    this.targetName = '';
    this.mining = { progress: 0, key: '' };
    this.mouse.left = false;
    this.mouse.right = false;
    this.stats = { mined: 0, placed: 0, deepest: 0, embers: 0 };
    this.pressure = 0;
    this.lightClock = 0;
    this.pressureClock = 0;
    this.active = 0;
    this.rotToastAt = -10;
  }

  pause() {
    if (this.state !== 'playing') return;
    this.state = 'paused';
    this.mouse.left = false;
    this.mouse.right = false;
    this.keys.clear();
    document.getElementById('pause').hidden = false;
    document.body.classList.remove('playing');
    if (document.pointerLockElement === this.canvas) {
      this.ignoreUnlock = true;
      document.exitPointerLock();
    }
  }

  resume() {
    if (this.state !== 'paused') return;
    this.state = 'playing';
    this.lastFrame = performance.now();
    document.getElementById('pause').hidden = true;
    document.body.classList.add('playing');
    this.lock();
  }

  finish(kind) {
    if (this.state === 'won' || this.state === 'dead') return;
    this.state = kind;
    this.mouse.left = false;
    this.mouse.right = false;
    this.keys.clear();
    this.hud.setVisible(false);
    document.body.classList.remove('playing');
    if (document.pointerLockElement === this.canvas) {
      this.ignoreUnlock = true;
      document.exitPointerLock();
    }
    const panel = document.querySelector('.end-panel');
    panel.classList.toggle('dead', kind === 'dead');
    document.getElementById('end-kicker').textContent = kind === 'won' ? 'the gate remembers' : 'the seam keeps its embers';
    document.getElementById('end-title').textContent = kind === 'won' ? 'The gate opens' : 'The wick goes out';
    document.getElementById('end-copy').textContent = kind === 'won'
      ? 'Five embers burn in the gate’s throat. The seam is yours for as long as the light holds — and your lamp-line will keep burning after you leave.'
      : this.pressure > 0.35
        ? 'The Gloam drank the last of your lantern. Another wick, another seam, the same patient dark.'
        : 'Your wick is spent. The dark closes over the lantern, and the embers go back to waiting.';
    document.getElementById('end-stats').innerHTML = `
      <div><dt>embers banked</dt><dd>${this.banked} / ${CONFIG.goal.embers}</dd></div>
      <div><dt>time in the seam</dt><dd>${timeText(this.elapsed)}</dd></div>
      <div><dt>deepest point</dt><dd>${this.stats.deepest}m</dd></div>`;
    document.getElementById('end').hidden = false;
    if (kind === 'won') {
      this.audio.win();
      this.spawnBurst(this.world.gate.x + 0.5, this.world.gate.y + 4, this.world.gate.z + 0.5, [0.48, 0.92, 0.78], 70, 5.2);
    } else {
      this.audio.snuff();
    }
  }

  // ------------------------------------------------------------------- frame
  frame(now) {
    const dt = Math.min(0.05, Math.max(0.0001, (now - this.lastFrame) / 1000));
    this.lastFrame = now;
    this.time += dt;
    if (this.state === 'playing') this.update(dt);
    else this.updateIdle(dt);
    this.render();
    requestAnimationFrame((next) => this.frame(next));
  }

  updateIdle(dt) {
    this.updateParticles(dt);
    if (this.state === 'title' || this.state === 'won') {
      this.moteClock += dt;
      if (this.moteClock > 0.09) {
        this.moteClock = 0;
        const gate = this.world.gate;
        const z = gate.z - 4 + (Math.random() - 0.5) * 8;
        this.particles.push({
          x: gate.x + (Math.random() - 0.5) * 10,
          y: gate.y + Math.random() * 6,
          z,
          vx: (Math.random() - 0.5) * 0.2,
          vy: 0.18 + Math.random() * 0.35,
          vz: (Math.random() - 0.5) * 0.2,
          gravity: 0,
          color: this.state === 'won' ? [0.55, 0.95, 0.8] : [0.95, 0.68, 0.34],
          size: 1.2 + Math.random() * 1.8,
          life: 3 + Math.random() * 3,
          max: 6,
        });
      }
    }
  }

  update(dt) {
    this.elapsed += dt;
    const player = this.player;
    const world = this.world;
    const keys = this.keys;

    player.update(dt, {
      forward: keys.has('KeyW') || keys.has('ArrowUp'),
      back: keys.has('KeyS') || keys.has('ArrowDown'),
      left: keys.has('KeyA') || keys.has('ArrowLeft'),
      right: keys.has('KeyD') || keys.has('ArrowRight'),
      jump: keys.has('Space'),
      sprint: keys.has('ShiftLeft') || keys.has('ShiftRight'),
    });

    // Pressure is the world's answer to "how much Gloam is in this room?". Sampled,
    // because it is a sphere query and the wick does not need it every frame.
    this.pressureClock += dt;
    if (this.pressureClock > 0.14) {
      this.pressureClock = 0;
      this.pressure = world.gloamPressure(player.pos.x, player.pos.y + 0.9, player.pos.z);
      this.soundClock += 0.14;
      if (this.soundClock > 0.5) {
        this.soundClock = 0;
        this.audio.setThreat(this.pressure);
      }
    }

    this.updateWick(dt);
    this.updateTarget(dt);

    // The rot grows faster with time and depth, and never stops while you stand still.
    const depth = Math.max(0, CONFIG.world.surface - player.pos.y);
    const intensity = 1 + Math.min(1.6, this.elapsed / 170) + Math.min(0.9, depth / 55);
    const touched = world.tickGloam(dt, intensity);
    if (touched) {
      const d = Math.hypot(touched.x - player.pos.x, touched.z - player.pos.z);
      if (d < 18 && this.time - this.rotToastAt > 9) {
        this.rotToastAt = this.time;
        this.audio.rot();
        this.hud.toast('Gloam has taken another block. Light stops it — nothing else does.', 'warn');
      }
      this.spawnBurst(touched.x + 0.5, touched.y + 0.5, touched.z + 0.5, [0.42, 0.16, 0.6], 5, 1.1);
    }
    world.tickSand(dt);

    this.lightClock += dt;
    if (world.lightDirty && this.lightClock > 0.09) {
      this.lightClock = 0;
      world.recomputeLight();
    }

    this.moteClock += dt;
    if (this.moteClock > 0.22) {
      this.moteClock = 0;
      const lit = world.lightAt(Math.floor(player.pos.x), Math.floor(player.pos.y + 1), Math.floor(player.pos.z));
      this.particles.push({
        x: player.pos.x + (Math.random() - 0.5) * 7,
        y: player.pos.y + Math.random() * 2.6,
        z: player.pos.z + (Math.random() - 0.5) * 7,
        vx: (Math.random() - 0.5) * 0.18,
        vy: 0.08 + Math.random() * 0.16,
        vz: (Math.random() - 0.5) * 0.18,
        gravity: 0,
        color: lit > 6 ? [0.95, 0.68, 0.32] : [0.4, 0.24, 0.55],
        size: 0.9 + Math.random() * 1.1,
        life: 2.2 + Math.random() * 2,
        max: 4.2,
      });
    }
    this.updateParticles(dt);

    this.stats.deepest = Math.max(this.stats.deepest, Math.round(depth));

    if (this.wick <= 0) this.finish('dead');
    if (this.carried > 0 && this.nearGate() && this.time - this.toastClock > 12) {
      this.toastClock = this.time;
      this.hud.toast('Press E to bank the ember at the gate.', 'good');
    }
    this.updateHud(depth);
  }

  nearGate() {
    const g = this.world.gate;
    const dx = this.player.pos.x - (g.x + 0.5);
    const dz = this.player.pos.z - (g.z + 0.5);
    const dy = this.player.pos.y - (g.y + 1);
    return hypot(dx, dz) < 5.4 && Math.abs(dy) < 4.2;
  }

  updateWick(dt) {
    const p = this.player.pos;
    const light = this.world.lightAt(Math.floor(p.x), Math.floor(p.y + 1.2), Math.floor(p.z));
    let regen = 0;
    if (light >= 12) regen = CONFIG.wick.regen;
    else if (light >= 7) regen = CONFIG.wick.regenLight;
    if (this.nearGate()) regen = Math.max(regen, CONFIG.wick.regen);
    const drain = CONFIG.wick.drain + this.pressure * CONFIG.wick.pressureDrain;
    this.wick = clamp(this.wick + (regen - drain) * dt, 0, CONFIG.wick.max);
  }

  updateTarget(dt) {
    const target = this.player.raycast();
    this.target = target;
    const key = target ? `${target.x},${target.y},${target.z}` : '';
    if (key !== this.mining.key) {
      this.mining.key = key;
      this.mining.progress = 0;
    }
    this.targetName = target
      ? `${blockOf(target.id).name}${blockOf(target.id).unbreakable ? ' — sealed' : ''}`
      : '';

    if (!target) {
      this.mining.progress = 0;
      return;
    }
    const def = blockOf(target.id);
    if (this.mouse.left && !def.unbreakable) {
      this.mining.progress += dt / def.hardness;
      this.audio.mineTick(this.mining.progress);
      if (this.mining.progress >= 1) this.breakBlock(target);
    } else {
      this.mining.progress = Math.max(0, this.mining.progress - dt * 2.2);
      if (this.mouse.left && def.unbreakable && this.time - this.toastClock > 6) {
        this.toastClock = this.time;
        this.hud.toast('The gate was cut before your lantern was lit. It will not yield.', 'warn');
      }
    }

    if (this.mouse.right) {
      this.mouse.right = false;
      this.placeBlock(target);
    }
  }

  breakBlock(target) {
    const world = this.world;
    const { x, y, z, id } = target;
    const def = blockOf(id);
    if (def.unbreakable) return;
    world.set(x, y, z, B.AIR);
    world.wakeSandAround(x, y, z);
    this.mining.progress = 0;
    this.mining.key = '';
    this.stats.mined++;
    this.audio.breakBlock(id);
    this.spawnBurst(x + 0.5, y + 0.5, z + 0.5, def.color, 14, 2.6);

    if (id === B.EMBER) {
      this.carried++;
      this.stats.embers++;
      this.wick = clamp(this.wick + 24, 0, CONFIG.wick.max);
      this.audio.ember();
      this.hud.toast(`Ember taken. ${this.carried} carried — bring it back to the gate.`, 'good');
      this.spawnBurst(x + 0.5, y + 0.8, z + 0.5, [1, 0.62, 0.24], 34, 3.4);
      return;
    }
    if (id === B.GLOAM) {
      this.hud.toast('You broke the rot back. It has ten thousand more blocks.', 'warn');
      return;
    }
    const drop = def.drop;
    if (drop === 'lamp') {
      this.inventory.lamp++;
      this.hud.toast('Ashvein splits open: a Lampstone falls free.', 'good');
    } else if (drop === 'brick') this.inventory.brick++;
    else if (drop === 'sand') this.inventory.sand++;
  }

  placeBlock(target) {
    const item = HOTBAR[this.active];
    const count = this.inventory[item.key] ?? 0;
    if (count <= 0) {
      this.hud.toast(`No ${item.label} left. Mine more, or build with something else.`, 'warn');
      return;
    }
    const x = target.x + target.nx;
    const y = target.y + target.ny;
    const z = target.z + target.nz;
    if (!this.world.inBounds(x, y, z) || this.world.get(x, y, z) !== B.AIR) return;
    if (this.player.intersectsBlock(x, y, z)) {
      this.hud.toast('Not into your own ribs. Step back and place it.', 'warn');
      return;
    }
    this.world.set(x, y, z, item.block);
    this.inventory[item.key]--;
    this.stats.placed++;
    this.spawnBurst(x + 0.5, y + 0.6, z + 0.5, blockOf(item.block).color, 8, 1.4);
    if (item.block === B.LAMP) {
      this.audio.lamp();
      this.hud.toast('Lampstone set. Its light is a wall the Gloam cannot cross.', 'good');
    } else {
      this.audio.place();
    }
  }

  bankEmbers() {
    if (this.carried === 0) {
      this.hud.toast(this.nearGate() ? 'The gate is hungry. Bring it embers.' : 'Nothing to bank yet. The embers are under the stone.', 'warn');
      return;
    }
    if (!this.nearGate()) {
      this.hud.toast('Carry them to the gate in the yard. E only works at the threshold.', 'warn');
      return;
    }
    this.banked += this.carried;
    this.carried = 0;
    this.wick = clamp(this.wick + 30, 0, CONFIG.wick.max);
    this.audio.bank();
    this.spawnBurst(this.world.gate.x + 0.5, this.world.gate.y + 3.5, this.world.gate.z + 0.5, [0.55, 0.95, 0.82], 40, 3.6);
    if (this.banked >= CONFIG.goal.embers) {
      this.hud.toast('Five embers. The gate wakes.', 'good');
      this.finish('won');
      return;
    }
    this.hud.toast(`Banked. ${this.banked} of ${CONFIG.goal.embers} embers burn in the gate.`, 'good');
  }

  updateHud(depth) {
    const g = this.world.gate;
    const dx = g.x + 0.5 - this.player.pos.x;
    const dz = g.z + 0.5 - this.player.pos.z;
    this.gateDistance = hypot(dx, dz);
    this.compass = (Math.atan2(dx, dz) - this.player.yaw) * (180 / Math.PI);
    this.hud.update({
      wick: this.wick,
      banked: this.banked,
      carried: this.carried,
      goal: CONFIG.goal.embers,
      depth: Math.round(depth),
      threat: this.pressure,
      targetName: this.targetName,
      mine: clamp(this.mining.progress, 0, 1),
      compass: this.compass,
      gateDistance: this.gateDistance,
      counts: this.inventory,
      active: this.active,
    });
  }

  // ---------------------------------------------------------------- particles
  spawnBurst(x, y, z, color, count, power) {
    const max = CONFIG.sand.maxActive;
    for (let i = 0; i < count; i++) {
      if (this.particles.length >= max) break;
      const scale = 0.6 + Math.random() * 0.8;
      this.particles.push({
        x, y, z,
        vx: (Math.random() - 0.5) * power,
        vy: Math.random() * power * 0.9 + 0.4,
        vz: (Math.random() - 0.5) * power,
        gravity: -7.5,
        color: [color[0] * scale, color[1] * scale, color[2] * scale],
        size: 1.6 + Math.random() * 2.6,
        life: 0.45 + Math.random() * 0.7,
        max: 1.15,
      });
    }
  }

  updateParticles(dt) {
    const alive = [];
    for (const p of this.particles) {
      p.life -= dt;
      if (p.life <= 0) continue;
      p.vy += (p.gravity ?? 0) * dt;
      p.x += p.vx * dt;
      p.y += p.vy * dt;
      p.z += p.vz * dt;
      if (this.world.isSolid(Math.floor(p.x), Math.floor(p.y), Math.floor(p.z))) continue;
      alive.push(p);
    }
    this.particles = alive;
  }

  // ------------------------------------------------------------------ render
  camera() {
    if (this.state === 'title') {
      const g = this.world.gate;
      const angle = this.time * 0.055 + 1.2;
      return {
        position: [
          g.x + Math.sin(angle) * 9.5,
          g.y + 5.4 + Math.sin(this.time * 0.11) * 1.1,
          g.z - 11 + Math.cos(angle) * 3.2,
        ],
        target: [g.x - 3.4, g.y + 2.5, g.z - 2],
        fov: CONFIG.camera.fov - 6,
      };
    }
    const eye = this.player.eye();
    const dir = this.player.forward();
    return {
      position: [eye.x, eye.y, eye.z],
      target: [eye.x + dir.x, eye.y + dir.y, eye.z + dir.z],
      fov: CONFIG.camera.fov,
    };
  }

  render() {
    const wickRatio = this.wick / CONFIG.wick.max;
    const lantern = this.state === 'title' ? 0.92 : 0.48 + wickRatio * 0.72;
    this.renderer.render({
      camera: this.camera(),
      selection: this.state === 'playing' ? this.target : null,
      time: this.time,
      lanternPower: lantern,
      particles: this.particles,
    });
  }
}
