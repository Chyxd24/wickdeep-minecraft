// Wickdeep's hand-in program (Node 22, standard library only, erasable TypeScript).
//
// It reads the grader's optional /input/gate.json for the caps, copies this repository's
// game/ and screenshots/ beside it into /output (or MAKEFUN_OUTPUT_DIR outside the
// grader), and writes /output/dossier.json with the vendored make.fun library. The
// dossier is byte-for-byte what the gate rebuilds from the same game/ and screenshots/.
//
//   local hand-in:  mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts
//   play locally:   node serve.ts   ->   http://localhost:8080

import { cpSync, existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, readGameTree, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';
const inputDir = process.env.MAKEFUN_INPUT_DIR ?? '/input';

/** The scorer's defaults for make-minecraft-01 (reference/gate.json). */
const DEFAULT_CAPS: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

/**
 * Read /input/gate.json when the grader supplies it. Only finite positive numbers are
 * taken, so a shape we do not recognise falls back to the scorer's own caps instead of
 * refusing the entry. buildDossier uses text_max_bytes; the remaining caps only refuse
 * input the gate would refuse anyway.
 */
function capsFromInput(): DossierCaps {
  const file = join(inputDir, 'gate.json');
  if (!existsSync(file)) return DEFAULT_CAPS;
  let raw: Record<string, unknown>;
  try {
    raw = JSON.parse(readFileSync(file, 'utf8')) as Record<string, unknown>;
  } catch {
    return DEFAULT_CAPS;
  }
  const whole = (value: unknown, fallback: number): number =>
    typeof value === 'number' && Number.isSafeInteger(value) && value > 0 ? value : fallback;
  const shots = raw.screenshots as Record<string, unknown> | undefined;
  return {
    text_max_bytes: whole(raw.text_max_bytes, DEFAULT_CAPS.text_max_bytes),
    screenshots: {
      max: whole(shots?.max, 4),
      max_bytes: whole(shots?.max_bytes, 262144),
    },
    game_max_files: whole(raw.game_max_files, 993),
    game_max_bytes: whole(raw.game_max_bytes, 50331648),
    game_path_max_bytes: whole(raw.game_path_max_bytes, 1000),
  };
}

mkdirSync(out, { recursive: true });

// A clean copy each run: stale files from an earlier local hand-in would land in the
// dossier and make the two runs differ.
for (const dir of ['game', 'screenshots']) {
  rmSync(join(out, dir), { recursive: true, force: true });
}
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

const caps = capsFromInput();
const dossier = buildDossier(out, caps);
writeFileSync(join(out, 'dossier.json'), dossier);

const tree = readGameTree(join(out, 'game'), caps);
console.log(`Wickdeep handed in to ${out}`);
console.log(`  game/: ${tree.files.length} files, ${tree.count} entries, ${tree.totalBytes} bytes`);
console.log(`  dossier.json: ${dossier.length} bytes`);
