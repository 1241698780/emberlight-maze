[![make.fun · best-maze-game-20261212-1200](https://make.fun/badge/best-maze-game-20261212-1200.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![rank](https://make.fun/badge/best-maze-game-20261212-1200/1241698780/emberlight-maze/rank.svg)](https://make.fun/bounty/best-maze-game-20261212-1200/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
[![reward](https://make.fun/badge/best-maze-game-20261212-1200/1241698780/emberlight-maze/reward.svg)](https://make.fun/bounty/best-maze-game-20261212-1200?utm_source=github&utm_medium=readme&utm_campaign=best-maze-game-20261212-1200)
# Emberlight — The Lantern Keeper's Maze

A hand-drawn-feeling canvas maze game about carrying the last warm light through a
cold stone garden. Every maze is generated fresh, every exit is sealed behind three
ember shards, and every step is timed.

![Emberlight mid-game](screenshots/1-play.jpg)

## The game

**Emberlight** is a complete, single-page maze game rendered with the Canvas 2D API.
You are a small hooded lantern keeper. The old exit gate is chained and grey until you
find all three ember crystals hidden in the maze. The map fills in around your lantern
as you explore; walls are faintly visible everywhere so the maze reads like a blueprint
in the dark.

- **Procedural mazes** — recursive backtracker with braiding for loops, seeded so a
  given `?seed=N` is always the same maze.
- **A real objective** — three glowing shards, a sealed portal, and an exit placed at
  the farthest reachable cell from the start.
- **Three difficulties and levels** — Sprout (15×11), Wanderer (21×15), Labyrinth
  (31×21). Completing a maze opens the next, slightly larger level.
- **An explored map** — warm crumbs mark where you have actually walked, and the
  minimap in the HUD fills in as you go.
- **Juice** — lantern glow, drifting embers, footstep dust, crystal sparkles, a portal
  that bursts into colour, and a confetti of embers on victory.
- **Synthesised audio** — soft steps, chimes, an unlock arpeggio and a win jingle, made
  with the Web Audio API. No files, no network. Sound starts after your first gesture.

## How to play

1. Choose a difficulty on the title screen.
2. Walk the maze with **WASD** or the **arrow keys**. Your lantern reveals nearby cells.
3. Find the **three ember shards** — they sit at dead ends and distant corners.
4. The gate turns from **SEALED** grey to a bright **EXIT** once all shards are found.
5. Reach the portal. Your time and step count are recorded; your best time per
   difficulty is kept in `localStorage`.

You can also **click (or tap) any floor cell** and the keeper will pathfind there with
BFS. On touch screens, use the on-screen direction pad or swipe.

## Controls

| Action | Input |
| --- | --- |
| Move | `WASD` / arrow keys |
| Walk to a cell | Click or tap the floor |
| Touch movement | On-screen d-pad or swipe |
| Pause / resume | `P` or `Esc` |
| Restart the maze | `R` |
| Mute / unmute | `M` |
| Start / next level | `Enter` |

The HUD shows the timer (`mm:ss.t`), steps, collected shards, difficulty, level, the
minimap, and the objective. The pause menu and win screen expose the same controls as
real buttons and are fully keyboard-focusable.

## Run the game locally

The game is a static site: ES modules with relative imports, no build step, no external
requests, fonts, images or libraries. Serve `game/` with any static server:

```sh
python3 -m http.server 8000 --directory game
# open http://localhost:8000/
```

or:

```sh
npx serve game
```

## Hand-in

```sh
node main.ts
```

This copies `game/` and `screenshots/` beside `main.ts` into
`process.env.MAKEFUN_OUTPUT_DIR` (default `/output`) and writes `dossier.json` there
using the vendored dossier builder. Node 22+ with type stripping is required; the
program uses only the Node standard library.

## Screenshots

The four deterministic shot modes are rendered synchronously from URL parameters:

- `game/index.html?shot=start&seed=7` — title screen over a dim maze
- `game/index.html?shot=play&seed=7` — mid-game, two shards, sealed exit
- `game/index.html?shot=hard&seed=11` — Labyrinth, all shards, open portal
- `game/index.html?shot=win&seed=7` — win screen over the completed maze

Regenerate the JPEGs at 1280×800 with Playwright:

```sh
python -m pip install playwright
python -m playwright install chromium
python tools/shots.py
```

## Tests

```sh
node tools/test-maze.mjs
node --check game/src/*.js
```

The maze test checks wall symmetry, full connectivity, farthest-cell exits, BFS
solvability, shard reachability and uniqueness, seed determinism, braiding, and
edge cases.

## Layout

```
main.ts                 hand-in: copy + dossier
game/index.html         canvas, HUD and overlay screens
game/style.css          deep-indigo / teal-stone / amber theme
game/src/rng.js         seeded RNG helpers
game/src/maze.js        generation, braiding, BFS, shards (pure, Node-testable)
game/src/render.js      maze, player, portal, particles, minimap
game/src/input.js       keyboard, mouse, touch, d-pad
game/src/audio.js       Web Audio synth
game/src/main.js        state machine, loop, screens, shot modes
tools/test-maze.mjs     Node test for the maze logic
tools/shots.py          Playwright screenshots
vendor/makefun-game.ts  dossier builder (vendored, untouched)
```

MIT licensed. Made for the MakeFun game-design contest.
