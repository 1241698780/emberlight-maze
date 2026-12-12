// Emberlight — hand-in program.
// Copies the static game and screenshots beside this file into the output
// directory, then writes the canonical dossier.json. Node 22+, stdlib only.

import { cpSync, existsSync, mkdirSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { buildDossier, DossierError } from './vendor/makefun-game.ts';

const here = dirname(fileURLToPath(import.meta.url));
const outputDir = resolve(process.env.MAKEFUN_OUTPUT_DIR ?? '/output');
const gameSource = join(here, 'game');
const shotsSource = join(here, 'screenshots');

const caps = {
  text_max_bytes: 163840,
  screenshots: { max: 4, max_bytes: 262144 },
  game_max_files: 993,
  game_max_bytes: 50331648,
  game_path_max_bytes: 1000,
};

if (!existsSync(gameSource)) {
  console.error(`main.ts: no game/ directory beside main.ts (looked in ${gameSource})`);
  process.exitCode = 1;
} else {
  mkdirSync(outputDir, { recursive: true });

  // Refresh only the two trees this entry owns, inside the output directory.
  const gameDest = join(outputDir, 'game');
  const shotsDest = join(outputDir, 'screenshots');
  rmSync(gameDest, { recursive: true, force: true });
  rmSync(shotsDest, { recursive: true, force: true });
  cpSync(gameSource, gameDest, { recursive: true });
  if (existsSync(shotsSource)) {
    cpSync(shotsSource, shotsDest, { recursive: true });
  } else {
    mkdirSync(shotsDest, { recursive: true });
  }

  try {
    const dossier = buildDossier(outputDir, caps);
    writeFileSync(join(outputDir, 'dossier.json'), dossier);
    console.log(`wrote ${join(outputDir, 'dossier.json')} (${statSync(join(outputDir, 'dossier.json')).size} bytes)`);
  } catch (error) {
    if (error instanceof DossierError) {
      console.error(error.message);
      process.exitCode = 1;
    } else {
      throw error;
    }
  }
}
