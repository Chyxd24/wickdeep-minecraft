// The body in the dark: an AABB that collides with blocks, a mouse-look head, a walk
// cycle for the camera, and the voxel ray the crosshair casts. Nothing here knows about
// goals, lamps or the Gloam; it only moves and looks.

import { CONFIG } from './config.js';
import { W, D } from './world.js';

const approach = (value, target, delta) => {
  if (value < target) return Math.min(value + delta, target);
  return Math.max(value - delta, target);
};

export class Player {
  constructor(world) {
    this.world = world;
    this.pos = { x: 0, y: 0, z: 0 };
    this.vel = { x: 0, y: 0, z: 0 };
    this.yaw = 0;
    this.pitch = -0.04;
    this.onGround = false;
    this.bob = 0;
    this.bobPhase = 0;
    this.radius = CONFIG.player.radius;
    this.height = CONFIG.player.height;
    this.eyeHeight = CONFIG.player.eye;
    this.reset(world.spawn);
  }

  reset(spawn) {
    this.pos.x = spawn.x;
    this.pos.y = spawn.y;
    this.pos.z = spawn.z;
    this.vel.x = 0;
    this.vel.y = 0;
    this.vel.z = 0;
    this.yaw = 0;
    this.pitch = -0.04;
    this.onGround = false;
    this.bob = 0;
    this.bobPhase = 0;
  }

  eye() {
    return { x: this.pos.x, y: this.pos.y + this.eyeHeight + this.bob, z: this.pos.z };
  }

  forward() {
    const cp = Math.cos(this.pitch);
    return {
      x: -Math.sin(this.yaw) * cp,
      y: Math.sin(this.pitch),
      z: Math.cos(this.yaw) * cp,
    };
  }

  look(dx, dy) {
    const sens = CONFIG.player.mouseSensitivity;
    this.yaw -= dx * sens;
    this.pitch -= dy * sens;
    const limit = Math.PI / 2 - 0.015;
    this.pitch = Math.max(-limit, Math.min(limit, this.pitch));
  }

  setLook(yaw, pitch) {
    this.yaw = yaw;
    this.pitch = Math.max(-1.55, Math.min(1.55, pitch));
  }

  collidesAt(x, y, z) {
    const r = this.radius;
    const x0 = Math.floor(x - r + 0.001);
    const x1 = Math.floor(x + r - 0.001);
    const y0 = Math.floor(y + 0.001);
    const y1 = Math.floor(y + this.height - 0.001);
    const z0 = Math.floor(z - r + 0.001);
    const z1 = Math.floor(z + r - 0.001);
    for (let by = y0; by <= y1; by++) {
      for (let bz = z0; bz <= z1; bz++) {
        for (let bx = x0; bx <= x1; bx++) {
          if (this.world.isSolid(bx, by, bz)) return true;
        }
      }
    }
    return false;
  }

  intersectsBlock(x, y, z) {
    const r = this.radius;
    return (
      this.pos.x + r > x && this.pos.x - r < x + 1 &&
      this.pos.y + this.height > y && this.pos.y < y + 1 &&
      this.pos.z + r > z && this.pos.z - r < z + 1
    );
  }

  update(dt, input) {
    const world = this.world;
    const wishX = (input.right ? 1 : 0) - (input.left ? 1 : 0);
    const wishZ = (input.forward ? 1 : 0) - (input.back ? 1 : 0);
    let mx = 0;
    let mz = 0;
    if (wishX !== 0 || wishZ !== 0) {
      const len = Math.hypot(wishX, wishZ) || 1;
      const nx = wishX / len;
      const nz = wishZ / len;
      // forward is +z at yaw 0; right is +x at yaw 0.
      const fx = -Math.sin(this.yaw);
      const fz = Math.cos(this.yaw);
      const rx = Math.cos(this.yaw);
      const rz = Math.sin(this.yaw);
      mx = fx * nz + rx * nx;
      mz = fz * nz + rz * nx;
    }

    const speed = input.sprint ? CONFIG.player.sprint : CONFIG.player.walk;
    const accel = this.onGround ? 46 : 10;
    if (mx !== 0 || mz !== 0) {
      this.vel.x = approach(this.vel.x, mx * speed, accel * dt);
      this.vel.z = approach(this.vel.z, mz * speed, accel * dt);
    } else {
      const drag = (this.onGround ? 34 : 3) * dt;
      this.vel.x = approach(this.vel.x, 0, drag);
      this.vel.z = approach(this.vel.z, 0, drag);
    }

    if (input.jump && this.onGround) {
      this.vel.y = CONFIG.player.jump;
      this.onGround = false;
    }
    this.vel.y -= CONFIG.player.gravity * dt;
    if (this.vel.y < -42) this.vel.y = -42;

    // Move one axis at a time, so sliding along a wall works.
    const nextX = this.pos.x + this.vel.x * dt;
    if (!this.collidesAt(nextX, this.pos.y, this.pos.z)) this.pos.x = nextX;
    else this.vel.x = 0;

    const nextZ = this.pos.z + this.vel.z * dt;
    if (!this.collidesAt(this.pos.x, this.pos.y, nextZ)) this.pos.z = nextZ;
    else this.vel.z = 0;

    const nextY = this.pos.y + this.vel.y * dt;
    if (!this.collidesAt(this.pos.x, nextY, this.pos.z)) {
      this.pos.y = nextY;
      if (this.vel.y <= 0) this.onGround = false;
    } else {
      if (this.vel.y < 0) {
        this.onGround = true;
        this.pos.y = Math.max(1, Math.floor(nextY) + 1);
      }
      this.vel.y = 0;
    }

    // A little head-bob, scaled down when standing still.
    const hspeed = Math.hypot(this.vel.x, this.vel.z);
    if (this.onGround && hspeed > 0.4) {
      this.bobPhase += dt * (6.2 + hspeed * 0.9);
      this.bob = Math.sin(this.bobPhase) * CONFIG.camera.bob * Math.min(1, hspeed / CONFIG.player.walk);
    } else {
      this.bob += (0 - this.bob) * Math.min(1, dt * 8);
      this.bobPhase += dt * 1.4;
    }

    // Keep the body inside the seam even if a wall is removed from under it.
    this.pos.x = Math.max(this.radius, Math.min(W - this.radius, this.pos.x));
    this.pos.z = Math.max(this.radius, Math.min(D - this.radius, this.pos.z));
    if (this.pos.y < 0) this.pos.y = 0;
  }

  // Amanatides & Woo: walk the voxel grid until the ray hits a solid block.
  raycast(maxDistance = CONFIG.player.reach) {
    const origin = this.eye();
    const dir = this.forward();
    let x = Math.floor(origin.x);
    let y = Math.floor(origin.y);
    let z = Math.floor(origin.z);
    const stepX = dir.x > 0 ? 1 : -1;
    const stepY = dir.y > 0 ? 1 : -1;
    const stepZ = dir.z > 0 ? 1 : -1;
    const tDeltaX = Math.abs(1 / (dir.x || 1e-9));
    const tDeltaY = Math.abs(1 / (dir.y || 1e-9));
    const tDeltaZ = Math.abs(1 / (dir.z || 1e-9));

    const boundary = (cell, d, step) => (step > 0 ? cell + 1 - origin[d] : origin[d] - cell);
    let tMaxX = boundary(x, 'x', stepX) * tDeltaX;
    let tMaxY = boundary(y, 'y', stepY) * tDeltaY;
    let tMaxZ = boundary(z, 'z', stepZ) * tDeltaZ;

    let normal = { x: 0, y: 0, z: 0 };
    let travelled = 0;
    for (let i = 0; i < 160; i++) {
      const id = this.world.get(x, y, z);
      if (id !== 0) {
        return {
          x, y, z,
          id,
          nx: normal.x, ny: normal.y, nz: normal.z,
          distance: travelled,
        };
      }
      if (tMaxX < tMaxY && tMaxX < tMaxZ) {
        x += stepX;
        travelled = tMaxX;
        tMaxX += tDeltaX;
        normal = { x: -stepX, y: 0, z: 0 };
      } else if (tMaxY < tMaxZ) {
        y += stepY;
        travelled = tMaxY;
        tMaxY += tDeltaY;
        normal = { x: 0, y: -stepY, z: 0 };
      } else {
        z += stepZ;
        travelled = tMaxZ;
        tMaxZ += tDeltaZ;
        normal = { x: 0, y: 0, z: -stepZ };
      }
      if (travelled > maxDistance) break;
    }
    return null;
  }

  get speed() {
    return Math.hypot(this.vel.x, this.vel.z);
  }
}
