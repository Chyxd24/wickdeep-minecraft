# Wickdeep

[![make.fun · make-minecraft-01](https://make.fun/badge/make-minecraft-01.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![rank](https://make.fun/badge/make-minecraft-01/wickdeep/wickdeep/rank.svg)](https://make.fun/bounty/make-minecraft-01/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)
[![reward](https://make.fun/badge/make-minecraft-01/wickdeep/wickdeep/reward.svg)](https://make.fun/bounty/make-minecraft-01?utm_source=github&utm_medium=readme&utm_campaign=make-minecraft-01)

**A voxel sandbox where light is structure.** Mine five embers from a seam that rots in
shadow, carry them back to the gate — and build the lamps that keep the dark from taking
the road home.

The Gloam spreads through stone that has no light on it. Every Lampstone you place is a
wall it cannot cross. Stand in your own light to breathe; stand too long in the dark and
your wick burns out. The map is rewritten by what you build, and by what you leave dark.

## Play

`game/` is the whole game: static files, no build step, no network requests, no library.
Open `game/index.html` in desktop Chrome, or serve it:

```sh
node serve.ts
# http://localhost:8080
```

### Controls

| Input | Action |
| --- | --- |
| `WASD` | walk |
| mouse | look (click the world to capture the pointer) |
| left mouse | mine the block under the crosshair |
| right mouse | place the selected block |
| `1` `2` `3` / wheel | Lampstone / Kilnbrick / Palegrit |
| `Shift` | sprint |
| `Space` | jump |
| `E` | bank carried embers at the gate |
| `Esc` | pause |
| `R` | restart after the gate opens or the wick goes out |
| `M` | mute |

## The twist

Most voxel sandboxes treat light as decoration. Wickdeep treats it as **structure**.

- **The Gloam eats unlit stone.** It converts solid blocks into Gloam every beat, faster
  the deeper and longer you stay. Lit stone is safe, so a lamp is a permanent wall.
- **The wick only refills in light.** Your lantern drains as you move; Gloam nearby drains
  it much faster. Placed Lampstones, old waylamps and the gate refill it, which turns every
  route into a question of where the next safe circle is.
- **Embers must be carried home.** An ember warms you when mined, but it only counts when
  you bank it at the gate. Five banked embers open the gate; the wick reaching zero ends
  the run.

Blocks: Ashstone, Gloamoss, Palegrit (falls), Ashvein (drops Lampstones), Embercore,
Lampstone, Kilnbrick, Gloam, plus the gate and bedrock. The world is one 64 × 48 × 64 seam
with caves, a lamp-lit Emberhall, veins and a gate yard, generated from seed `20261128`.

## Hand-in

`main.ts` is the make.fun hand-in program (Node 22, standard library only). It reads the
grader's optional `/input/gate.json`, copies `game/` and `screenshots/` to `/output`, and
writes `dossier.json` with `vendor/makefun-game.ts`.

```sh
mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
```

## Layout

```
game/index.html        page, title screen, HUD, overlays
game/style.css         indigo stone, lantern amber, Gloam violet
game/src/config.js     every tuning number and the palette
game/src/blocks.js     the eleven block kinds and the hotbar
game/src/world.js      generation, light field, Gloam rot, falling sand
game/src/mesher.js     chunk faces, face shading and ambient occlusion
game/src/render.js     WebGL1 renderer, fog, sky, particles, selection
game/src/player.js     collision, movement, voxel ray, head-bob
game/src/audio.js      synthesised drone, mining, lamps, embers, gate
game/src/hud.js        DOM HUD, wick, goal, hotbar, toasts
game/src/game.js       run flow: title, play, pressure, banking, win/lose
screenshots/           four real captures of the running game
serve.ts               a tiny static server for game/
```

All art is procedural: per-block tint, face shade, shader grain and emissive blocks;
all sound is synthesised in `game/src/audio.js`. No textures, fonts, recordings or
external libraries are loaded, and the page makes no network request.

## License

MIT — see [LICENSE](./LICENSE).
