// Boot: make the game, take the loading veil away once the first frame is real, and
// expose a small debug handle for the maker's screenshot pass and for poking at state
// while testing. The handle changes nothing the player sees.

import { Game } from './game.js';

const canvas = document.getElementById('view');
const loading = document.getElementById('loading');

function fail(message) {
  loading.classList.remove('gone');
  loading.innerHTML = `<p style="max-width:60ch;text-align:center;line-height:1.8">${message}</p>`;
}

try {
  const game = new Game(canvas);
  window.__wickdeep = {
    game,
    start: () => game.start(),
    pause: () => game.pause(),
    resume: () => game.resume(),
    teleport: (x, y, z) => {
      game.player.pos.x = x;
      game.player.pos.y = y;
      game.player.pos.z = z;
      game.player.vel.x = 0;
      game.player.vel.y = 0;
      game.player.vel.z = 0;
    },
    look: (yaw, pitch) => game.player.setLook(yaw, pitch),
    stand: (x, y, z) => {
      game.player.pos.x = x;
      game.player.pos.y = y;
      game.player.pos.z = z;
      game.player.vel.y = 0;
    },
    wick: (value) => { game.wick = value; },
    embers: (n) => { game.carried = n; },
    banked: (n) => { game.banked = n; },
    inventory: (next) => Object.assign(game.inventory, next),
    state: () => ({
      state: game.state,
      x: game.player.pos.x,
      y: game.player.pos.y,
      z: game.player.pos.z,
      yaw: game.player.yaw,
      wick: game.wick,
      banked: game.banked,
      carried: game.carried,
      target: game.target,
      gate: game.world.gate,
      emberSpots: game.world.emberSpots,
      waylamps: game.world.waylamps,
      particles: game.particles.length,
    }),
  };
  requestAnimationFrame(() => {
    requestAnimationFrame(() => loading.classList.add('gone'));
  });
} catch (error) {
  console.error(error);
  fail(`Wickdeep could not open the seam: ${error.message}. WebGL is required.`);
}
