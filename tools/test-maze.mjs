// Node test for the pure maze logic. Run: node tools/test-maze.mjs
import assert from 'node:assert/strict';
import {
  generateMaze,
  braidMaze,
  solveMaze,
  farthestCell,
  placeShards,
  distanceMap,
  openNeighbors,
  wallCount,
  mazeSignature,
  idx,
  DIRS,
} from '../game/src/maze.js';
import { createRng } from '../game/src/rng.js';

let checks = 0;
function ok(condition, message) {
  assert.ok(condition, message);
  checks++;
}

const SIZES = [
  { name: 'Sprout', width: 15, height: 11 },
  { name: 'Wanderer', width: 21, height: 15 },
  { name: 'Labyrinth', width: 31, height: 21 },
];

// ---- 1. Wall symmetry: every open edge is open on both sides -----------------
for (const size of SIZES) {
  for (let seed = 1; seed <= 8; seed++) {
    const maze = generateMaze(size.width, size.height, seed);
    for (let y = 0; y < maze.height; y++) {
      for (let x = 0; x < maze.width; x++) {
        for (const d of DIRS) {
          const nx = x + d.dx;
          const ny = y + d.dy;
          if (nx < 0 || ny < 0 || nx >= maze.width || ny >= maze.height) continue;
          const a = (maze.walls[idx(maze, x, y)] & d.bit) !== 0;
          const b = (maze.walls[idx(maze, nx, ny)] & d.opposite) !== 0;
          assert.equal(a, b, `${size.name} seed ${seed}: asymmetric wall at ${x},${y} ${d.name}`);
        }
        ok(wallCount(maze, x, y) <= 4, 'wall mask is well formed');
      }
    }
  }
}
console.log('✓ wall symmetry across all difficulties and seeds');

// ---- 2. Every maze is fully connected; exit is the farthest cell ------------
for (const size of SIZES) {
  for (let seed = 1; seed <= 12; seed++) {
    const maze = generateMaze(size.width, size.height, seed);
    const dist = distanceMap(maze, { x: 0, y: 0 });
    const reachable = Array.from(dist).filter((d) => d >= 0).length;
    assert.equal(reachable, maze.width * maze.height, `${size.name} seed ${seed}: only ${reachable} cells reachable`);
    const exit = farthestCell(maze, { x: 0, y: 0 });
    const max = Math.max(...dist);
    assert.equal(exit.distance, max, 'exit distance is the BFS maximum');
    assert.ok(exit.distance > maze.width + maze.height - 4, 'exit is genuinely far from the start');
    checks += 2;
  }
}
console.log('✓ full connectivity and farthest-cell exit on 36 mazes');

// ---- 3. BFS solution is valid, ends at the exit, all shards reachable -------
for (const size of SIZES) {
  for (let seed = 1; seed <= 8; seed++) {
    const maze = generateMaze(size.width, size.height, seed);
    const start = { x: 0, y: 0 };
    const exit = farthestCell(maze, start);
    const path = solveMaze(maze, start, exit);
    assert.ok(path, `${size.name} seed ${seed}: no solution`);
    assert.deepEqual(path[0], { x: 0, y: 0 }, 'path starts at start');
    assert.deepEqual(path[path.length - 1], { x: exit.x, y: exit.y }, 'path ends at exit');
    for (let i = 1; i < path.length; i++) {
      const dx = path[i].x - path[i - 1].x;
      const dy = path[i].y - path[i - 1].y;
      assert.equal(Math.abs(dx) + Math.abs(dy), 1, 'path steps exactly one cell');
      const from = path[i - 1];
      const open = openNeighbors(maze, from.x, from.y).some((n) => n.x === path[i].x && n.y === path[i].y);
      assert.ok(open, `path crosses a wall at ${from.x},${from.y}`);
    }
    checks += 3;

    const shards = placeShards(maze, start, exit, 3, createRng(seed));
    const dist = distanceMap(maze, start);
    assert.equal(shards.length, 3, 'three shards placed');
    const seen = new Set();
    for (const shard of shards) {
      assert.ok(dist[shard.index] >= 0, 'shard is reachable');
      assert.ok(!(shard.x === 0 && shard.y === 0), 'shard is not on the start');
      assert.ok(!(shard.x === exit.x && shard.y === exit.y), 'shard is not on the exit');
      assert.ok(!seen.has(shard.index), 'shards are distinct');
      seen.add(shard.index);
    }
    checks += 2;
  }
}
console.log('✓ solvable paths and three distinct reachable shards');

// ---- 4. Seed determinism: same seed, same maze and shard layout ------------
for (const size of SIZES) {
  const a = generateMaze(size.width, size.height, 7);
  const b = generateMaze(size.width, size.height, 7);
  const c = generateMaze(size.width, size.height, 7 + 1000);
  assert.equal(mazeSignature(a), mazeSignature(b), `${size.name}: same seed differs`);
  assert.notEqual(mazeSignature(a), mazeSignature(c), `${size.name}: different seeds collide`);
  const exitA = farthestCell(a, { x: 0, y: 0 });
  const exitB = farthestCell(b, { x: 0, y: 0 });
  const shardsA = placeShards(a, { x: 0, y: 0 }, exitA, 3, createRng(7));
  const shardsB = placeShards(b, { x: 0, y: 0 }, exitB, 3, createRng(7));
  assert.deepEqual(shardsA, shardsB, 'same seed yields the same shards');
  checks += 3;
}
console.log('✓ deterministic generation for a given seed');

// ---- 5. Braiding adds loops but keeps the maze whole -----------------------
const braided = generateMaze(31, 21, 99, { braid: 0.5 });
const braidDist = distanceMap(braided, { x: 0, y: 0 });
assert.equal(Array.from(braidDist).filter((d) => d >= 0).length, 31 * 21, 'heavy braid stays connected');
let openEdges = 0;
for (let y = 0; y < braided.height; y++) {
  for (let x = 0; x < braided.width; x++) {
    const w = braided.walls[idx(braided, x, y)];
    if ((w & 2) === 0 && x + 1 < braided.width) openEdges++;
    if ((w & 4) === 0 && y + 1 < braided.height) openEdges++;
  }
}
const perfectEdges = 31 * 21 - 1;
assert.ok(openEdges > perfectEdges, 'braiding removed walls (created loops)');
assert.equal(Array.from(braidDist).filter((d) => d < 0).length, 0, 'no isolated cells after braid');
checks += 2;
console.log(`✓ braiding created ${openEdges - perfectEdges} loops without disconnecting`);

// ---- 6. Place-shard edge cases --------------------------------------------
const tiny = generateMaze(3, 3, 5, { braid: 0 });
const tinyExit = farthestCell(tiny, { x: 0, y: 0 });
const tinyShards = placeShards(tiny, { x: 0, y: 0 }, tinyExit, 10, createRng(1));
assert.ok(tinyShards.length <= 3 * 3 - 2, 'never asks for more shards than free cells');
checks++;
console.log('✓ shard placement handles tiny mazes');

// ---- 7. Invalid input is rejected -----------------------------------------
assert.throws(() => generateMaze(1, 5, 1), /width and height/);
checks++;
console.log('✓ invalid dimensions rejected');

console.log(`\nAll ${checks} maze checks passed.`);
