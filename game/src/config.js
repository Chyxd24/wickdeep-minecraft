// Every number that decides how Wickdeep feels lives here: world size, how fast the
// player moves, how far a lantern reaches, how hard the Gloam bites and how many
// embers the gate wants. Tuning the game should never mean editing the engine.

export const CONFIG = {
  seed: 20261128,
  world: {
    width: 64,
    height: 48,
    depth: 64,
    chunk: 16,
    surface: 32,
  },
  player: {
    eye: 1.62,
    radius: 0.3,
    height: 1.78,
    walk: 4.4,
    sprint: 6.8,
    gravity: 30,
    jump: 9.2,
    reach: 5.4,
    mouseSensitivity: 0.0022,
  },
  camera: {
    fov: 72,
    near: 0.08,
    far: 96,
    bob: 0.045,
  },
  lantern: {
    range: 12.5,
    power: 1.15,
    wickRange: 15,
  },
  fog: {
    start: 15,
    end: 42,
  },
  wick: {
    max: 100,
    drain: 3.4,
    pressureDrain: 10.5,
    regen: 18,
    regenLight: 9,
    creepRadius: 5,
  },
  gloam: {
    period: 1.15,
    conversions: 2,
    maxLight: 5,
    resonance: 0.55,
  },
  goal: {
    embers: 5,
    startLamps: 8,
  },
  mining: {
    cooldown: 0.12,
    feedback: 0.16,
  },
  sand: {
    step: 0.085,
    maxActive: 420,
  },
  audio: {
    master: 0.55,
  },
};

// Shared palette. Written once, used by blocks, HUD and shader fog so the game has
// one deliberate look: cold indigo dark, warm lantern amber, sickly gloam violet.
export const PALETTE = {
  skyTop: [0.035, 0.043, 0.09],
  skyHorizon: [0.11, 0.1, 0.19],
  fog: [0.045, 0.047, 0.085],
  amber: [1.0, 0.72, 0.32],
  gloam: [0.32, 0.14, 0.46],
  mint: [0.42, 0.92, 0.78],
  ink: [0.02, 0.025, 0.05],
};
