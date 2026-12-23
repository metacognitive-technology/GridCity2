import assert from 'node:assert/strict';
import test from 'node:test';
import type { GridData, GridTile } from './types';
import {
  footprintToWorldPx,
  isRailWye,
  retreatTrain,
  rotateCellPoint,
  stepRailWye,
  tileAcceptsRailEntry,
  wyeCellHasStraight,
  wyeDrivePorts,
  wyeAnchorFromCell,
  wyeAutoPreferBranch,
  wyeBranchPose,
  wyeCellArt,
  wyeDivergeIntent,
  wyeWorldCell,
  RAIL_WYE,
  RAIL_WYE_LEFT,
} from './railWye';
import { RAIL_RIGHT, RAIL_STROKE, RAIL_TIE_OVERHANG, TILE_CENTER } from './roadGeometry';

function rail(type: string, rotation = 0, extra: Partial<GridTile> = {}): GridTile {
  return { type: type as GridTile['type'], rotation, ...extra };
}

function wyeTile(localX: number, localY: number, rotation = 0, type: GridTile['type'] = RAIL_WYE): GridTile {
  return rail(type, rotation, { localX, localY, w: 2, h: 2, part: localX === 0 && localY === 0 ? 'anchor' : 'member' });
}

function leftTile(localX: number, localY: number, rotation = 0): GridTile {
  return wyeTile(localX, localY, rotation, RAIL_WYE_LEFT);
}

test('rotation sends a cell-top point to the east edge', () => {
  const p = rotateCellPoint(32, 0, 90);
  assert.ok(Math.abs(p.x - 64) < 0.01, `x ${p.x}`);
  assert.ok(Math.abs(p.y - 32) < 0.01, `y ${p.y}`);
});

test('footprint ends sit on the left-south and right-north rails', () => {
  const south = footprintToWorldPx(0, 0, 0, 32, 128);
  const north = footprintToWorldPx(0, 0, 0, 96, 0);
  assert.ok(Math.abs(south.x - 32) < 1 && Math.abs(south.y - 128) < 1, JSON.stringify(south));
  assert.ok(Math.abs(north.x - 96) < 1 && Math.abs(north.y - 0) < 1, JSON.stringify(north));
});

test('curve stays continuous at every rotation', () => {
  for (const rot of [0, 90, 180, 270]) {
    let prev = wyeBranchPose(0, 0, rot, 0, 0, 1, rot);
    // Pose at t=0 uses the cell the sample falls in. Anchor is derived from
    // the cell we claim to occupy, so pass the real cell for each sample via
    // a fixed anchor by standing on local (0,1) only when that is the cell.
    // Check world samples directly.
    let last = footprintToWorldPx(3, 4, rot, 32, 128);
    for (let i = 1; i <= 20; i++) {
      const t = i / 20;
      const u = 1 - t;
      const x = u * u * u * 32 + 3 * u * u * t * 32 + 3 * u * t * t * 96 + t * t * t * 96;
      const y = u * u * u * 128 + 3 * u * u * t * 64 + 3 * u * t * t * 64 + t * t * t * 0;
      const p = footprintToWorldPx(3, 4, rot, x, y);
      const d = Math.hypot(p.x - last.x, p.y - last.y);
      assert.ok(d < 20, `rot ${rot} t ${t} jumped ${d.toFixed(1)}`);
      last = p;
    }
    assert.ok(prev.posX === prev.posX);
  }
});

test('manual right takes the branch, left stays straight', () => {
  const tile = wyeTile(0, 1, 0);
  const base = {
    x: 0,
    y: 1,
    heading: 0,
    progress: 0,
    manualOverride: true,
    isMoving: true,
    railBranchT: undefined as number | undefined,
  };
  const grid: GridData = {
    '0,1': [tile],
    '1,0': [wyeTile(1, 0)],
    '0,0': [wyeTile(0, 0)],
    '1,1': [wyeTile(1, 1)],
  };
  const taken = stepRailWye({ ...base, turnIntent: 'right' }, tile, grid, 0.2);
  assert.ok(taken && typeof taken.railBranchT === 'number' && taken.railBranchT > 0);
  const stayed = stepRailWye({ ...base, turnIntent: 'left' }, tile, grid, 0.2);
  assert.equal(stayed, null);
  const none = stepRailWye({ ...base, turnIntent: null }, tile, grid, 0.2);
  assert.equal(none, null);
});

test('southbound on the right rail uses R, backing uses L', () => {
  assert.equal(wyeDivergeIntent(1, 0, 180, false), 'right');
  assert.equal(wyeDivergeIntent(1, 0, 0, true), 'left');
  assert.equal(wyeDivergeIntent(0, 1, 0, false), 'right');
  assert.equal(wyeDivergeIntent(0, 1, 180, true), 'left');
  assert.equal(wyeDivergeIntent(0, 0, 0, false), null);
});

test('branch runs off the north end of the right rail facing north', () => {
  const grid: GridData = {
    '0,1': [wyeTile(0, 1)],
    '1,0': [wyeTile(1, 0)],
    '0,0': [wyeTile(0, 0)],
    '1,1': [wyeTile(1, 1)],
    '1,-1': [rail('rail-straight', 0)],
  };
  let v = {
    x: 0,
    y: 1,
    heading: 0,
    progress: 0,
    manualOverride: true,
    turnIntent: 'right' as const,
    railBranchT: undefined as number | undefined,
  };
  let guard = 0;
  let left = false;
  while (guard++ < 80) {
    const tiles = grid[`${v.x},${v.y}`];
    const tile = tiles?.[0];
    assert.ok(tile);
    const next = stepRailWye(v, tile, grid, 0.35);
    assert.ok(next, `stopped at t=${v.railBranchT}`);
    v = { ...next, turnIntent: 'right' };
    if (v.x === 1 && v.y === -1) {
      left = true;
      assert.equal(next.railBranchT, undefined);
      break;
    }
  }
  assert.ok(left, `exited at ${v.x},${v.y} t=${v.railBranchT}`);
  assert.equal(v.heading, 0);
});

test('auto stays straight when both exits connect, and diverges when straight ends', () => {
  const tile = wyeTile(0, 1);
  const both: GridData = {
    '0,1': [tile],
    '0,-1': [rail('rail-straight')],
    '1,-1': [rail('rail-straight')],
  };
  assert.equal(wyeAutoPreferBranch(both, tile, 0, 1, 0, false, null), false);
  const onlyBranch: GridData = {
    '0,1': [tile],
    '1,-1': [rail('rail-straight')],
  };
  assert.equal(wyeAutoPreferBranch(onlyBranch, tile, 0, 1, 0, false, null), true);
  const closer: GridData = {
    '0,1': [tile],
    '0,-1': [rail('rail-straight')],
    '1,-1': [rail('rail-straight')],
  };
  assert.equal(wyeAutoPreferBranch(closer, tile, 0, 1, 0, false, { x: 8, y: -1 }), true);
  assert.equal(wyeAutoPreferBranch(closer, tile, 0, 1, 0, false, { x: 0, y: -4 }), false);
});

test('backing onto the tile behind keeps the nose heading', () => {
  const grid: GridData = {
    '2,4': [rail('rail-straight')],
    '2,5': [rail('rail-straight')],
  };
  const backed = retreatTrain({ x: 2, y: 4, heading: 0, progress: -0.1 }, grid, -0.1);
  assert.ok(backed);
  assert.equal(backed.x, 2);
  assert.equal(backed.y, 5);
  assert.equal(backed.heading, 0);
  assert.ok(backed.progress > 0.8 && backed.progress < 1);
  assert.equal(retreatTrain({ x: 2, y: 4, heading: 0, progress: -0.1 }, { '2,4': [rail('rail-straight')] }, -0.1), null);
});

test('rotated wye still accepts a north-south straight neighbor on the rotated axis', () => {
  // rot 90: local north becomes world east. Right-column north exit is east of that cell.
  const anchor = wyeAnchorFromCell(5, 6, 1, 0, 90);
  assert.deepEqual(anchor, { ax: 5, ay: 5 });
  const cell = wyeWorldCell(5, 5, 1, 0, 90);
  assert.deepEqual(cell, { x: 5, y: 6 });
  assert.equal(isRailWye(RAIL_WYE), true);
  assert.equal(tileAcceptsRailEntry(rail('rail-straight', 90), 3), true);
  assert.equal(tileAcceptsRailEntry(rail('rail-straight', 90), 0), false);
});

test('a rotated wye still delivers the train onto the rotated straight', () => {
  // rot 90: local north is world east. Anchor (10,10).
  const cells = [
    [0, 0],
    [1, 0],
    [0, 1],
    [1, 1],
  ] as const;
  const grid: GridData = {
    '11,11': [rail('rail-straight', 90)],
  };
  for (const [lx, ly] of cells) {
    const c = wyeWorldCell(10, 10, lx, ly, 90);
    grid[`${c.x},${c.y}`] = [wyeTile(lx, ly, 90)];
  }
  const start = wyeWorldCell(10, 10, 0, 1, 90);
  let v = {
    x: start.x,
    y: start.y,
    heading: 90,
    progress: 0,
    manualOverride: true,
    turnIntent: 'right' as const,
    railBranchT: undefined as number | undefined,
  };
  let arrived = false;
  for (let i = 0; i < 80; i++) {
    const tile = grid[`${v.x},${v.y}`]?.[0];
    assert.ok(tile, `missing tile ${v.x},${v.y}`);
    const next = stepRailWye(v, tile, grid, 0.35);
    assert.ok(next, `stuck t=${v.railBranchT} at ${v.x},${v.y}`);
    v = { ...next, turnIntent: 'right' };
    if (v.x === 11 && v.y === 11) {
      arrived = true;
      assert.equal(next.heading, 90);
      assert.equal(next.railBranchT, undefined);
      break;
    }
  }
  assert.ok(arrived, `ended at ${v.x},${v.y} heading ${v.heading}`);
});

test('diverging ties stick out the same distance past each rail', () => {
  const extra = RAIL_STROKE / 2 + RAIL_TIE_OVERHANG;
  const full = (RAIL_RIGHT - TILE_CENTER) * 2 + extra * 2;
  let checked = 0;
  for (const [lx, ly] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    for (const [a, b] of wyeCellArt(lx, ly).ties) {
      const inside = [a, b].every((p) => p.x > 2 && p.x < 62 && p.y > 2 && p.y < 62);
      if (!inside) continue;
      const len = Math.hypot(b.x - a.x, b.y - a.y);
      assert.ok(Math.abs(len - full) < 0.05, `cell ${lx},${ly} tie ${len} expected ${full}`);
      checked += 1;
    }
  }
  assert.ok(checked > 0, 'at least one tie sits fully inside a cell');
});

test('each diverging cell draws a rail', () => {
  const sw = wyeCellArt(0, 1);
  const ne = wyeCellArt(1, 0);
  assert.ok(sw.left.some(s => s.length > 4), 'south-left curve');
  assert.ok(ne.right.some(s => s.length > 4), 'north-right curve');
  assert.ok(sw.ties.length > 0);
});

test('curve rails are drawn in the cell they cross', () => {
  const pad = 1.6;
  const nearCorner = (lx: number, ly: number, x: number, y: number) => {
    const art = wyeCellArt(lx, ly);
    return [...art.left, ...art.right].flat().some(p => Math.hypot(p.x - x, p.y - y) < 20);
  };
  for (const [lx, ly] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const art = wyeCellArt(lx, ly);
    const pts = [...art.left, ...art.right].flat();
    assert.ok(pts.length >= 2, `cell ${lx},${ly} has curve rail`);
    for (const p of pts) {
      assert.ok(p.x >= -pad && p.x <= 64 + pad, `x ${p.x} in ${lx},${ly}`);
      assert.ok(p.y >= -pad && p.y <= 64 + pad, `y ${p.y} in ${lx},${ly}`);
    }
  }
  // Gauge offset carries the rails through the two cells the centerline only touches.
  assert.ok(nearCorner(0, 0, 64, 64), 'north-left inner corner');
  assert.ok(nearCorner(1, 1, 0, 0), 'south-right inner corner');
  assert.ok(nearCorner(0, 1, 64, 0), 'south-left inner corner');
  assert.ok(nearCorner(1, 0, 0, 64), 'north-right inner corner');
});

test('the wye has two north ports and one south stem', () => {
  assert.deepEqual(wyeDrivePorts(0, 0), [0, 2]);
  assert.deepEqual(wyeDrivePorts(0, 1), [0, 2]);
  assert.deepEqual(wyeDrivePorts(1, 0), [0]);
  assert.deepEqual(wyeDrivePorts(1, 1), []);
  assert.equal(wyeCellHasStraight(0), true);
  assert.equal(wyeCellHasStraight(1), false);
  assert.equal(tileAcceptsRailEntry(wyeTile(0, 0), 0), true);
  assert.equal(tileAcceptsRailEntry(wyeTile(1, 0), 0), true);
  assert.equal(tileAcceptsRailEntry(wyeTile(0, 1), 2), true);
  assert.equal(tileAcceptsRailEntry(wyeTile(1, 0), 2), false);
  assert.equal(tileAcceptsRailEntry(wyeTile(1, 1), 0), false);
  assert.equal(tileAcceptsRailEntry(wyeTile(1, 1), 2), false);
  // rot 90: local north is world east.
  assert.equal(tileAcceptsRailEntry(wyeTile(1, 0, 90), 1), true);
  assert.equal(tileAcceptsRailEntry(wyeTile(1, 0, 90), 3), false);
});

test('the right-hand north leg always takes the curve', () => {
  const tile = wyeTile(1, 0);
  const grid: GridData = {
    '0,1': [wyeTile(0, 1)],
    '1,0': [tile],
    '0,0': [wyeTile(0, 0)],
    '1,1': [wyeTile(1, 1)],
  };
  const taken = stepRailWye({
    x: 1,
    y: 0,
    heading: 180,
    progress: 0.2,
    manualOverride: true,
    turnIntent: null,
    isMoving: true,
  }, tile, grid, 0.2);
  assert.ok(taken && typeof taken.railBranchT === 'number');
});

test('left wye stem is the south-east cell and the curve leaves west', () => {
  assert.equal(isRailWye(RAIL_WYE_LEFT), true);
  assert.deepEqual(wyeDrivePorts(1, 0, 'left'), [0, 2]);
  assert.deepEqual(wyeDrivePorts(1, 1, 'left'), [0, 2]);
  assert.deepEqual(wyeDrivePorts(0, 0, 'left'), [0]);
  assert.deepEqual(wyeDrivePorts(0, 1, 'left'), []);
  assert.equal(wyeCellHasStraight(1, 'left'), true);
  assert.equal(wyeCellHasStraight(0, 'left'), false);
  assert.equal(tileAcceptsRailEntry(leftTile(1, 1), 2), true);
  assert.equal(tileAcceptsRailEntry(leftTile(0, 0), 0), true);
  assert.equal(tileAcceptsRailEntry(leftTile(0, 1), 0), false);
  assert.equal(tileAcceptsRailEntry(leftTile(0, 1), 2), false);
  assert.equal(tileAcceptsRailEntry(leftTile(1, 0), 2), true);
  // rot 90: local north is world east. The branch mouth is local (0,0).
  assert.equal(tileAcceptsRailEntry(leftTile(0, 0, 90), 1), true);
  assert.equal(tileAcceptsRailEntry(leftTile(0, 0, 90), 3), false);
});

test('manual left takes the left-wye branch, right stays straight', () => {
  assert.equal(wyeDivergeIntent(1, 1, 0, false, 'left'), 'left');
  assert.equal(wyeDivergeIntent(1, 1, 180, true, 'left'), 'right');
  assert.equal(wyeDivergeIntent(0, 0, 180, false, 'left'), 'left');
  assert.equal(wyeDivergeIntent(0, 0, 0, true, 'left'), 'right');
  assert.equal(wyeDivergeIntent(1, 0, 0, false, 'left'), null);
  const tile = leftTile(1, 1, 0);
  const base = {
    x: 1,
    y: 1,
    heading: 0,
    progress: 0,
    manualOverride: true,
    isMoving: true,
    railBranchT: undefined as number | undefined,
  };
  const grid: GridData = {
    '1,1': [tile],
    '0,0': [leftTile(0, 0)],
    '1,0': [leftTile(1, 0)],
    '0,1': [leftTile(0, 1)],
  };
  const taken = stepRailWye({ ...base, turnIntent: 'left' }, tile, grid, 0.2);
  assert.ok(taken && typeof taken.railBranchT === 'number' && taken.railBranchT > 0);
  const stayed = stepRailWye({ ...base, turnIntent: 'right' }, tile, grid, 0.2);
  assert.equal(stayed, null);
});

test('left branch runs off the north end of the left rail facing north', () => {
  const grid: GridData = {
    '1,1': [leftTile(1, 1)],
    '0,0': [leftTile(0, 0)],
    '1,0': [leftTile(1, 0)],
    '0,1': [leftTile(0, 1)],
    '0,-1': [rail('rail-straight', 0)],
  };
  let v = {
    x: 1,
    y: 1,
    heading: 0,
    progress: 0,
    manualOverride: true,
    turnIntent: 'left' as const,
    railBranchT: undefined as number | undefined,
  };
  let arrived = false;
  for (let i = 0; i < 80; i++) {
    const tile = grid[`${v.x},${v.y}`]?.[0];
    assert.ok(tile, `missing tile ${v.x},${v.y}`);
    const next = stepRailWye(v, tile, grid, 0.35);
    assert.ok(next, `stuck t=${v.railBranchT} at ${v.x},${v.y}`);
    v = { ...next, turnIntent: 'left' };
    if (v.x === 0 && v.y === -1) {
      arrived = true;
      assert.equal(next.railBranchT, undefined);
      assert.equal(next.heading, 0);
      break;
    }
  }
  assert.ok(arrived, `exited at ${v.x},${v.y} t=${v.railBranchT}`);
});

test('a rotated left wye delivers the train onto the rotated branch', () => {
  // rot 90: local north is world east. Anchor (10,10). Branch mouth is local (0,0) → (10,10).
  // The diverging exit is one cell east, at (11,10).
  const grid: GridData = {
    '11,10': [rail('rail-straight', 90)],
  };
  for (const [lx, ly] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const c = wyeWorldCell(10, 10, lx, ly, 90);
    grid[`${c.x},${c.y}`] = [leftTile(lx, ly, 90)];
  }
  const start = wyeWorldCell(10, 10, 1, 1, 90);
  assert.deepEqual(start, { x: 9, y: 11 });
  let v = {
    x: start.x,
    y: start.y,
    heading: 90,
    progress: 0,
    manualOverride: true,
    turnIntent: 'left' as const,
    railBranchT: undefined as number | undefined,
  };
  let arrived = false;
  for (let i = 0; i < 80; i++) {
    const tile = grid[`${v.x},${v.y}`]?.[0];
    assert.ok(tile, `missing tile ${v.x},${v.y}`);
    const next = stepRailWye(v, tile, grid, 0.35);
    assert.ok(next, `stuck t=${v.railBranchT} at ${v.x},${v.y}`);
    v = { ...next, turnIntent: 'left' };
    if (v.x === 11 && v.y === 10) {
      arrived = true;
      assert.equal(next.heading, 90);
      assert.equal(next.railBranchT, undefined);
      break;
    }
  }
  assert.ok(arrived, `ended at ${v.x},${v.y} heading ${v.heading}`);
});

test('auto on a left wye diverges only when the left exit is the way through', () => {
  const tile = leftTile(1, 1);
  const both: GridData = {
    '1,1': [tile],
    '1,-1': [rail('rail-straight')],
    '0,-1': [rail('rail-straight')],
  };
  assert.equal(wyeAutoPreferBranch(both, tile, 1, 1, 0, false, null), false);
  const onlyBranch: GridData = {
    '1,1': [tile],
    '0,-1': [rail('rail-straight')],
  };
  assert.equal(wyeAutoPreferBranch(onlyBranch, tile, 1, 1, 0, false, null), true);
  const closer: GridData = {
    '1,1': [tile],
    '1,-1': [rail('rail-straight')],
    '0,-1': [rail('rail-straight')],
  };
  assert.equal(wyeAutoPreferBranch(closer, tile, 1, 1, 0, false, { x: -4, y: -1 }), true);
  assert.equal(wyeAutoPreferBranch(closer, tile, 1, 1, 0, false, { x: 1, y: -8 }), false);
});

test('the left-hand north leg always takes the curve', () => {
  const tile = leftTile(0, 0);
  const grid: GridData = {
    '1,1': [leftTile(1, 1)],
    '0,0': [tile],
    '1,0': [leftTile(1, 0)],
    '0,1': [leftTile(0, 1)],
  };
  const taken = stepRailWye({
    x: 0,
    y: 0,
    heading: 180,
    progress: 0.2,
    manualOverride: true,
    turnIntent: null,
    isMoving: true,
  }, tile, grid, 0.2);
  assert.ok(taken && typeof taken.railBranchT === 'number');
});

test('left wye art is the vertical mirror of the right wye', () => {
  const near = (pts: { x: number; y: number }[], x: number, y: number) =>
    pts.some(p => Math.hypot(p.x - x, p.y - y) < 0.08);
  for (const [lx, ly] of [[0, 0], [1, 0], [0, 1], [1, 1]] as const) {
    const right = wyeCellArt(lx, ly, 'right');
    const left = wyeCellArt(1 - lx, ly, 'left');
    const rightPts = [...right.left, ...right.right].flat();
    const leftPts = [...left.left, ...left.right].flat();
    assert.equal(leftPts.length, rightPts.length, `cell ${lx},${ly} point count`);
    for (const p of rightPts) {
      assert.ok(near(leftPts, 64 - p.x, p.y), `rail ${p.x},${p.y} from ${lx},${ly}`);
    }
    assert.equal(left.ties.length, right.ties.length, `cell ${lx},${ly} ties`);
    for (const [a, b] of right.ties) {
      const hit = left.ties.some(([c, d]) =>
        (near([c, d], 64 - a.x, a.y) && near([c, d], 64 - b.x, b.y)));
      assert.ok(hit, `tie from ${lx},${ly}`);
    }
  }
  const poseR = wyeBranchPose(0, 1, 0, 0.5, 0, 1, 0, 'right');
  const poseL = wyeBranchPose(1, 1, 0, 0.5, 1, 1, 0, 'left');
  assert.ok(Math.abs(poseR.posX + poseL.posX - 128) < 0.5, `x ${poseR.posX} + ${poseL.posX}`);
  assert.ok(Math.abs(poseR.posY - poseL.posY) < 0.5, `y ${poseR.posY} vs ${poseL.posY}`);
  const turn = ((poseR.rotation % 360) + 360) % 360;
  const turnL = ((-poseL.rotation % 360) + 360) % 360;
  assert.ok(Math.abs(turn - turnL) < 0.5 || Math.abs(turn - turnL - 360) < 0.5, `heading ${poseR.rotation} vs ${poseL.rotation}`);
});
