// BotArena entry program (Node 22, standard library only).
//
// The app itself is the static site under game/ - plain HTML, CSS and ES
// modules, no build step, no network requests; open game/index.html in a
// desktop browser (or serve game/ with any static server) and it plays.
//
// This program hands the entry in: it copies game/ and screenshots/ from
// beside this file into /output and writes /output/dossier.json with the
// vendored make.fun game library, exactly as the kit requires. Outside
// the grader's container, MAKEFUN_OUTPUT_DIR stands in for /output:
//
//   mkdir -p out && MAKEFUN_OUTPUT_DIR=out node main.ts

import { cpSync, existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError, type DossierCaps } from './vendor/makefun-game.ts';

const here = fileURLToPath(new URL('.', import.meta.url));
const out = process.env.MAKEFUN_OUTPUT_DIR ?? '/output';

// The gate's caps for this competition: dossier text, screenshot count and
// size, and the game/ tree limits. Only text_max_bytes shapes the dossier
// bytes; the rest refuse an entry the gate would refuse anyway.
const caps: DossierCaps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

mkdirSync(out, { recursive: true });
cpSync(join(here, 'game'), join(out, 'game'), { recursive: true });
mkdirSync(join(out, 'screenshots'), { recursive: true });
if (existsSync(join(here, 'screenshots'))) {
  cpSync(join(here, 'screenshots'), join(out, 'screenshots'), { recursive: true });
}

try {
  writeFileSync(join(out, 'dossier.json'), buildDossier(out, caps));
  console.log('BotArena: game/, screenshots/ and dossier.json written to', out);
} catch (err) {
  if (err instanceof DossierError) {
    console.error('BotArena dossier refused:', err.message);
    process.exitCode = 1;
  } else {
    throw err;
  }
}
