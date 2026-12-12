// Emberlight — The Lantern Keeper's Maze.
// Game state machine, movement, objectives, HUD and deterministic shot modes.

import { generateMaze, farthestCell, solveMaze, placeShards, idx } from './maze.js';
import { createRng, hashSeed } from './rng.js';
import {
  computeView,
  drawScene,
  drawMinimap,
  pxToCell,
  createParticleField,
  spawnBurst,
  spawnDust,
  updateParticles,
  objectiveText,
} from './render.js';
import { createInput } from './input.js';
import { createAudio } from './audio.js';

const DIFFICULTIES = {
  sprout: {
    label: 'Sprout',
    kicker: 'I · GENTLE',
    width: 15,
    height: 11,
    braid: 0.1,
    blurb: 'Wide paths, a short night. Learn the lantern.',
  },
  wanderer: {
    label: 'Wanderer',
    kicker: 'II · STORIED',
    width: 21,
    height: 15,
    braid: 0.16,
    blurb: 'Twisting halls and three hidden embers.',
  },
  labyrinth: {
    label: 'Labyrinth',
    kicker: 'III · FEARSOME',
    width: 31,
    height: 21,
    braid: 0.2,
    blurb: 'The deep garden. Bring a steady flame.',
  },
};

const BEST_KEY = 'emberlight.bests.v1';
const MUTE_KEY = 'emberlight.muted.v1';
const PLAYER_RADIUS = 0.225;
const WALK_SPEED = 3.15;
const AUTO_SPEED = 3.4;
const REVEAL_RADIUS = 2.55;

const $ = (id) => document.getElementById(id);
const params = new URLSearchParams(location.search);
const shot = params.get('shot');
const seedParam = params.get('seed');

const els = {
  canvas: $('maze'),
  minimap: $('minimap'),
  hud: $('hud'),
  screens: { title: $('screen-title'), pause: $('screen-pause'), win: $('screen-win') },
  time: $('stat-time'),
  steps: $('stat-steps'),
  shards: $('stat-shards'),
  shardPips: $('shard-pips'),
  difficulty: $('stat-difficulty'),
  level: $('stat-level'),
  mapPercent: $('map-percent'),
  objectiveTitle: $('objective-title'),
  objectiveBody: $('objective-body'),
  toast: $('toast'),
  toastTitle: $('toast-title'),
  toastBody: $('toast-body'),
  winTime: $('win-time'),
  winSteps: $('win-steps'),
  winShards: $('win-shards'),
  winStars: $('win-stars'),
  winRating: $('win-rating'),
  winNote: $('win-note'),
  winLevel: $('win-level'),
  dpad: $('dpad'),
};

const audio = createAudio();
const state = {
  screen: 'title',
  difficulty: 'wanderer',
  level: 1,
  game: null,
  titleGame: null,
  view: null,
  elapsed: 0,
  frozen: Boolean(shot),
  shot,
  bests: loadBests(),
  lastBump: 0,
  toastTimer: 0,
  dpr: 1,
  cssW: 1280,
  cssH: 800,
};

let input = null;

// ---------------------------------------------------------------- storage

function loadBests() {
  try {
    const raw = localStorage.getItem(BEST_KEY);
    return raw ? JSON.parse(raw) || {} : {};
  } catch {
    return {};
  }
}

function saveBests() {
  try {
    localStorage.setItem(BEST_KEY, JSON.stringify(state.bests));
  } catch {
    // Storage can be unavailable; the game still runs.
  }
}

function recordBest(difficulty, seconds) {
  const previous = state.bests[difficulty];
  if (typeof previous === 'number' && previous <= seconds) return false;
  state.bests[difficulty] = seconds;
  saveBests();
  return true;
}

function loadMuted() {
  try {
    return localStorage.getItem(MUTE_KEY) === '1';
  } catch {
    return false;
  }
}

// ---------------------------------------------------------------- time

export function formatTime(seconds) {
  const safe = Math.max(0, seconds);
  const minutes = Math.floor(safe / 60);
  const whole = Math.floor(safe % 60);
  const tenths = Math.floor((safe * 10) % 10);
  return `${String(minutes).padStart(2, '0')}:${String(whole).padStart(2, '0')}.${tenths}`;
}

function starRating(seconds, par) {
  if (seconds <= par) return 3;
  if (seconds <= par * 1.5) return 2;
  return 1;
}

// ---------------------------------------------------------------- game model

function makeGame(difficultyKey, seed, level = 1) {
  const config = DIFFICULTIES[difficultyKey] ?? DIFFICULTIES.wanderer;
  const grow = Math.min(6, (level - 1) * 2);
  const width = config.width + grow;
  const height = config.height + grow;
  const shardCount = 3 + Math.min(2, Math.floor((level - 1) / 2));
  const maze = generateMaze(width, height, seed, { braid: config.braid });
  const start = { x: 0, y: 0 };
  const exit = farthestCell(maze, start);
  const solution = solveMaze(maze, start, exit) ?? [{ x: 0, y: 0 }, exit];
  const shards = placeShards(maze, start, exit, shardCount, createRng((hashSeed(seed) ^ (level * 2654435761)) >>> 0)).map(
    (shard, i) => ({ ...shard, taken: false, id: i }),
  );

  const game = {
    maze,
    width,
    height,
    seed,
    difficulty: difficultyKey,
    level,
    start,
    exit,
    solution,
    shards,
    shardCount,
    explored: new Uint8Array(width * height),
    visited: new Uint8Array(width * height),
    player: {
      x: 0,
      y: 0,
      cx: 0,
      cy: 0,
      facing: 1,
      moving: false,
      walkPhase: 0,
      autoPath: null,
      autoIndex: 0,
    },
    particles: createParticleField(),
    steps: 0,
    portalUnlocked: false,
    par: Math.round(64 + solution.length * 1.15 + shardCount * 22),
  };

  game.visited[0] = 1;
  revealAround(game, 0, 0, REVEAL_RADIUS + 0.35);
  return game;
}

function revealAround(game, cx, cy, radius) {
  const r2 = radius * radius;
  const x0 = Math.max(0, Math.floor(cx - radius));
  const x1 = Math.min(game.width - 1, Math.ceil(cx + radius));
  const y0 = Math.max(0, Math.floor(cy - radius));
  const y1 = Math.min(game.height - 1, Math.ceil(cy + radius));
  for (let y = y0; y <= y1; y++) {
    for (let x = x0; x <= x1; x++) {
      const dx = x - cx;
      const dy = y - cy;
      if (dx * dx + dy * dy <= r2) game.explored[idx(game.maze, x, y)] = 1;
    }
  }
}

function exploredCount(game) {
  let count = 0;
  for (let i = 0; i < game.explored.length; i++) if (game.explored[i]) count++;
  return count;
}

// ---------------------------------------------------------------- collision

function pointSegmentDistance(px, py, x1, y1, x2, y2) {
  const dx = x2 - x1;
  const dy = y2 - y1;
  const len2 = dx * dx + dy * dy;
  let t = len2 === 0 ? 0 : ((px - x1) * dx + (py - y1) * dy) / len2;
  t = Math.max(0, Math.min(1, t));
  const cx = x1 + dx * t;
  const cy = y1 + dy * t;
  return Math.hypot(px - cx, py - cy);
}

function collides(game, x, y) {
  const m = game.maze;
  if (x < -0.5 + PLAYER_RADIUS || y < -0.5 + PLAYER_RADIUS || x > m.width - 0.5 - PLAYER_RADIUS || y > m.height - 0.5 - PLAYER_RADIUS) {
    return true;
  }
  const gx = Math.floor(x + 0.5);
  const gy = Math.floor(y + 0.5);
  for (let cy = gy - 1; cy <= gy + 1; cy++) {
    for (let cx = gx - 1; cx <= gx + 1; cx++) {
      if (cx < 0 || cy < 0 || cx >= m.width || cy >= m.height) continue;
      const wall = m.walls[idx(m, cx, cy)];
      if (wall & 1 && pointSegmentDistance(x, y, cx - 0.5, cy - 0.5, cx + 0.5, cy - 0.5) < PLAYER_RADIUS) return true;
      if (wall & 8 && pointSegmentDistance(x, y, cx - 0.5, cy - 0.5, cx - 0.5, cy + 0.5) < PLAYER_RADIUS) return true;
      if (cx === m.width - 1 && wall & 2 && pointSegmentDistance(x, y, cx + 0.5, cy - 0.5, cx + 0.5, cy + 0.5) < PLAYER_RADIUS) return true;
      if (cy === m.height - 1 && wall & 4 && pointSegmentDistance(x, y, cx - 0.5, cy + 0.5, cx + 0.5, cy + 0.5) < PLAYER_RADIUS) return true;
    }
  }
  return false;
}

// ---------------------------------------------------------------- movement

function movePlayer(game, dt) {
  const p = game.player;
  const axis = state.screen === 'playing' && input ? input.axis() : { x: 0, y: 0 };
  let moved = 0;
  const now = performance.now();

  if (axis.x !== 0 || axis.y !== 0) {
    p.autoPath = null;
    const speed = WALK_SPEED;
    const beforeX = p.x;
    const beforeY = p.y;
    const dx = axis.x * speed * dt;
    const dy = axis.y * speed * dt;
    if (!collides(game, p.x + dx, p.y)) p.x += dx;
    if (!collides(game, p.x, p.y + dy)) p.y += dy;
    moved = Math.hypot(p.x - beforeX, p.y - beforeY);
    if (axis.x > 0.2) p.facing = 1;
    else if (axis.x < -0.2) p.facing = -1;
    if (moved < 0.0008 && now - state.lastBump > 450) {
      state.lastBump = now;
      audio.bump();
    }
  } else if (p.autoPath && p.autoIndex < p.autoPath.length) {
    let remaining = AUTO_SPEED * dt;
    let guard = 0;
    while (remaining > 0 && p.autoIndex < p.autoPath.length && guard++ < 8) {
      const target = p.autoPath[p.autoIndex];
      const dx = target.x - p.x;
      const dy = target.y - p.y;
      const distance = Math.hypot(dx, dy);
      if (distance < 0.012) {
        p.autoIndex++;
        continue;
      }
      const step = Math.min(distance, remaining);
      const nx = p.x + (dx / distance) * step;
      const ny = p.y + (dy / distance) * step;
      if (collides(game, nx, ny)) {
        p.autoPath = null;
        break;
      }
      p.x = nx;
      p.y = ny;
      moved += step;
      remaining -= step;
      if (dx < -0.02) p.facing = -1;
      else if (dx > 0.02) p.facing = 1;
      if (step >= distance - 0.001) p.autoIndex++;
    }
    if (p.autoIndex >= p.autoPath.length) p.autoPath = null;
  }

  p.moving = moved > 0.0005;
  if (p.moving) p.walkPhase += moved * 8.2;

  const cx = Math.round(p.x);
  const cy = Math.round(p.y);
  if (cx !== p.cx || cy !== p.cy) {
    p.cx = cx;
    p.cy = cy;
    enterCell(game, cx, cy);
  }
}

function enterCell(game, cx, cy) {
  const index = idx(game.maze, cx, cy);
  game.steps++;
  game.visited[index] = 1;
  revealAround(game, cx, cy, REVEAL_RADIUS);
  audio.step(game.steps % 2 === 1);
  spawnDust(game.particles, cx, cy);

  const shard = game.shards.find((s) => !s.taken && s.x === cx && s.y === cy);
  if (shard) collectShard(game, shard);

  if (cx === game.exit.x && cy === game.exit.y) {
    if (game.portalUnlocked) {
      winRun(game);
    } else {
      const remaining = game.shards.filter((s) => !s.taken).length;
      if (performance.now() - state.lastBump > 2400) {
        state.lastBump = performance.now();
        audio.sealed();
        showToast('The gate is sealed', `It needs ${remaining} more ember shard${remaining === 1 ? '' : 's'}.`);
      }
    }
  }
}

function collectShard(game, shard) {
  shard.taken = true;
  spawnBurst(game.particles, shard.x, shard.y, 'rgba(255, 206, 126, 1)', 22, { speed: 2.4, gravity: 0.12, size: 0.034 });
  audio.shard();
  const left = game.shards.filter((s) => !s.taken).length;
  if (left === 0) {
    game.portalUnlocked = true;
    spawnBurst(game.particles, game.exit.x, game.exit.y, 'rgba(120, 242, 218, 1)', 40, {
      speed: 3,
      gravity: -0.05,
      size: 0.04,
      phase: 0.3,
    });
    spawnBurst(game.particles, game.exit.x, game.exit.y, 'rgba(255, 206, 122, 1)', 28, {
      speed: 2.2,
      gravity: 0.02,
      size: 0.03,
      phase: 1.1,
    });
    audio.unlock();
    showToast('The gate awakens', 'All embers found — follow the light to the EXIT.');
  } else {
    showToast('Ember shard recovered', `${left} still hidden in the maze.`);
  }
  syncHud();
}

function cancelAutoWalk() {
  if (state.game) state.game.player.autoPath = null;
}

// ---------------------------------------------------------------- screens

function setScreen(name) {
  state.screen = name;
  const domName = name === 'won' ? 'win' : name === 'paused' ? 'pause' : name;
  for (const [key, element] of Object.entries(els.screens)) {
    if (element) element.hidden = key !== domName;
  }
  const showHud = name === 'playing' || name === 'paused';
  if (els.hud) els.hud.hidden = !showHud;
  document.body.dataset.screen = name;
  if (input) input.setEnabled(name === 'playing');
  if (name !== 'playing') cancelAutoWalk();
}

function showToast(title, body) {
  if (state.shot || !els.toast) return;
  els.toastTitle.textContent = title;
  els.toastBody.textContent = body;
  els.toast.classList.add('show');
  clearTimeout(state.toastTimer);
  state.toastTimer = setTimeout(() => els.toast.classList.remove('show'), 3600);
}

function syncTitle() {
  document.querySelectorAll('[data-best]').forEach((element) => {
    const key = element.dataset.best;
    const best = state.bests[key];
    element.textContent = typeof best === 'number' ? `BEST ${formatTime(best)}` : 'BEST —';
  });
}

function beginRun(difficultyKey, options = {}) {
  if (!DIFFICULTIES[difficultyKey]) return;
  const level = options.level ?? 1;
  const seed =
    options.seed ??
    (seedParam !== null && seedParam !== '' ? seedParam : Math.floor(Math.random() * 0x7fffffff));
  audio.ensure();
  state.difficulty = difficultyKey;
  state.level = level;
  state.elapsed = 0;
  state.game = makeGame(difficultyKey, seed, level);
  state.game.player.walkPhase = 0;
  setScreen('playing');
  syncHud();
  drawMinimap(els.minimap, state.game, 0);
  showToast(
    `${DIFFICULTIES[difficultyKey].label} · Level ${level}`,
    `Gather ${state.game.shardCount} ember shards to wake the gate.`,
  );
}

function togglePause() {
  if (state.screen === 'playing') {
    setScreen('paused');
    audio.click();
  } else if (state.screen === 'paused') {
    setScreen('playing');
    audio.click();
  }
}

function restartRun() {
  if (!state.game) return;
  const { difficulty, seed, level } = state.game;
  state.elapsed = 0;
  state.game = makeGame(difficulty, seed, level);
  setScreen('playing');
  syncHud();
  showToast('The night begins again', 'Same maze, fresh lantern.');
}

function goTitle() {
  state.titleGame = makeTitleBackdrop(seedParam !== null ? Number(seedParam) || 7 : 7);
  setScreen('title');
  syncTitle();
}

function makeTitleBackdrop(seed) {
  const game = makeGame('wanderer', seed, 1);
  stageGame(game, 0.34, { shardsTaken: 0, radius: 2.0 });
  return game;
}

// ---------------------------------------------------------------- win

function populateWin(game, seconds, stars, isBest) {
  const taken = game.shards.filter((s) => s.taken).length;
  els.winTime.textContent = formatTime(seconds);
  els.winSteps.textContent = String(game.steps);
  els.winShards.textContent = `${taken} / ${game.shardCount}`;
  els.winLevel.textContent = `${DIFFICULTIES[game.difficulty].label} · Level ${game.level}`;
  if (els.winStars) {
    els.winStars.innerHTML = '';
    for (let i = 0; i < 3; i++) {
      const star = document.createElement('span');
      star.className = i < stars ? 'star filled' : 'star';
      star.textContent = i < stars ? '★' : '☆';
      star.setAttribute('aria-hidden', 'true');
      els.winStars.appendChild(star);
    }
    els.winStars.setAttribute('aria-label', `${stars} of 3 stars`);
  }
  if (els.winRating) {
    els.winRating.textContent = stars === 3 ? 'A perfect lantern run' : stars === 2 ? 'The gate remembers you' : 'Dawn breaks at last';
  }
  if (els.winNote) {
    if (isBest) {
      els.winNote.textContent = `New best · ${DIFFICULTIES[game.difficulty].label}`;
    } else {
      const best = state.bests[game.difficulty];
      els.winNote.textContent = typeof best === 'number' ? `Best ${formatTime(best)} · ${DIFFICULTIES[game.difficulty].label}` : 'The gate remembers you';
    }
  }
}

function winRun(game) {
  if (state.screen !== 'playing') return;
  const stars = starRating(state.elapsed, game.par);
  const isBest = recordBest(game.difficulty, state.elapsed);
  spawnBurst(game.particles, game.exit.x, game.exit.y, 'rgba(255, 209, 128, 1)', 44, {
    speed: 3.4,
    gravity: -0.02,
    size: 0.035,
    phase: 0.6,
  });
  setScreen('won');
  populateWin(game, state.elapsed, stars, isBest);
  audio.win();
}

// ---------------------------------------------------------------- HUD

function updateShardPips(game) {
  if (!els.shardPips) return;
  const taken = game.shards.filter((s) => s.taken).length;
  if (els.shardPips.children.length !== game.shardCount) {
    els.shardPips.innerHTML = '';
    for (let i = 0; i < game.shardCount; i++) {
      const pip = document.createElement('i');
      pip.className = 'pip';
      els.shardPips.appendChild(pip);
    }
  }
  Array.from(els.shardPips.children).forEach((pip, i) => {
    pip.classList.toggle('filled', i < taken);
  });
}

function syncHud() {
  const game = state.game;
  if (!game) return;
  const taken = game.shards.filter((s) => s.taken).length;
  if (els.time) els.time.textContent = formatTime(state.elapsed);
  if (els.steps) els.steps.textContent = String(game.steps);
  if (els.shards) els.shards.textContent = `${taken} / ${game.shardCount}`;
  if (els.difficulty) els.difficulty.textContent = DIFFICULTIES[game.difficulty].label.toUpperCase();
  if (els.level) els.level.textContent = String(game.level);
  if (els.mapPercent) {
    const pct = Math.round((exploredCount(game) / (game.width * game.height)) * 100);
    els.mapPercent.textContent = `${pct}% mapped`;
  }
  const objective = objectiveText(game);
  if (els.objectiveTitle) els.objectiveTitle.textContent = objective.title;
  if (els.objectiveBody) els.objectiveBody.textContent = objective.body;
  updateShardPips(game);
}

function applyMute() {
  document.querySelectorAll('.js-mute').forEach((button) => {
    button.setAttribute('aria-pressed', String(audio.muted));
    button.title = audio.muted ? 'Unmute (M)' : 'Mute (M)';
  });
  document.body.classList.toggle('is-muted', audio.muted);
}

function toggleMute() {
  audio.ensure();
  const muted = audio.toggleMuted();
  try {
    localStorage.setItem(MUTE_KEY, muted ? '1' : '0');
  } catch {
    // Ignore storage failures.
  }
  applyMute();
}

// ---------------------------------------------------------------- clicks

function handleTap(cssX, cssY) {
  if (state.screen !== 'playing' || !state.game || !state.view) return;
  const view = state.view;
  if (cssX < view.ox || cssY < view.oy || cssX > view.ox + view.mazeW || cssY > view.oy + view.mazeH) return;
  const cell = pxToCell(view, cssX, cssY);
  const tx = Math.floor(cell.x);
  const ty = Math.floor(cell.y);
  if (tx < 0 || ty < 0 || tx >= state.game.width || ty >= state.game.height) return;
  const p = state.game.player;
  const from = { x: Math.round(p.x), y: Math.round(p.y) };
  const path = solveMaze(state.game.maze, from, { x: tx, y: ty });
  if (!path || path.length <= 1) {
    audio.bump();
    return;
  }
  p.autoPath = path.slice(1);
  p.autoIndex = 0;
  audio.click();
}

// ---------------------------------------------------------------- canvas + loop

function resizeCanvas() {
  const canvas = els.canvas;
  const width = Math.max(320, window.innerWidth);
  const height = Math.max(320, window.innerHeight);
  const dpr = Math.min(2.5, window.devicePixelRatio || 1);
  state.cssW = width;
  state.cssH = height;
  state.dpr = dpr;
  canvas.style.width = `${width}px`;
  canvas.style.height = `${height}px`;
  canvas.width = Math.round(width * dpr);
  canvas.height = Math.round(height * dpr);
}

function render(t) {
  const canvas = els.canvas;
  if (!canvas) return;
  const ctx = canvas.getContext('2d');
  ctx.setTransform(1, 0, 0, 1, 0, 0);
  ctx.clearRect(0, 0, canvas.width, canvas.height);

  const isTitle = state.screen === 'title';
  const game = isTitle ? state.titleGame : state.game;
  if (!game) return;
  const hudInset = (state.screen === 'playing' || state.screen === 'paused') && state.cssW >= 900 ? 224 : 0;
  const view = computeView(state.cssW, state.cssH, state.dpr, game.maze.width, game.maze.height, {
    rightInset: hudInset,
  });
  state.view = view;
  drawScene(ctx, view, game, t, {
    dim: isTitle ? 0.88 : 1,
    showPlayer: !isTitle,
    winEmbers: state.screen === 'won',
    lanternIntensity: isTitle ? 0.7 : 1,
  });
  if (els.minimap && !isTitle) drawMinimap(els.minimap, game, t);
}

let lastFrame = performance.now();

function frame(now) {
  const dt = Math.min(0.05, Math.max(0, (now - lastFrame) / 1000));
  lastFrame = now;
  const t = now / 1000;

  if (state.screen === 'playing') {
    state.elapsed += dt;
    movePlayer(state.game, dt);
    updateParticles(state.game.particles, dt);
    syncHud();
  } else if (state.screen === 'won') {
    updateParticles(state.game.particles, dt);
  }

  render(t);
  if (!state.frozen) requestAnimationFrame(frame);
}

// ---------------------------------------------------------------- shots

function stageGame(game, progress, options = {}) {
  const p = game.player;
  const solution = game.solution;
  const upto = Math.max(1, Math.min(solution.length - 1, Math.floor((solution.length - 1) * progress)));
  const radius = options.radius ?? REVEAL_RADIUS;
  for (let i = 0; i <= upto; i++) {
    const cell = solution[i];
    game.visited[idx(game.maze, cell.x, cell.y)] = 1;
    revealAround(game, cell.x, cell.y, radius);
  }
  const at = solution[upto];
  p.x = at.x;
  p.y = at.y;
  p.cx = at.x;
  p.cy = at.y;
  p.walkPhase = 2.8;
  p.moving = true;
  const next = solution[upto + 1];
  if (next) p.facing = next.x < at.x ? -1 : 1;
  game.steps = Math.max(upto, Math.round(upto * 1.35) + 11);

  const taken = Math.min(options.shardsTaken ?? 0, game.shards.length);
  for (let i = 0; i < taken; i++) game.shards[i].taken = true;
  if (options.revealExit) revealAround(game, game.exit.x, game.exit.y, options.exitRadius ?? 4.2);
  return upto;
}

function setupShot() {
  if (!shot) return false;
  document.body.classList.add('shot', `shot-${shot}`);
  const seed = seedParam !== null && seedParam !== '' ? seedParam : 7;
  resizeCanvas();

  if (shot === 'start') {
    state.titleGame = makeTitleBackdrop(Number(seed) || 7);
    setScreen('title');
    syncTitle();
    render(8.6);
    requestAnimationFrame(() => render(8.6));
    return true;
  }

  if (shot === 'play' || shot === 'hard') {
    const difficulty = shot === 'play' ? 'wanderer' : 'labyrinth';
    const game = makeGame(difficulty, seed, 1);
    stageGame(game, shot === 'play' ? 0.56 : 0.79, {
      shardsTaken: shot === 'play' ? 2 : 3,
      radius: shot === 'play' ? 2.45 : 2.9,
      revealExit: shot === 'hard',
      exitRadius: 4.6,
    });
    game.steps = shot === 'play' ? 86 : 214;
    if (shot === 'hard') game.portalUnlocked = true;
    state.game = game;
    state.difficulty = difficulty;
    state.level = 1;
    state.elapsed = shot === 'play' ? 107.3 : 218.7;
    setScreen('playing');
    syncHud();
    render(shot === 'play' ? 14.2 : 22.9);
    requestAnimationFrame(() => {
      syncHud();
      render(shot === 'play' ? 14.2 : 22.9);
    });
    return true;
  }

  if (shot === 'win') {
    const game = makeGame('wanderer', seed, 1);
    stageGame(game, 1, { shardsTaken: 3, radius: 2.8 });
    game.explored.fill(1);
    game.portalUnlocked = true;
    game.shards.forEach((s) => (s.taken = true));
    game.player.x = game.exit.x;
    game.player.y = game.exit.y;
    game.player.cx = game.exit.x;
    game.player.cy = game.exit.y;
    game.player.walkPhase = 1.4;
    game.player.moving = false;
    game.player.facing = 1;
    game.steps = 263;
    state.game = game;
    state.difficulty = 'wanderer';
    state.level = 1;
    state.elapsed = 257.6;
    setScreen('won');
    populateWin(game, 257.6, 3, true);
    render(6.4);
    requestAnimationFrame(() => render(6.4));
    return true;
  }

  return false;
}

// ---------------------------------------------------------------- wiring

function wireControls() {
  document.querySelectorAll('[data-difficulty]').forEach((button) => {
    button.addEventListener('click', () => {
      const key = button.dataset.difficulty;
      audio.ensure();
      audio.click();
      beginRun(key, { level: 1 });
    });
  });

  document.querySelectorAll('.js-pause').forEach((button) => button.addEventListener('click', () => togglePause()));
  document.querySelectorAll('.js-restart').forEach((button) =>
    button.addEventListener('click', () => {
      audio.ensure();
      restartRun();
    }),
  );
  document.querySelectorAll('.js-mute').forEach((button) => button.addEventListener('click', toggleMute));
  document.querySelectorAll('.js-menu').forEach((button) =>
    button.addEventListener('click', () => {
      audio.click();
      goTitle();
    }),
  );

  if ($('win-next')) {
    $('win-next').addEventListener('click', () => {
      audio.ensure();
      audio.click();
      beginRun(state.difficulty, { level: state.level + 1 });
    });
  }

  document.querySelectorAll('.js-resume').forEach((button) =>
    button.addEventListener('click', () => {
      audio.ensure();
      togglePause();
    }),
  );

  input = createInput({
    canvas: els.canvas,
    dpad: els.dpad,
    onTap: handleTap,
    onFirstGesture: () => audio.ensure(),
    onAction: (action) => {
      audio.ensure();
      if (action === 'pause') togglePause();
      else if (action === 'restart') restartRun();
      else if (action === 'mute') toggleMute();
      else if (action === 'confirm') {
        if (state.screen === 'title') beginRun(state.difficulty, { level: 1 });
        else if (state.screen === 'paused') togglePause();
        else if (state.screen === 'won') beginRun(state.difficulty, { level: state.level + 1 });
      }
    },
  });

  window.addEventListener('resize', () => {
    resizeCanvas();
    if (state.frozen) {
      render(state.shot === 'win' ? 6.4 : state.shot === 'start' ? 8.6 : state.shot === 'hard' ? 22.9 : 14.2);
      syncHud();
    }
  });

  document.addEventListener('visibilitychange', () => {
    if (document.hidden && state.screen === 'playing' && !state.frozen) togglePause();
  });
}

function boot() {
  audio.setMuted(loadMuted());
  applyMute();
  resizeCanvas();
  wireControls();
  syncTitle();

  if (setupShot()) {
    applyMute();
    return;
  }

  state.titleGame = makeTitleBackdrop(7);
  setScreen('title');
  syncTitle();
  lastFrame = performance.now();
  requestAnimationFrame(frame);
}

if (document.readyState === 'loading') {
  document.addEventListener('DOMContentLoaded', boot);
} else {
  boot();
}
