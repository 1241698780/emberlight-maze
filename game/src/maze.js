// Pure maze logic. No DOM, no canvas, no timers: importable from Node tests.
//
// Walls are a bitmask per cell. An open edge is cleared on both sides, so the
// maze is always symmetric and solvable by construction. Braiding removes a
// few dead-end walls to create loops without ever disconnecting cells.

import { createRng, shuffle, chance, hash2 } from './rng.js';

export const NORTH = 1;
export const EAST = 2;
export const SOUTH = 4;
export const WEST = 8;
export const ALL_WALLS = NORTH | EAST | SOUTH | WEST;

export const DIRS = [
  { name: 'north', bit: NORTH, opposite: SOUTH, dx: 0, dy: -1 },
  { name: 'east', bit: EAST, opposite: WEST, dx: 1, dy: 0 },
  { name: 'south', bit: SOUTH, opposite: NORTH, dx: 0, dy: 1 },
  { name: 'west', bit: WEST, opposite: EAST, dx: -1, dy: 0 },
];

export function inBounds(maze, x, y) {
  return x >= 0 && y >= 0 && x < maze.width && y < maze.height;
}

export function idx(maze, x, y) {
  return y * maze.width + x;
}

export function cellAt(maze, index) {
  return { x: index % maze.width, y: Math.floor(index / maze.width) };
}

export function wallsAt(maze, x, y) {
  return inBounds(maze, x, y) ? maze.walls[idx(maze, x, y)] : ALL_WALLS;
}

export function hasWall(maze, x, y, bit) {
  return (wallsAt(maze, x, y) & bit) !== 0;
}

/** Can you step from (x, y) in `dir`? */
export function canStep(maze, x, y, dir) {
  const d = typeof dir === 'string' ? DIRS.find((v) => v.name === dir) : dir;
  if (!d || !inBounds(maze, x, y)) return false;
  return (maze.walls[idx(maze, x, y)] & d.bit) === 0 && inBounds(maze, x + d.dx, y + d.dy);
}

/** Open neighbours as { x, y, dir }. */
export function openNeighbors(maze, x, y) {
  const out = [];
  for (const d of DIRS) {
    if (canStep(maze, x, y, d)) out.push({ x: x + d.dx, y: y + d.dy, dir: d });
  }
  return out;
}

function carve(maze, x, y, d) {
  const nx = x + d.dx;
  const ny = y + d.dy;
  if (!inBounds(maze, nx, ny)) return false;
  maze.walls[idx(maze, x, y)] &= ~d.bit;
  maze.walls[idx(maze, nx, ny)] &= ~d.opposite;
  return true;
}

export function wallCount(maze, x, y) {
  let w = wallsAt(maze, x, y);
  let n = 0;
  while (w) {
    n += w & 1;
    w >>>= 1;
  }
  return n;
}

export function deadEnds(maze) {
  const out = [];
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) {
      if (wallCount(maze, x, y) === 3) out.push({ x, y, index: idx(maze, x, y) });
    }
  }
  return out;
}

/**
 * Recursive backtracker ("perfect maze") plus braiding.
 *
 * @param {number} width cells across, >= 2
 * @param {number} height cells down, >= 2
 * @param {number|string} seed
 * @param {{braid?: number, rng?: () => number}} [options]
 * @returns {{width:number,height:number,seed:number|string,walls:Uint8Array,braidChance:number}}
 */
export function generateMaze(width, height, seed = 1, options = {}) {
  const w = Math.floor(width);
  const h = Math.floor(height);
  if (!Number.isFinite(w) || !Number.isFinite(h) || w < 2 || h < 2) {
    throw new Error(`generateMaze: width and height must be integers >= 2 (got ${width}x${height})`);
  }
  const rng = options.rng ?? createRng(seed);
  const braidChance = options.braid ?? 0.16;
  const maze = {
    width: w,
    height: h,
    seed,
    walls: new Uint8Array(w * h).fill(ALL_WALLS),
    braidChance,
  };

  // Iterative depth-first search. `shuffle` makes neighbour order seed-stable.
  const stack = [{ x: 0, y: 0 }];
  const visited = new Uint8Array(w * h);
  visited[0] = 1;
  while (stack.length) {
    const cur = stack[stack.length - 1];
    const options = [];
    for (const d of DIRS) {
      const nx = cur.x + d.dx;
      const ny = cur.y + d.dy;
      if (inBounds(maze, nx, ny) && !visited[idx(maze, nx, ny)]) options.push(d);
    }
    if (options.length === 0) {
      stack.pop();
      continue;
    }
    const d = shuffle(rng, options)[0];
    carve(maze, cur.x, cur.y, d);
    const nx = cur.x + d.dx;
    const ny = cur.y + d.dy;
    visited[idx(maze, nx, ny)] = 1;
    stack.push({ x: nx, y: ny });
  }

  if (braidChance > 0) braidMaze(maze, braidChance, rng);
  return maze;
}

/**
 * Remove some dead-end walls, turning a perfect maze into one with loops.
 * Removing walls can only add connectivity, so solvability is preserved.
 */
export function braidMaze(maze, amount = 0.16, rng = createRng(1)) {
  if (amount <= 0) return maze;
  const cells = [];
  for (let y = 0; y < maze.height; y++) {
    for (let x = 0; x < maze.width; x++) cells.push({ x, y });
  }
  const order = shuffle(rng, cells);
  for (const { x, y } of order) {
    if (wallCount(maze, x, y) !== 3) continue;
    if (!chance(rng, amount)) continue;
    // Open one wall, but keep the outer boundary sealed.
    const candidates = DIRS.filter((d) => inBounds(maze, x + d.dx, y + d.dy));
    if (candidates.length === 0) continue;
    const d = candidates[Math.floor(rng() * candidates.length) % candidates.length];
    carve(maze, x, y, d);
  }
  return maze;
}

/** BFS distances from a start cell; -1 means unreachable. */
export function distanceMap(maze, start) {
  const total = maze.width * maze.height;
  const dist = new Int32Array(total).fill(-1);
  const sx = start.x ?? start % maze.width;
  const sy = start.y ?? Math.floor(start / maze.width);
  if (!inBounds(maze, sx, sy)) return dist;
  const startIndex = idx(maze, sx, sy);
  const queue = new Int32Array(total);
  let head = 0;
  let tail = 0;
  queue[tail++] = startIndex;
  dist[startIndex] = 0;
  while (head < tail) {
    const current = queue[head++];
    const x = current % maze.width;
    const y = Math.floor(current / maze.width);
    for (const d of DIRS) {
      if ((maze.walls[current] & d.bit) !== 0) continue;
      const nx = x + d.dx;
      const ny = y + d.dy;
      if (!inBounds(maze, nx, ny)) continue;
      const ni = idx(maze, nx, ny);
      if (dist[ni] !== -1) continue;
      dist[ni] = dist[current] + 1;
      queue[tail++] = ni;
    }
  }
  return dist;
}

/** The cell farthest from `start` (first in row-major order on ties). */
export function farthestCell(maze, start = { x: 0, y: 0 }) {
  const dist = distanceMap(maze, start);
  let best = 0;
  let bestDist = -1;
  for (let i = 0; i < dist.length; i++) {
    if (dist[i] > bestDist) {
      bestDist = dist[i];
      best = i;
    }
  }
  return { x: best % maze.width, y: Math.floor(best / maze.width), index: best, distance: bestDist };
}

/**
 * BFS path from start to goal (inclusive cells), or null.
 * With no goal, walks to the farthest reachable cell.
 */
export function solveMaze(maze, start = { x: 0, y: 0 }, goal = null) {
  const dist = distanceMap(maze, start);
  const target = goal ?? farthestCell(maze, start);
  const sx = start.x ?? start % maze.width;
  const sy = start.y ?? Math.floor(start / maze.width);
  if (!inBounds(maze, target.x, target.y)) return null;
  const startIndex = idx(maze, sx, sy);
  const goalIndex = idx(maze, target.x, target.y);
  if (dist[goalIndex] < 0 || dist[startIndex] < 0) return null;

  const parent = new Int32Array(dist.length).fill(-1);
  const queue = new Int32Array(dist.length);
  let head = 0;
  let tail = 0;
  queue[tail++] = startIndex;
  parent[startIndex] = startIndex;
  while (head < tail) {
    const current = queue[head++];
    if (current === goalIndex) break;
    const x = current % maze.width;
    const y = Math.floor(current / maze.width);
    for (const d of DIRS) {
      if ((maze.walls[current] & d.bit) !== 0) continue;
      const nx = x + d.dx;
      const ny = y + d.dy;
      if (!inBounds(maze, nx, ny)) continue;
      const ni = idx(maze, nx, ny);
      if (parent[ni] !== -1) continue;
      parent[ni] = current;
      queue[tail++] = ni;
    }
  }
  if (parent[goalIndex] === -1 && goalIndex !== startIndex) return null;

  const path = [];
  let cur = goalIndex;
  for (let guard = 0; guard <= dist[goalIndex] + 1; guard++) {
    path.push(cellAt(maze, cur));
    if (cur === startIndex) break;
    cur = parent[cur];
    if (cur === -1) return null;
  }
  path.reverse();
  return path;
}

/**
 * Place shard crystals on distinctive, far-apart cells: dead ends first,
 * never on the start or exit. Greedy farthest-point sampling gives a spread
 * that reads well on the minimap.
 */
export function placeShards(maze, start, exit, count = 3, rng = createRng(1)) {
  const dist = distanceMap(maze, start);
  const startIndex = idx(maze, start.x, start.y);
  const exitIndex = idx(maze, exit.x, exit.y);
  const dead = deadEnds(maze).filter((c) => c.index !== startIndex && c.index !== exitIndex);

  let pool = dead;
  if (pool.length < count) {
    pool = [];
    for (let y = 0; y < maze.height; y++) {
      for (let x = 0; x < maze.width; x++) {
        const i = idx(maze, x, y);
        if (i === startIndex || i === exitIndex) continue;
        pool.push({ x, y, index: i });
      }
    }
  }
  pool = pool.filter((c) => dist[c.index] >= 0);
  const remaining = pool.slice();
  const chosen = [];
  while (chosen.length < count && remaining.length > 0) {
    let bestAt = 0;
    let bestScore = -Infinity;
    for (let i = 0; i < remaining.length; i++) {
      const c = remaining[i];
      let spacing = 0;
      if (chosen.length) {
        spacing = Infinity;
        for (const other of chosen) {
          spacing = Math.min(spacing, Math.abs(other.x - c.x) + Math.abs(other.y - c.y));
        }
      }
      const jitter = rng() * 0.01 + hash2(c.x, c.y, 97) * 0.001;
      const score = dist[c.index] + spacing * 1.8 + jitter;
      if (score > bestScore) {
        bestScore = score;
        bestAt = i;
      }
    }
    chosen.push(remaining[bestAt]);
    remaining.splice(bestAt, 1);
  }
  chosen.sort((a, b) => dist[a.index] - dist[b.index]);
  return chosen.map((c, i) => ({ x: c.x, y: c.y, index: c.index, distance: dist[c.index], id: i }));
}

/** A short stable summary, handy for tests and debugging. */
export function mazeSignature(maze) {
  let hash = 2166136261 >>> 0;
  for (let i = 0; i < maze.walls.length; i++) {
    hash ^= maze.walls[i];
    hash = Math.imul(hash, 16777619);
  }
  return hash >>> 0;
}
