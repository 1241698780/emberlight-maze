// Canvas 2D art direction for Emberlight.
// Everything is procedural: stone, light, embers, crystals. No assets.

import { hash2 } from './rng.js';
import { idx, openNeighbors } from './maze.js';

export const THEME = {
  ink: '#050813',
  indigo: '#0b1030',
  stoneBase: '#071019',
  stoneTop: '#4f7f80',
  stoneTopLight: '#79a9a2',
  stoneFaint: 'rgba(77, 116, 134, 0.26)',
  amber: '#ffb454',
  amberHot: '#ffe0a0',
  ember: '#ff7a3d',
  teal: '#5fe0cf',
  text: '#f4ead8',
};

const TAU = Math.PI * 2;

/** CSS-pixel layout of the maze inside the canvas. */
export function computeView(width, height, dpr, cols, rows, options = {}) {
  const compact = height < 700;
  const padTop = compact ? 78 : 96;
  const padBottom = compact ? 58 : 76;
  const padX = compact ? 20 : 34;
  const leftInset = options.leftInset ?? 0;
  const rightInset = options.rightInset ?? 0;
  const availW = Math.max(120, width - padX * 2 - leftInset - rightInset);
  const availH = Math.max(120, height - padTop - padBottom);
  const cell = Math.min(availW / cols, availH / rows);
  const mazeW = cell * cols;
  const mazeH = cell * rows;
  const ox = padX + leftInset + (availW - mazeW) / 2;
  const oy = padTop + (availH - mazeH) / 2;
  return { width, height, dpr, cell, ox, oy, cols, rows, mazeW, mazeH };
}

export function cellToPx(view, x, y) {
  return { x: view.ox + (x + 0.5) * view.cell, y: view.oy + (y + 0.5) * view.cell };
}

export function pxToCell(view, px, py) {
  return { x: (px - view.ox) / view.cell, y: (py - view.oy) / view.cell };
}

function roundRect(ctx, x, y, w, h, r) {
  const radius = Math.min(r, w / 2, h / 2);
  ctx.beginPath();
  ctx.moveTo(x + radius, y);
  ctx.arcTo(x + w, y, x + w, y + h, radius);
  ctx.arcTo(x + w, y + h, x, y + h, radius);
  ctx.arcTo(x, y + h, x, y, radius);
  ctx.arcTo(x, y, x + w, y, radius);
  ctx.closePath();
}

// ---------------------------------------------------------------- backdrop

function drawBackground(ctx, view, game, t) {
  const { width, height } = view;
  const bg = ctx.createLinearGradient(0, 0, 0, height);
  bg.addColorStop(0, '#060a1c');
  bg.addColorStop(0.45, '#0a1029');
  bg.addColorStop(1, '#04060f');
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, width, height);

  // A soft cold halo behind the maze, and a low ember warmth.
  const halo = ctx.createRadialGradient(width * 0.5, height * 0.52, 20, width * 0.5, height * 0.52, Math.max(width, height) * 0.62);
  halo.addColorStop(0, 'rgba(48, 104, 108, 0.16)');
  halo.addColorStop(0.55, 'rgba(25, 48, 82, 0.08)');
  halo.addColorStop(1, 'rgba(4, 7, 18, 0)');
  ctx.fillStyle = halo;
  ctx.fillRect(0, 0, width, height);

  const warm = ctx.createRadialGradient(width * 0.18, height * 0.94, 10, width * 0.18, height * 0.94, width * 0.5);
  warm.addColorStop(0, 'rgba(150, 72, 30, 0.10)');
  warm.addColorStop(1, 'rgba(80, 30, 12, 0)');
  ctx.fillStyle = warm;
  ctx.fillRect(0, 0, width, height);

  // Faint ritual rings, like an old observatory floor.
  ctx.save();
  const cx = view.ox + view.mazeW / 2;
  const cy = view.oy + view.mazeH / 2;
  const R = Math.max(view.mazeW, view.mazeH) * 0.72;
  ctx.strokeStyle = 'rgba(106, 166, 160, 0.055)';
  ctx.lineWidth = 1;
  for (const k of [0.78, 0.9, 1.06]) {
    ctx.beginPath();
    ctx.arc(cx, cy, R * k, 0, TAU);
    ctx.stroke();
  }
  for (let i = 0; i < 48; i++) {
    const a = (i / 48) * TAU;
    const r1 = R * 0.885;
    const r2 = R * 0.91;
    ctx.beginPath();
    ctx.moveTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
    ctx.lineTo(cx + Math.cos(a) * r2, cy + Math.sin(a) * r2);
    ctx.stroke();
  }
  ctx.restore();

  // Stars: stable positions, gentle twinkle. Never Math.random (shot-safe).
  const starCount = Math.round((width * height) / 15000);
  for (let i = 0; i < starCount; i++) {
    const sx = hash2(i, 3, 11) * width;
    const sy = hash2(i, 8, 23) * height * 0.86;
    const tw = 0.3 + 0.7 * (0.5 + 0.5 * Math.sin(t * (0.3 + hash2(i, 4, 2) * 0.8) + i));
    const r = 0.4 + hash2(i, 2, 7) * 1.15;
    ctx.fillStyle = `rgba(198, 221, 232, ${0.10 + 0.22 * tw})`;
    ctx.beginPath();
    ctx.arc(sx, sy, r, 0, TAU);
    ctx.fill();
  }
}

// ---------------------------------------------------------------- maze

function floorColor(game, x, y, explored, playerCell) {
  const h = hash2(x, y, 41);
  if (!explored) {
    const r = 7 + Math.floor(h * 4);
    const g = 12 + Math.floor(h * 5);
    const b = 25 + Math.floor(h * 8);
    return `rgb(${r},${g},${b})`;
  }
  const checker = (x + y) % 2 === 0 ? 4 : 0;
  const pd = Math.hypot(x - playerCell.x, y - playerCell.y);
  const light = Math.max(0, 1 - pd / 4.4);
  const warm = light * light;
  const r = 25 + Math.floor(h * 9) + checker + Math.round(50 * warm);
  const g = 34 + Math.floor(h * 8) + checker + Math.round(30 * warm);
  const b = 46 + Math.floor(h * 10) + checker + Math.round(6 * warm);
  return `rgb(${Math.min(255, r)},${Math.min(255, g)},${Math.min(255, b)})`;
}

function buildWalls(view, game) {
  const { cell, ox, oy } = view;
  const { width: w, height: h, walls } = game.maze;
  const explored = game.explored;
  const faint = new Path2D();
  const lit = [new Path2D(), new Path2D(), new Path2D()];
  const verts = new Map();

  const addVert = (x, y, isLit) => {
    const key = `${x}:${y}:${isLit ? 1 : 0}`;
    verts.set(key, { x: ox + x * cell, y: oy + y * cell, lit: isLit });
  };
  const addSegment = (x1, y1, x2, y2, isLit, shade) => {
    const path = isLit ? lit[shade] : faint;
    path.moveTo(ox + x1 * cell, oy + y1 * cell);
    path.lineTo(ox + x2 * cell, oy + y2 * cell);
    addVert(x1, y1, isLit);
    addVert(x2, y2, isLit);
  };

  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const i = idx(game.maze, x, y);
      const wall = walls[i];
      const shade = Math.floor(hash2(x, y, 73) * 3) % 3;
      const anyLit = explored[i] === 1;
      // North edge, shared with (x, y - 1).
      if (wall & 1) {
        addSegment(x, y, x + 1, y, anyLit || (y > 0 && explored[i - w] === 1), shade);
      }
      // West edge, shared with (x - 1, y).
      if (wall & 8) {
        addSegment(x, y, x, y + 1, anyLit || (x > 0 && explored[i - 1] === 1), shade);
      }
      // East edge, only the boundary is not already drawn by the next cell.
      if (x === w - 1 && wall & 2) addSegment(x + 1, y, x + 1, y + 1, anyLit, shade);
      // South edge, only the boundary.
      if (y === h - 1 && wall & 4) addSegment(x, y + 1, x + 1, y + 1, anyLit, shade);
    }
  }
  return { faint, lit, verts };
}

export function drawMaze(ctx, view, game, t) {
  const { cell, ox, oy, mazeW, mazeH } = view;
  const { width: w, height: h } = game.maze;
  const explored = game.explored;
  const playerCell = game.player ? { x: game.player.x, y: game.player.y } : { x: -99, y: -99 };

  // The slab the maze sits on.
  ctx.save();
  ctx.shadowColor = 'rgba(0, 0, 0, 0.75)';
  ctx.shadowBlur = cell * 1.6;
  ctx.shadowOffsetY = cell * 0.5;
  roundRect(ctx, ox - cell * 0.18, oy - cell * 0.18, mazeW + cell * 0.36, mazeH + cell * 0.36, cell * 0.34);
  ctx.fillStyle = 'rgba(5, 10, 20, 0.92)';
  ctx.fill();
  ctx.restore();

  ctx.save();
  roundRect(ctx, ox, oy, mazeW, mazeH, cell * 0.16);
  ctx.clip();

  // Floor tiles, each with stable shade variation and a warm pool near the keeper.
  for (let y = 0; y < h; y++) {
    for (let x = 0; x < w; x++) {
      const isExplored = explored[idx(game.maze, x, y)] === 1;
      ctx.fillStyle = floorColor(game, x, y, isExplored, playerCell);
      ctx.fillRect(ox + x * cell, oy + y * cell, cell + 0.6, cell + 0.6);
      if (isExplored) {
        const speck = hash2(x, y, 9);
        if (speck > 0.56) {
          ctx.fillStyle = `rgba(169, 204, 196, ${0.035 + speck * 0.035})`;
          ctx.beginPath();
          ctx.arc(ox + x * cell + cell * (0.25 + hash2(x, y, 15) * 0.5), oy + y * cell + cell * (0.25 + hash2(x, y, 19) * 0.5), Math.max(0.6, cell * 0.026), 0, TAU);
          ctx.fill();
        }
      }
    }
  }

  // Breadcrumb trail: only cells truly stepped on, small and warm.
  if (game.visited) {
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        if (!game.visited[idx(game.maze, x, y)]) continue;
        const px = ox + (x + 0.5) * cell;
        const py = oy + (y + 0.5) * cell;
        ctx.fillStyle = 'rgba(255, 184, 99, 0.40)';
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1, cell * 0.045), 0, TAU);
        ctx.fill();
        ctx.fillStyle = 'rgba(255, 220, 156, 0.22)';
        ctx.beginPath();
        ctx.arc(px, py, Math.max(1.6, cell * 0.09), 0, TAU);
        ctx.fill();
      }
    }
  }

  const { faint, lit, verts } = buildWalls(view, game);

  // Faint structure: the whole maze reads even in the dark.
  ctx.lineCap = 'round';
  ctx.lineJoin = 'round';
  ctx.strokeStyle = THEME.stoneFaint;
  ctx.lineWidth = Math.max(1.2, cell * 0.15);
  ctx.stroke(faint);
  ctx.strokeStyle = 'rgba(143, 189, 181, 0.08)';
  ctx.lineWidth = Math.max(0.7, cell * 0.045);
  ctx.stroke(faint);

  // Chunky explored stone: a dark base, a lighter bevel, a thin top glint.
  ctx.strokeStyle = THEME.stoneBase;
  ctx.lineWidth = Math.max(2.5, cell * 0.29);
  for (const p of lit) ctx.stroke(p);

  const shades = ['#4a7a79', '#548582', '#3f6c70'];
  for (let i = 0; i < 3; i++) {
    ctx.strokeStyle = shades[i];
    ctx.lineWidth = Math.max(1.5, cell * 0.145);
    ctx.save();
    ctx.translate(-cell * 0.028, -cell * 0.045);
    ctx.stroke(lit[i]);
    ctx.restore();
  }
  ctx.strokeStyle = 'rgba(173, 214, 201, 0.30)';
  ctx.lineWidth = Math.max(0.7, cell * 0.038);
  ctx.save();
  ctx.translate(-cell * 0.04, -cell * 0.065);
  for (const p of lit) ctx.stroke(p);
  ctx.restore();

  // Junction caps make the wall network read as masonry rather than lines.
  for (const v of verts.values()) {
    if (v.lit) {
      ctx.fillStyle = THEME.stoneBase;
      ctx.beginPath();
      ctx.arc(v.x - cell * 0.03, v.y - cell * 0.045, Math.max(2, cell * 0.16), 0, TAU);
      ctx.fill();
      ctx.fillStyle = 'rgba(92, 141, 137, 0.95)';
      ctx.beginPath();
      ctx.arc(v.x - cell * 0.045, v.y - cell * 0.075, Math.max(1.1, cell * 0.085), 0, TAU);
      ctx.fill();
    } else {
      ctx.fillStyle = 'rgba(74, 112, 128, 0.24)';
      ctx.beginPath();
      ctx.arc(v.x, v.y, Math.max(0.9, cell * 0.055), 0, TAU);
      ctx.fill();
    }
  }

  ctx.restore();
}

// ---------------------------------------------------------------- shards

export function drawShard(ctx, view, shard, t) {
  const p = cellToPx(view, shard.x, shard.y);
  const s = view.cell;
  const bob = Math.sin(t * 2.1 + shard.id * 1.7) * s * 0.035;
  const x = p.x;
  const y = p.y + bob - s * 0.03;

  ctx.save();
  const glow = ctx.createRadialGradient(x, y, 1, x, y, s * 0.72);
  glow.addColorStop(0, 'rgba(255, 202, 111, 0.42)');
  glow.addColorStop(0.35, 'rgba(255, 140, 60, 0.16)');
  glow.addColorStop(1, 'rgba(255, 120, 40, 0)');
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = glow;
  ctx.beginPath();
  ctx.arc(x, y, s * 0.72, 0, TAU);
  ctx.fill();

  ctx.fillStyle = 'rgba(255, 240, 190, 0.18)';
  ctx.beginPath();
  ctx.ellipse(x, p.y + s * 0.24, s * 0.22, s * 0.07, 0, 0, TAU);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';

  // Crystal: left facet lit, right facet deeper amber, white core.
  ctx.beginPath();
  ctx.moveTo(x, y - s * 0.27);
  ctx.lineTo(x + s * 0.145, y - s * 0.01);
  ctx.lineTo(x, y + s * 0.25);
  ctx.lineTo(x - s * 0.145, y - s * 0.01);
  ctx.closePath();
  const g = ctx.createLinearGradient(x - s * 0.15, y - s * 0.25, x + s * 0.15, y + s * 0.25);
  g.addColorStop(0, '#ffe7ad');
  g.addColorStop(0.5, '#ffb454');
  g.addColorStop(1, '#d95f2b');
  ctx.fillStyle = g;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 238, 194, 0.85)';
  ctx.lineWidth = Math.max(0.8, s * 0.025);
  ctx.stroke();

  ctx.beginPath();
  ctx.moveTo(x, y - s * 0.27);
  ctx.lineTo(x, y + s * 0.25);
  ctx.lineTo(x - s * 0.145, y - s * 0.01);
  ctx.closePath();
  ctx.fillStyle = 'rgba(255, 249, 220, 0.5)';
  ctx.fill();

  ctx.beginPath();
  ctx.arc(x, y - s * 0.02, Math.max(1, s * 0.045), 0, TAU);
  ctx.fillStyle = 'rgba(255, 255, 235, 0.95)';
  ctx.fill();

  // Tiny orbiting motes.
  for (let i = 0; i < 3; i++) {
    const a = t * 0.9 + i * 2.1 + shard.id;
    const r = s * (0.22 + 0.05 * Math.sin(t + i));
    ctx.fillStyle = `rgba(255, 209, 130, ${0.3 + 0.2 * Math.sin(t * 2 + i)})`;
    ctx.beginPath();
    ctx.arc(x + Math.cos(a) * r, y + Math.sin(a) * r * 0.55, Math.max(0.8, s * 0.022), 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

export function drawShards(ctx, view, game, t) {
  for (const shard of game.shards) {
    if (!shard.taken) drawShard(ctx, view, shard, t);
  }
}

// ---------------------------------------------------------------- portal

export function drawPortal(ctx, view, game, t) {
  const { x: cx, y: cyBase } = cellToPx(view, game.exit.x, game.exit.y);
  const s = view.cell;
  const awake = game.portalUnlocked;
  const doorW = s * 0.68;
  const doorH = s * 1.12;
  const top = cyBase - doorH * 0.68;
  const bottom = cyBase + doorH * 0.32;

  ctx.save();

  // Aura.
  const auraR = s * (awake ? 2.15 : 1.15);
  const aura = ctx.createRadialGradient(cx, cyBase - s * 0.15, 2, cx, cyBase - s * 0.15, auraR);
  if (awake) {
    aura.addColorStop(0, 'rgba(255, 219, 145, 0.55)');
    aura.addColorStop(0.3, 'rgba(96, 235, 213, 0.24)');
    aura.addColorStop(1, 'rgba(52, 160, 160, 0)');
  } else {
    aura.addColorStop(0, 'rgba(112, 148, 160, 0.15)');
    aura.addColorStop(1, 'rgba(40, 70, 90, 0)');
  }
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = aura;
  ctx.beginPath();
  ctx.arc(cx, cyBase - s * 0.15, auraR, 0, TAU);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';

  if (awake) {
    // A shaft of warm light rising from the open gate.
    const beam = ctx.createLinearGradient(0, top - s * 1.9, 0, bottom);
    beam.addColorStop(0, 'rgba(255, 206, 126, 0)');
    beam.addColorStop(0.65, 'rgba(255, 198, 112, 0.12)');
    beam.addColorStop(1, 'rgba(118, 242, 219, 0.20)');
    ctx.fillStyle = beam;
    ctx.beginPath();
    ctx.moveTo(cx - doorW * 0.58, bottom);
    ctx.lineTo(cx - doorW * 0.3, top - s * 1.9);
    ctx.lineTo(cx + doorW * 0.3, top - s * 1.9);
    ctx.lineTo(cx + doorW * 0.58, bottom);
    ctx.closePath();
    ctx.fill();
  }

  // Stone arch and opening.
  const arch = () => {
    ctx.beginPath();
    ctx.moveTo(cx - doorW / 2, bottom);
    ctx.lineTo(cx - doorW / 2, top + doorW / 2);
    ctx.arc(cx, top + doorW / 2, doorW / 2, Math.PI, 0);
    ctx.lineTo(cx + doorW / 2, bottom);
    ctx.closePath();
  };

  ctx.save();
  ctx.shadowColor = 'rgba(0,0,0,0.8)';
  ctx.shadowBlur = s * 0.5;
  arch();
  ctx.fillStyle = '#0a121d';
  ctx.fill();
  ctx.restore();

  // Outer stone frame.
  ctx.save();
  arch();
  ctx.lineWidth = Math.max(2.5, s * 0.16);
  ctx.strokeStyle = '#375d63';
  ctx.stroke();
  ctx.lineWidth = Math.max(1, s * 0.055);
  ctx.strokeStyle = 'rgba(145, 193, 182, 0.55)';
  ctx.save();
  ctx.translate(-s * 0.02, -s * 0.03);
  ctx.stroke();
  ctx.restore();
  ctx.restore();

  // The opening.
  ctx.save();
  arch();
  ctx.clip();
  if (awake) {
    const inner = ctx.createLinearGradient(cx, top, cx, bottom);
    inner.addColorStop(0, '#d9fff1');
    inner.addColorStop(0.35, '#77e7cf');
    inner.addColorStop(0.7, '#2f9e9e');
    inner.addColorStop(1, '#ffd58a');
    ctx.fillStyle = inner;
    ctx.fillRect(cx - doorW, top - s, doorW * 2, doorH + s * 2);

    ctx.globalCompositeOperation = 'lighter';
    for (let i = 0; i < 5; i++) {
      const rr = ((t * 0.28 + i / 5) % 1) * doorW * 0.62;
      ctx.strokeStyle = `rgba(255, 248, 210, ${0.52 * (1 - rr / (doorW * 0.62))})`;
      ctx.lineWidth = Math.max(1, s * 0.025);
      ctx.beginPath();
      ctx.ellipse(cx, cyBase, rr, rr * 0.42, Math.sin(t + i) * 0.25, 0, TAU);
      ctx.stroke();
    }
    const core = ctx.createRadialGradient(cx, cyBase, 1, cx, cyBase, doorW * 0.75);
    core.addColorStop(0, 'rgba(255, 255, 240, 0.95)');
    core.addColorStop(0.4, 'rgba(255, 221, 148, 0.5)');
    core.addColorStop(1, 'rgba(102, 239, 214, 0)');
    ctx.fillStyle = core;
    ctx.fillRect(cx - doorW, top - s, doorW * 2, doorH + s * 2);
    ctx.globalCompositeOperation = 'source-over';
  } else {
    const inner = ctx.createLinearGradient(cx, top, cx, bottom);
    inner.addColorStop(0, '#263442');
    inner.addColorStop(0.5, '#17222e');
    inner.addColorStop(1, '#0d1520');
    ctx.fillStyle = inner;
    ctx.fillRect(cx - doorW, top - s, doorW * 2, doorH + s * 2);
    // Iron bars.
    ctx.strokeStyle = 'rgba(115, 141, 150, 0.55)';
    ctx.lineWidth = Math.max(1.2, s * 0.035);
    for (let i = -1; i <= 1; i++) {
      ctx.beginPath();
      ctx.moveTo(cx + i * doorW * 0.26, top + doorW * 0.3);
      ctx.lineTo(cx + i * doorW * 0.26, bottom);
      ctx.stroke();
    }
    ctx.beginPath();
    ctx.moveTo(cx - doorW * 0.42, cyBase - s * 0.04);
    ctx.lineTo(cx + doorW * 0.42, cyBase - s * 0.04);
    ctx.stroke();
    // Old chain and lock.
    ctx.strokeStyle = 'rgba(166, 181, 177, 0.5)';
    ctx.lineWidth = Math.max(1, s * 0.028);
    ctx.beginPath();
    ctx.arc(cx - doorW * 0.18, cyBase + s * 0.02, doorW * 0.17, 0.2, Math.PI - 0.2);
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(cx + doorW * 0.18, cyBase + s * 0.02, doorW * 0.17, Math.PI + 0.2, TAU - 0.2);
    ctx.stroke();
    ctx.fillStyle = '#71848a';
    roundRect(ctx, cx - s * 0.07, cyBase + s * 0.185, s * 0.14, s * 0.12, s * 0.02);
    ctx.fill();
  }
  ctx.restore();

  // Floor glow at the threshold.
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = awake ? 'rgba(255, 206, 120, 0.24)' : 'rgba(94, 134, 148, 0.10)';
  ctx.beginPath();
  ctx.ellipse(cx, bottom - s * 0.02, doorW * (awake ? 0.72 : 0.5), s * 0.09, 0, 0, TAU);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';

  // Label.
  const label = awake ? 'EXIT' : 'SEALED';
  ctx.font = `700 ${Math.max(8, Math.round(s * 0.2))}px ui-monospace, "SF Mono", Menlo, Consolas, monospace`;
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const labelW = ctx.measureText(label).width + s * 0.24;
  const labelY = top - s * (awake ? 0.34 : 0.28);
  roundRect(ctx, cx - labelW / 2, labelY - s * 0.12, labelW, s * 0.24, s * 0.12);
  ctx.fillStyle = awake ? 'rgba(20, 36, 34, 0.86)' : 'rgba(10, 17, 25, 0.86)';
  ctx.fill();
  ctx.strokeStyle = awake ? 'rgba(255, 215, 143, 0.65)' : 'rgba(113, 140, 150, 0.35)';
  ctx.lineWidth = 1;
  ctx.stroke();
  ctx.fillStyle = awake ? THEME.amberHot : 'rgba(159, 177, 181, 0.8)';
  if (awake) {
    ctx.shadowColor = 'rgba(255, 187, 92, 0.9)';
    ctx.shadowBlur = s * 0.25;
  }
  ctx.fillText(label, cx, labelY + (awake ? 0 : s * 0.01));
  ctx.shadowBlur = 0;

  // Awake: celebratory motes climbing out of the portal.
  if (awake) {
    for (let i = 0; i < 12; i++) {
      const phase = (t * 0.35 + i / 12) % 1;
      const a = i * 2.399;
      const px = cx + Math.sin(a + t * 0.8) * doorW * 0.42 * (1 - phase * 0.4);
      const py = bottom - phase * doorH * 1.5;
      const alpha = (1 - phase) * 0.8;
      ctx.fillStyle = i % 3 === 0 ? `rgba(255, 224, 154, ${alpha})` : `rgba(126, 244, 218, ${alpha})`;
      ctx.beginPath();
      ctx.arc(px, py, Math.max(0.8, s * (0.022 + 0.018 * (1 - phase))), 0, TAU);
      ctx.fill();
    }
  }
  ctx.restore();
}

// ---------------------------------------------------------------- player

export function drawLanternGlow(ctx, view, player, t, intensity = 1) {
  const p = cellToPx(view, player.x, player.y);
  const s = view.cell;
  const pulse = 0.92 + 0.08 * Math.sin(t * 2.2);
  const radius = s * 4.9 * pulse;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  const g = ctx.createRadialGradient(p.x, p.y, s * 0.12, p.x, p.y, radius);
  g.addColorStop(0, `rgba(255, 196, 110, ${0.30 * intensity})`);
  g.addColorStop(0.18, `rgba(255, 164, 78, ${0.17 * intensity})`);
  g.addColorStop(0.5, `rgba(238, 128, 56, ${0.065 * intensity})`);
  g.addColorStop(1, 'rgba(180, 80, 30, 0)');
  ctx.fillStyle = g;
  ctx.beginPath();
  ctx.arc(p.x, p.y, radius, 0, TAU);
  ctx.fill();
  ctx.restore();
}

export function drawPlayer(ctx, view, player, t) {
  const p = cellToPx(view, player.x, player.y);
  const s = view.cell;
  const moving = player.moving ? 1 : 0;
  const bob = Math.sin(player.walkPhase) * s * 0.028 * moving + Math.sin(t * 1.7) * s * 0.008;
  const sway = Math.sin(player.walkPhase * 0.5) * s * 0.018 * moving;
  const facing = player.facing ?? 1;
  const x = p.x + sway;
  const y = p.y + bob;

  ctx.save();
  // Shadow.
  ctx.fillStyle = 'rgba(0, 0, 0, 0.4)';
  ctx.beginPath();
  ctx.ellipse(p.x, p.y + s * 0.34, s * 0.25, s * 0.085, 0, 0, TAU);
  ctx.fill();

  // Cloak.
  ctx.beginPath();
  ctx.moveTo(x - s * 0.19, y - s * 0.12);
  ctx.bezierCurveTo(x - s * 0.24, y + s * 0.06, x - s * 0.22, y + s * 0.24, x - s * 0.27, y + s * 0.36);
  ctx.quadraticCurveTo(x, y + s * 0.43, x + s * 0.27, y + s * 0.36);
  ctx.bezierCurveTo(x + s * 0.22, y + s * 0.22, x + s * 0.24, y + s * 0.04, x + s * 0.19, y - s * 0.12);
  ctx.closePath();
  const cloak = ctx.createLinearGradient(x - s * 0.25, y - s * 0.3, x + s * 0.22, y + s * 0.4);
  cloak.addColorStop(0, '#303a66');
  cloak.addColorStop(0.55, '#1c2447');
  cloak.addColorStop(1, '#0d1428');
  ctx.fillStyle = cloak;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 188, 111, 0.28)';
  ctx.lineWidth = Math.max(0.8, s * 0.022);
  ctx.stroke();

  // Belt.
  ctx.strokeStyle = 'rgba(222, 154, 82, 0.8)';
  ctx.lineWidth = Math.max(1, s * 0.035);
  ctx.beginPath();
  ctx.moveTo(x - s * 0.17, y + s * 0.14);
  ctx.quadraticCurveTo(x, y + s * 0.18, x + s * 0.17, y + s * 0.14);
  ctx.stroke();
  ctx.fillStyle = 'rgba(255, 205, 128, 0.9)';
  ctx.beginPath();
  ctx.arc(x, y + s * 0.16, Math.max(1, s * 0.03), 0, TAU);
  ctx.fill();

  // Hood.
  ctx.beginPath();
  ctx.moveTo(x - s * 0.21, y - s * 0.1);
  ctx.bezierCurveTo(x - s * 0.22, y - s * 0.32, x - s * 0.13, y - s * 0.46, x - s * 0.015, y - s * 0.49);
  ctx.bezierCurveTo(x + s * 0.13, y - s * 0.46, x + s * 0.22, y - s * 0.31, x + s * 0.21, y - s * 0.1);
  ctx.quadraticCurveTo(x + s * 0.12, y - s * 0.02, x, y - s * 0.04);
  ctx.quadraticCurveTo(x - s * 0.12, y - s * 0.02, x - s * 0.21, y - s * 0.1);
  ctx.closePath();
  const hood = ctx.createLinearGradient(x - s * 0.2, y - s * 0.45, x + s * 0.2, y - s * 0.05);
  hood.addColorStop(0, '#3d4775');
  hood.addColorStop(0.7, '#252e52');
  hood.addColorStop(1, '#171d38');
  ctx.fillStyle = hood;
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 195, 116, 0.5)';
  ctx.lineWidth = Math.max(1, s * 0.028);
  ctx.stroke();

  // Bright hood rim on the lamp side.
  ctx.strokeStyle = 'rgba(255, 218, 152, 0.9)';
  ctx.lineWidth = Math.max(1, s * 0.033);
  ctx.beginPath();
  ctx.moveTo(x + facing * s * 0.02, y - s * 0.455);
  ctx.bezierCurveTo(x + facing * s * 0.14, y - s * 0.43, x + facing * s * 0.21, y - s * 0.29, x + facing * s * 0.2, y - s * 0.12);
  ctx.stroke();

  // Face shadow, with two small ember eyes.
  ctx.fillStyle = 'rgba(5, 8, 18, 0.92)';
  ctx.beginPath();
  ctx.ellipse(x + facing * s * 0.02, y - s * 0.23, s * 0.095, s * 0.125, 0, 0, TAU);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 205, 129, 0.9)';
  for (const dx of [-0.035, 0.045]) {
    ctx.beginPath();
    ctx.arc(x + facing * s * 0.02 + dx * s, y - s * 0.245, Math.max(0.6, s * 0.014), 0, TAU);
    ctx.fill();
  }

  // Arm and swinging lantern.
  const swing = Math.sin(t * 2.4) * 0.16 + moving * Math.sin(player.walkPhase) * 0.05;
  const handX = x + facing * s * 0.235;
  const handY = y + s * 0.015;
  ctx.strokeStyle = '#242d52';
  ctx.lineWidth = Math.max(1.5, s * 0.075);
  ctx.lineCap = 'round';
  ctx.beginPath();
  ctx.moveTo(x + facing * s * 0.15, y - s * 0.03);
  ctx.lineTo(handX, handY);
  ctx.stroke();
  ctx.strokeStyle = 'rgba(255, 193, 112, 0.32)';
  ctx.lineWidth = Math.max(0.7, s * 0.02);
  ctx.stroke();

  ctx.save();
  ctx.translate(handX, handY);
  ctx.rotate(swing);
  const chain = s * 0.1;
  ctx.strokeStyle = 'rgba(214, 171, 101, 0.85)';
  ctx.lineWidth = Math.max(0.8, s * 0.02);
  ctx.beginPath();
  ctx.moveTo(0, 0);
  ctx.lineTo(0, chain);
  ctx.stroke();

  const lx = 0;
  const ly = chain + s * 0.07;
  const lampGlow = ctx.createRadialGradient(lx, ly, 0, lx, ly, s * 0.32);
  lampGlow.addColorStop(0, 'rgba(255, 241, 194, 0.75)');
  lampGlow.addColorStop(0.35, 'rgba(255, 186, 84, 0.32)');
  lampGlow.addColorStop(1, 'rgba(255, 140, 50, 0)');
  ctx.globalCompositeOperation = 'lighter';
  ctx.fillStyle = lampGlow;
  ctx.beginPath();
  ctx.arc(lx, ly, s * 0.32, 0, TAU);
  ctx.fill();
  ctx.globalCompositeOperation = 'source-over';

  // Lantern frame.
  ctx.fillStyle = '#3b2b1f';
  roundRect(ctx, lx - s * 0.075, ly - s * 0.095, s * 0.15, s * 0.18, s * 0.025);
  ctx.fill();
  ctx.strokeStyle = 'rgba(245, 192, 106, 0.95)';
  ctx.lineWidth = Math.max(0.8, s * 0.018);
  ctx.stroke();
  const glass = ctx.createLinearGradient(lx, ly - s * 0.07, lx, ly + s * 0.07);
  glass.addColorStop(0, '#fff6d2');
  glass.addColorStop(0.55, '#ffc96b');
  glass.addColorStop(1, '#e8762d');
  ctx.fillStyle = glass;
  roundRect(ctx, lx - s * 0.048, ly - s * 0.063, s * 0.096, s * 0.116, s * 0.018);
  ctx.fill();
  ctx.fillStyle = 'rgba(255, 255, 235, 0.95)';
  ctx.beginPath();
  ctx.arc(lx, ly - s * 0.005, Math.max(0.9, s * 0.024), 0, TAU);
  ctx.fill();
  ctx.strokeStyle = 'rgba(255, 221, 152, 0.8)';
  ctx.beginPath();
  ctx.moveTo(lx, ly + s * 0.067);
  ctx.lineTo(lx, ly + s * 0.095);
  ctx.stroke();
  ctx.restore();

  // Feet, scuffing with the walk.
  const stride = Math.sin(player.walkPhase) * s * 0.055 * moving;
  ctx.fillStyle = '#11182c';
  ctx.beginPath();
  ctx.ellipse(x - s * 0.09 + stride, y + s * 0.39, s * 0.07, s * 0.035, 0, 0, TAU);
  ctx.fill();
  ctx.beginPath();
  ctx.ellipse(x + s * 0.09 - stride, y + s * 0.39, s * 0.07, s * 0.035, 0, 0, TAU);
  ctx.fill();

  ctx.restore();
}

// ---------------------------------------------------------------- particles

export function createParticleField() {
  return [];
}

export function spawnBurst(field, cellX, cellY, color, count = 14, opts = {}) {
  const spread = opts.spread ?? 1;
  for (let i = 0; i < count; i++) {
    const a = (i / count) * TAU + (opts.phase ?? 0);
    const speed = (0.7 + ((i * 37) % 11) / 11) * (opts.speed ?? 1.5) * spread;
    field.push({
      x: cellX + 0.5,
      y: cellY + 0.5,
      vx: Math.cos(a) * speed * 0.4,
      vy: Math.sin(a) * speed * 0.4 - 0.35,
      life: 0,
      maxLife: 0.55 + ((i * 17) % 9) / 12,
      size: opts.size ?? 0.035,
      color,
      gravity: opts.gravity ?? 0.35,
      drag: 0.94,
    });
  }
}

export function spawnDust(field, cellX, cellY) {
  for (let i = 0; i < 3; i++) {
    field.push({
      x: cellX + 0.5 + (i - 1) * 0.05,
      y: cellY + 0.62,
      vx: (i - 1) * 0.18,
      vy: -0.12,
      life: 0,
      maxLife: 0.5 + i * 0.1,
      size: 0.022,
      color: 'rgba(196, 174, 138, 0.5)',
      gravity: -0.05,
      drag: 0.9,
    });
  }
}

export function updateParticles(field, dt) {
  for (let i = field.length - 1; i >= 0; i--) {
    const p = field[i];
    p.life += dt;
    if (p.life >= p.maxLife) {
      field.splice(i, 1);
      continue;
    }
    p.x += p.vx * dt;
    p.y += p.vy * dt;
    p.vy += p.gravity * dt;
    p.vx *= Math.pow(p.drag, dt * 60);
    p.vy *= Math.pow(p.drag, dt * 60);
  }
}

export function drawParticles(ctx, view, field) {
  if (!field || !field.length) return;
  const s = view.cell;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (const p of field) {
    const a = 1 - p.life / p.maxLife;
    const px = view.ox + p.x * s;
    const py = view.oy + p.y * s;
    ctx.fillStyle = p.color.replace(/[\d.]+\)$/, `${(a * 0.85).toFixed(2)})`);
    ctx.beginPath();
    ctx.arc(px, py, Math.max(0.6, p.size * s * a + 0.5), 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- minimap

export function drawMinimap(canvas, game, t = 0) {
  const ctx = canvas.getContext('2d');
  const dpr = Math.min(2.5, window.devicePixelRatio || 1);
  const cssW = canvas.clientWidth || 190;
  const cssH = canvas.clientHeight || 132;
  const bw = Math.round(cssW * dpr);
  const bh = Math.round(cssH * dpr);
  if (canvas.width !== bw || canvas.height !== bh) {
    canvas.width = bw;
    canvas.height = bh;
  }
  ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  const W = cssW;
  const H = cssH;
  ctx.clearRect(0, 0, W, H);

  const pad = 5;
  const m = game.maze;
  const cell = Math.min((W - pad * 2) / m.width, (H - pad * 2) / m.height);
  const ox = (W - cell * m.width) / 2;
  const oy = (H - cell * m.height) / 2;

  ctx.fillStyle = 'rgba(4, 9, 18, 0.9)';
  ctx.fillRect(0, 0, W, H);

  // Explored floor.
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; x++) {
      if (!game.explored[idx(m, x, y)]) continue;
      const warm = 0.5 + 0.5 * hash2(x, y, 31);
      ctx.fillStyle = `rgba(${Math.round(54 + warm * 20)}, ${Math.round(66 + warm * 16)}, ${Math.round(72 + warm * 10)}, 0.88)`;
      ctx.fillRect(ox + x * cell, oy + y * cell, cell + 0.35, cell + 0.35);
    }
  }

  // Trail.
  if (game.visited) {
    ctx.fillStyle = 'rgba(255, 190, 108, 0.62)';
    for (let y = 0; y < m.height; y++) {
      for (let x = 0; x < m.width; x++) {
        if (!game.visited[idx(m, x, y)]) continue;
        ctx.beginPath();
        ctx.arc(ox + (x + 0.5) * cell, oy + (y + 0.5) * cell, Math.max(0.6, cell * 0.11), 0, TAU);
        ctx.fill();
      }
    }
  }

  // Walls: faint everywhere, lighter around explored cells.
  ctx.save();
  ctx.lineCap = 'round';
  for (let y = 0; y < m.height; y++) {
    for (let x = 0; x < m.width; x++) {
      const i = idx(m, x, y);
      const wall = m.walls[i];
      const near = game.explored[i] === 1 || (x > 0 && game.explored[i - 1] === 1) || (y > 0 && game.explored[i - m.width] === 1);
      ctx.strokeStyle = near ? 'rgba(143, 184, 176, 0.55)' : 'rgba(103, 144, 158, 0.16)';
      ctx.lineWidth = Math.max(0.5, cell * (near ? 0.14 : 0.1));
      if (wall & 1) {
        ctx.beginPath();
        ctx.moveTo(ox + x * cell, oy + y * cell);
        ctx.lineTo(ox + (x + 1) * cell, oy + y * cell);
        ctx.stroke();
      }
      if (wall & 8) {
        ctx.beginPath();
        ctx.moveTo(ox + x * cell, oy + y * cell);
        ctx.lineTo(ox + x * cell, oy + (y + 1) * cell);
        ctx.stroke();
      }
      if (x === m.width - 1 && wall & 2) {
        ctx.beginPath();
        ctx.moveTo(ox + (x + 1) * cell, oy + y * cell);
        ctx.lineTo(ox + (x + 1) * cell, oy + (y + 1) * cell);
        ctx.stroke();
      }
      if (y === m.height - 1 && wall & 4) {
        ctx.beginPath();
        ctx.moveTo(ox + x * cell, oy + (y + 1) * cell);
        ctx.lineTo(ox + (x + 1) * cell, oy + (y + 1) * cell);
        ctx.stroke();
      }
    }
  }
  ctx.restore();

  // Exit.
  const ex = ox + (game.exit.x + 0.5) * cell;
  const ey = oy + (game.exit.y + 0.5) * cell;
  ctx.save();
  ctx.shadowColor = game.portalUnlocked ? 'rgba(255, 207, 120, 0.9)' : 'rgba(120, 150, 160, 0.5)';
  ctx.shadowBlur = game.portalUnlocked ? 6 : 2;
  ctx.fillStyle = game.portalUnlocked ? '#ffd27e' : '#7b9096';
  ctx.beginPath();
  ctx.arc(ex, ey, Math.max(1.8, cell * 0.28), 0, TAU);
  ctx.fill();
  ctx.restore();
  ctx.strokeStyle = game.portalUnlocked ? '#fff2c7' : '#aebfc1';
  ctx.lineWidth = 0.8;
  ctx.beginPath();
  ctx.arc(ex, ey, Math.max(2.4, cell * 0.42), 0, TAU);
  ctx.stroke();

  // Shards still waiting.
  for (const shard of game.shards) {
    if (shard.taken) continue;
    const sx = ox + (shard.x + 0.5) * cell;
    const sy = oy + (shard.y + 0.5) * cell;
    ctx.fillStyle = '#ffb454';
    ctx.beginPath();
    ctx.moveTo(sx, sy - cell * 0.32);
    ctx.lineTo(sx + cell * 0.24, sy);
    ctx.lineTo(sx, sy + cell * 0.32);
    ctx.lineTo(sx - cell * 0.24, sy);
    ctx.closePath();
    ctx.fill();
  }

  // Player.
  if (game.player) {
    const px = ox + (game.player.x + 0.5) * cell;
    const py = oy + (game.player.y + 0.5) * cell;
    const aura = ctx.createRadialGradient(px, py, 0, px, py, Math.max(4, cell * 1.5));
    aura.addColorStop(0, 'rgba(255, 210, 144, 0.55)');
    aura.addColorStop(1, 'rgba(255, 170, 80, 0)');
    ctx.fillStyle = aura;
    ctx.beginPath();
    ctx.arc(px, py, Math.max(4, cell * 1.5), 0, TAU);
    ctx.fill();
    ctx.fillStyle = '#fff4d8';
    ctx.beginPath();
    ctx.arc(px, py, Math.max(1.6, cell * 0.24), 0, TAU);
    ctx.fill();
  }

  // Frame.
  ctx.strokeStyle = 'rgba(255, 189, 105, 0.22)';
  ctx.lineWidth = 1;
  ctx.strokeRect(0.5, 0.5, W - 1, H - 1);
}

/** Alias kept explicit: the HUD's minimap is this helper. */
export function drawHudMinimap(canvas, game, t = 0) {
  drawMinimap(canvas, game, t);
}

// ---------------------------------------------------------------- ambience

function drawVignette(ctx, view) {
  const { width, height } = view;
  const g = ctx.createRadialGradient(width / 2, height * 0.48, Math.min(width, height) * 0.3, width / 2, height * 0.48, Math.max(width, height) * 0.76);
  g.addColorStop(0, 'rgba(2, 4, 12, 0)');
  g.addColorStop(0.72, 'rgba(2, 4, 12, 0.24)');
  g.addColorStop(1, 'rgba(1, 2, 8, 0.68)');
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, width, height);
  const top = ctx.createLinearGradient(0, 0, 0, height * 0.18);
  top.addColorStop(0, 'rgba(2, 4, 12, 0.55)');
  top.addColorStop(1, 'rgba(2, 4, 12, 0)');
  ctx.fillStyle = top;
  ctx.fillRect(0, 0, width, height * 0.18);
  const bottom = ctx.createLinearGradient(0, height * 0.84, 0, height);
  bottom.addColorStop(0, 'rgba(2, 4, 12, 0)');
  bottom.addColorStop(1, 'rgba(2, 4, 12, 0.5)');
  ctx.fillStyle = bottom;
  ctx.fillRect(0, height * 0.84, width, height * 0.16);
}

function drawEmbers(ctx, view, t) {
  const { width, height } = view;
  const count = 26;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < count; i++) {
    const speed = 0.008 + hash2(i, 1, 5) * 0.014;
    const drift = Math.sin(t * 0.25 + i * 1.7) * (10 + hash2(i, 2, 5) * 24);
    const x = hash2(i, 3, 5) * width + drift;
    const y = height - (((hash2(i, 4, 5) + t * speed) % 1) * height * 1.05);
    const a = 0.12 + 0.3 * (0.5 + 0.5 * Math.sin(t * 0.8 + i));
    const r = 0.7 + hash2(i, 5, 5) * 1.5;
    ctx.fillStyle = i % 4 === 0 ? `rgba(255, 214, 142, ${a})` : `rgba(255, 150, 74, ${a * 0.7})`;
    ctx.beginPath();
    ctx.arc(x, y, r, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

/** Falling ember confetti for the win screen. Frozen time stays stable. */
export function drawWinEmbers(ctx, view, t) {
  const { width, height } = view;
  ctx.save();
  ctx.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 72; i++) {
    const speed = 14 + hash2(i, 7, 9) * 40;
    const baseY = (hash2(i, 8, 9) * height + t * speed) % (height + 60) - 30;
    const x = hash2(i, 9, 9) * width + Math.sin(t * 1.1 + i * 2.3) * 30;
    const a = 0.3 + 0.6 * hash2(i, 10, 9);
    const size = 1.1 + hash2(i, 11, 9) * 3;
    const colors = ['rgba(255, 197, 108,', 'rgba(255, 126, 62,', 'rgba(255, 232, 174,'];
    ctx.fillStyle = `${colors[i % 3]}${a.toFixed(2)})`;
    ctx.beginPath();
    ctx.arc(x, baseY, size, 0, TAU);
    ctx.fill();
  }
  ctx.restore();
}

// ---------------------------------------------------------------- scene

/**
 * One complete frame.
 * `state` is a game object: maze, explored, visited, player, exit, shards,
 * portalUnlocked. `options.dim` fades the maze for the title backdrop.
 */
export function drawScene(ctx, view, game, t, options = {}) {
  ctx.save();
  ctx.setTransform(view.dpr, 0, 0, view.dpr, 0, 0);
  drawBackground(ctx, view, game, t);

  ctx.save();
  if (options.dim) ctx.globalAlpha = options.dim;
  drawMaze(ctx, view, game, t);
  drawShards(ctx, view, game, t);
  drawPortal(ctx, view, game, t);
  if (game.player && options.showPlayer !== false) {
    drawLanternGlow(ctx, view, game.player, t, options.lanternIntensity ?? 1);
    drawPlayer(ctx, view, game.player, t);
  }
  drawParticles(ctx, view, game.particles);
  ctx.restore();

  drawVignette(ctx, view);
  drawEmbers(ctx, view, t);
  if (options.winEmbers) drawWinEmbers(ctx, view, t);
  ctx.restore();
}

/** A short hint for the current visible objective, used by the HUD. */
export function objectiveText(game) {
  if (game.portalUnlocked) {
    return { title: 'The gate is awake', body: 'Reach the glowing portal' };
  }
  const left = game.shards.filter((s) => !s.taken).length;
  return {
    title: left === 0 ? 'The gate is waking' : `${left} ember shard${left === 1 ? '' : 's'} remain`,
    body: left === 0 ? 'Find the portal' : 'Search the dead ends for shards',
  };
}

// Re-exported for main.js convenience without another import.
export { openNeighbors };
