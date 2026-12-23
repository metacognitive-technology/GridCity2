/**
 * 2×2 rail wye, right-hand (`rail-wye`) and its vertical mirror (`rail-wye-left`).
 * Before rotation the north side has two rail ports and the south side has one.
 *
 * Right wye: left column (localX 0) is the straight leg, a north port on (0,0)
 * and the stem port on (0,1). Right column is only the diverging curve: a north
 * port on (1,0) and no port on (1,1). The curve leaves the south end of the
 * left rail and joins the north end of the right rail. Manual R, or a closer
 * destination, takes that curve. A train on the right-hand north leg always
 * takes it.
 *
 * Left wye: the same footprint mirrored across x = TILE_PX. The straight leg
 * is the right column, the stem is (1,1), and the curve joins the north port
 * on (0,0). Manual L takes that curve. A train on the left-hand north leg
 * always takes it. A train cannot cross from one north leg to the other.
 *
 * Cell rotation matches Tile.tsx / DriverView3D.tileLocalToWorld:
 * clockwise with Y down, x' = x cos − y sin, y' = x sin + y cos, about the
 * cell center. Footprint cells move with the same offsets as getMultiTileCells.
 * Rotation does not turn a right wye into a left wye.
 */

import { RAIL_RIGHT, RAIL_STROKE, RAIL_TIE_OVERHANG, TILE_CENTER, TILE_PX } from './roadGeometry';
import type { GridData, GridTile, Point } from './types';

export const RAIL_WYE = 'rail-wye';
/** Vertical mirror of RAIL_WYE: the diverging rail leaves to the left. */
export const RAIL_WYE_LEFT = 'rail-wye-left';

export type WyeHand = 'right' | 'left';

const FOOT_W = TILE_PX * 2;

export function wyeHandOf(type: string | undefined | null): WyeHand | null {
  if (type === RAIL_WYE) return 'right';
  if (type === RAIL_WYE_LEFT) return 'left';
  return null;
}

function handOf(type: string | undefined | null): WyeHand {
  return wyeHandOf(type) ?? 'right';
}

/** Right-wye column with the same role. The left wye swaps the two columns. */
function logicalX(localX: number, hand: WyeHand): number {
  return hand === 'left' ? 1 - localX : localX;
}

function mirrorFootX(x: number, hand: WyeHand): number {
  return hand === 'left' ? FOOT_W - x : x;
}

function flipTurn(side: 'left' | 'right'): 'left' | 'right' {
  return side === 'left' ? 'right' : 'left';
}

const GAUGE = RAIL_RIGHT - TILE_CENTER;
/** Past each centered rail: half the stroke, then the same overhang as straight ties. */
const TIE_EXTRA = RAIL_STROKE / 2 + RAIL_TIE_OVERHANG;

/** Cubic from the south end of the left rail to the north end of the right rail. */
const P0 = { x: TILE_CENTER, y: TILE_PX * 2 };
const C1 = { x: TILE_CENTER, y: TILE_PX };
const C2 = { x: TILE_CENTER + TILE_PX, y: TILE_PX };
const P3 = { x: TILE_CENTER + TILE_PX, y: 0 };

export interface WyePoint {
  x: number;
  y: number;
}

interface CurveSample {
  t: number;
  x: number;
  y: number;
  /** Direction of increasing t, degrees, 0 = local north. */
  heading: number;
  /** Arc length from t=0, in pixels. */
  len: number;
}

function bezier(t: number): WyePoint {
  const u = 1 - t;
  return {
    x: u * u * u * P0.x + 3 * u * u * t * C1.x + 3 * u * t * t * C2.x + t * t * t * P3.x,
    y: u * u * u * P0.y + 3 * u * u * t * C1.y + 3 * u * t * t * C2.y + t * t * t * P3.y,
  };
}

function bezierTangent(t: number): WyePoint {
  const u = 1 - t;
  return {
    x: 3 * u * u * (C1.x - P0.x) + 6 * u * t * (C2.x - C1.x) + 3 * t * t * (P3.x - C2.x),
    y: 3 * u * u * (C1.y - P0.y) + 6 * u * t * (C2.y - C1.y) + 3 * t * t * (P3.y - C2.y),
  };
}

/** Same heading convention as vehicleTrajectory: 0 is north (decreasing y). */
function tangentHeading(dx: number, dy: number): number {
  if (Math.hypot(dx, dy) < 1e-6) return 0;
  return (Math.atan2(dx, -dy) * 180) / Math.PI;
}

const CURVE: CurveSample[] = (() => {
  const n = 64;
  const raw: CurveSample[] = [];
  let len = 0;
  let prev = bezier(0);
  for (let i = 0; i <= n; i++) {
    const t = i / n;
    const p = bezier(t);
    if (i > 0) len += Math.hypot(p.x - prev.x, p.y - prev.y);
    const d = bezierTangent(t);
    raw.push({ t, x: p.x, y: p.y, heading: tangentHeading(d.x, d.y), len });
    prev = p;
  }
  return raw;
})();

const ARC_PX = CURVE[CURVE.length - 1].len;
const ARC_TILES = ARC_PX / TILE_PX;

function cellOf(fx: number, fy: number): { lx: number; ly: number } {
  return {
    lx: fx < TILE_PX ? 0 : 1,
    ly: fy < TILE_PX ? 0 : 1,
  };
}

/** Last t that still sits in the south-left cell, and first t in the north-right cell. */
function boundaryT(): { leaveSW: number; enterNE: number } {
  let leaveSW = 0;
  let enterNE = 1;
  let seenNE = false;
  for (const s of CURVE) {
    const c = cellOf(s.x, s.y);
    if (c.lx === 0 && c.ly === 1) leaveSW = s.t;
    if (!seenNE && c.lx === 1 && c.ly === 0) {
      enterNE = s.t;
      seenNE = true;
    }
  }
  return { leaveSW, enterNE };
}

const BOUNDS = boundaryT();

export function isRailWye(type: string | undefined | null): boolean {
  return wyeHandOf(type) != null;
}

export function snap90(deg: number): number {
  const s = Math.round(deg / 90);
  return ((s % 4) + 4) % 4 * 90;
}

export function toLocalHeading(world: number, rotation: number): number {
  return snap90(world - rotation);
}

export function toWorldHeading(local: number, rotation: number): number {
  return snap90(local + rotation);
}

/** Same cell offsets as getMultiTileCells. Rotation is clockwise, y down. */
export function rotateOffset(localX: number, localY: number, rotation: number): { dx: number; dy: number } {
  const r = snap90(rotation);
  if (r === 90) return { dx: -localY, dy: localX };
  if (r === 180) return { dx: -localX, dy: -localY };
  if (r === 270) return { dx: localY, dy: -localX };
  return { dx: localX, dy: localY };
}

export function wyeWorldCell(
  ax: number,
  ay: number,
  localX: number,
  localY: number,
  rotation: number,
): { x: number; y: number } {
  const d = rotateOffset(localX, localY, rotation);
  return { x: ax + d.dx, y: ay + d.dy };
}

export function wyeAnchorFromCell(
  x: number,
  y: number,
  localX: number,
  localY: number,
  rotation: number,
): { ax: number; ay: number } {
  const d = rotateOffset(localX, localY, rotation);
  return { ax: x - d.dx, ay: y - d.dy };
}

/**
 * Rotate a point inside one cell about its center.
 * Clockwise with Y down: x' = x cos − y sin, y' = x sin + y cos.
 * rot 90 sends the top-center point (32, 0) to the east edge (64, 32).
 */
export function rotateCellPoint(px: number, py: number, rotDeg: number): WyePoint {
  const lx = px - TILE_CENTER;
  const ly = py - TILE_CENTER;
  const r = (snap90(rotDeg) * Math.PI) / 180;
  const cos = Math.cos(r);
  const sin = Math.sin(r);
  return {
    x: TILE_CENTER + lx * cos - ly * sin,
    y: TILE_CENTER + lx * sin + ly * cos,
  };
}

export function footprintToWorldPx(
  ax: number,
  ay: number,
  rotation: number,
  fx: number,
  fy: number,
): WyePoint {
  const { lx, ly } = cellOf(fx, fy);
  const cell = wyeWorldCell(ax, ay, lx, ly, rotation);
  const local = rotateCellPoint(fx - lx * TILE_PX, fy - ly * TILE_PX, rotation);
  return { x: cell.x * TILE_PX + local.x, y: cell.y * TILE_PX + local.y };
}

function sampleAt(t: number, hand: WyeHand = 'right'): CurveSample {
  const clamped = Math.max(0, Math.min(1, t));
  let best = CURVE[0];
  let bestD = Infinity;
  for (const s of CURVE) {
    const d = Math.abs(s.t - clamped);
    if (d < bestD) {
      bestD = d;
      best = s;
    }
  }
  if (hand === 'right') return best;
  // Mirror across the footprint center. heading' = atan2(-dx, -dy) = -heading.
  return { ...best, x: FOOT_W - best.x, heading: -best.heading };
}

function stepOf(heading: number): { dx: number; dy: number } {
  const h = snap90(heading);
  if (h === 90) return { dx: 1, dy: 0 };
  if (h === 180) return { dx: 0, dy: 1 };
  if (h === 270) return { dx: -1, dy: 0 };
  return { dx: 0, dy: -1 };
}

const RAIL_PORTS: Record<string, number[]> = {
  'rail-straight': [0, 2],
  'rail-curve': [0, 3],
  'rail-t': [0, 2, 3],
  'rail-cross': [0, 1, 2, 3],
  'rail-end': [2],
  'rail-trestle': [0, 2],
  'rail-road-crossing': [0, 1, 2, 3],
};

/**
 * Local ports before rotation. On a right wye the left column is the straight
 * rail (north and south), the other north cell is only the diverging mouth,
 * and the remaining cell is internal to the curve. A left wye swaps columns.
 */
export function wyeDrivePorts(localX: number, localY: number, hand: WyeHand = 'right'): number[] {
  const lx = logicalX(localX, hand);
  if (lx === 0) return [0, 2];
  if (lx === 1 && localY === 0) return [0];
  return [];
}

/** Straight rails occupy the left column of a right wye and the right column of a left wye. */
export function wyeCellHasStraight(localX: number, hand: WyeHand = 'right'): boolean {
  return logicalX(localX, hand) === 0;
}

/** World-space ports for one cell of a wye. Null for every other tile. */
export function wyeWorldPorts(tile: { type?: string; localX?: number; localY?: number; rotation?: number }): number[] | null {
  const hand = wyeHandOf(tile.type);
  if (!hand) return null;
  const steps = snap90(tile.rotation || 0) / 90;
  return wyeDrivePorts(tile.localX ?? 0, tile.localY ?? 0, hand).map(p => (p + steps) % 4);
}

export function tileAcceptsRailEntry(tile: GridTile, entryPort: number): boolean {
  const port = ((entryPort % 4) + 4) % 4;
  if (tile.type === 'rail-road-crossing') {
    const vertical = snap90(tile.rotation || 0) / 90 % 2 === 0;
    return vertical ? port % 2 === 0 : port % 2 === 1;
  }
  if (isRailWye(tile.type)) {
    return wyeDrivePorts(tile.localX ?? 0, tile.localY ?? 0, handOf(tile.type)).some(
      p => (p + snap90(tile.rotation || 0) / 90) % 4 === port,
    );
  }
  const ports = RAIL_PORTS[tile.type];
  if (!ports) return false;
  const steps = snap90(tile.rotation || 0) / 90;
  return ports.some(p => (p + steps) % 4 === port);
}

function cellHasRailEntry(grid: GridData, x: number, y: number, entryPort: number): boolean {
  const tiles = grid[`${x},${y}`];
  if (!tiles?.length) return false;
  return tiles.some(t => tileAcceptsRailEntry(t, entryPort));
}

/**
 * Key relative to the locomotive's nose that selects the diverging rail.
 * Null when this cell is not a facing point for that motion.
 */
export function wyeDivergeIntent(
  localX: number,
  localY: number,
  facingLocal: number,
  backward: boolean,
  hand: WyeHand = 'right',
): 'left' | 'right' | null {
  const face = snap90(facingLocal);
  const movingNorth = (face === 0 && !backward) || (face === 180 && backward);
  const movingSouth = (face === 180 && !backward) || (face === 0 && backward);
  const lx = logicalX(localX, hand);
  // Straight rail, moving toward the points (north): a right wye peels east.
  let side: 'left' | 'right' | null = null;
  if (lx === 0 && localY === 1 && movingNorth) {
    side = face === 0 ? 'right' : 'left';
  }
  // Diverging rail, moving toward the points (south): a right wye peels west.
  if (lx === 1 && localY === 0 && movingSouth) {
    side = face === 180 ? 'right' : 'left';
  }
  if (!side) return null;
  return hand === 'left' ? flipTurn(side) : side;
}

function externalExit(
  ax: number,
  ay: number,
  rotation: number,
  localX: number,
  localY: number,
  localTravel: number,
): { x: number; y: number; heading: number; entryPort: number } {
  const cell = wyeWorldCell(ax, ay, localX, localY, rotation);
  const heading = toWorldHeading(localTravel, rotation);
  const step = stepOf(heading);
  const entryPort = (snap90(heading) / 90 + 2) % 4;
  return { x: cell.x + step.dx, y: cell.y + step.dy, heading, entryPort };
}

/** Straight track beyond the wye, and the branch's far end, for the facing move. */
function facingExits(
  ax: number,
  ay: number,
  rotation: number,
  localX: number,
  localY: number,
  movingNorth: boolean,
  hand: WyeHand,
): {
  straight: { x: number; y: number; heading: number; entryPort: number };
  branch: { x: number; y: number; heading: number; entryPort: number };
} | null {
  const lx = logicalX(localX, hand);
  const straightCol = logicalX(0, hand);
  const branchCol = logicalX(1, hand);
  if (lx === 0 && localY === 1 && movingNorth) {
    return {
      straight: externalExit(ax, ay, rotation, straightCol, 0, 0),
      branch: externalExit(ax, ay, rotation, branchCol, 0, 0),
    };
  }
  if (lx === 1 && localY === 0 && !movingNorth) {
    return {
      straight: externalExit(ax, ay, rotation, branchCol, 1, 180),
      branch: externalExit(ax, ay, rotation, straightCol, 1, 180),
    };
  }
  return null;
}

export function wyeAutoPreferBranch(
  grid: GridData,
  tile: GridTile,
  x: number,
  y: number,
  facing: number,
  backward: boolean,
  destination: Point | null | undefined,
): boolean {
  const rot = tile.rotation || 0;
  const hand = handOf(tile.type);
  const lx = tile.localX ?? 0;
  const ly = tile.localY ?? 0;
  const face = toLocalHeading(facing, rot);
  const movingNorth = (face === 0 && !backward) || (face === 180 && backward);
  const anchor = wyeAnchorFromCell(x, y, lx, ly, rot);
  const exits = facingExits(anchor.ax, anchor.ay, rot, lx, ly, movingNorth, hand);
  if (!exits) return false;
  const straightOk = cellHasRailEntry(grid, exits.straight.x, exits.straight.y, exits.straight.entryPort);
  const branchOk = cellHasRailEntry(grid, exits.branch.x, exits.branch.y, exits.branch.entryPort);
  if (!branchOk) return false;
  if (!straightOk) return true;
  if (!destination) return false;
  const ds = Math.abs(exits.straight.x - destination.x) + Math.abs(exits.straight.y - destination.y);
  const db = Math.abs(exits.branch.x - destination.x) + Math.abs(exits.branch.y - destination.y);
  // The two mouths are adjacent, so one tile closer means the destination
  // sits on the other track. Equal distance stays on the straight rail.
  return db < ds;
}

function branchTFromProgress(
  localX: number,
  localY: number,
  facingLocal: number,
  progress: number,
  hand: WyeHand,
): number | null {
  const face = snap90(facingLocal);
  const p = Math.max(0, Math.min(1, progress));
  const spanSW = Math.max(0.05, BOUNDS.leaveSW);
  const spanNE = Math.max(0.05, 1 - BOUNDS.enterNE);
  const lx = logicalX(localX, hand);
  if (lx === 0 && localY === 1) {
    if (face === 0) return p * spanSW;
    if (face === 180) return (1 - p) * spanSW;
  }
  if (lx === 1 && localY === 0) {
    if (face === 180) return 1 - p * spanNE;
    if (face === 0) return BOUNDS.enterNE + p * spanNE;
  }
  return null;
}

export interface WyeVehicleState {
  x: number;
  y: number;
  heading: number;
  progress: number;
  railBranchT?: number;
  turnIntent?: 'left' | 'right' | 'straight' | 'uturn' | null;
  manualOverride?: boolean;
  destination?: Point | null;
  turnAroundAtDeadEnd?: boolean;
  isMoving?: boolean;
  zIndex?: number;
}

function placeOnCurve<T extends WyeVehicleState>(
  vehicle: T,
  tile: GridTile,
  t: number,
): T {
  const rot = tile.rotation || 0;
  const hand = handOf(tile.type);
  const anchor = wyeAnchorFromCell(vehicle.x, vehicle.y, tile.localX ?? 0, tile.localY ?? 0, rot);
  const s = sampleAt(t, hand);
  const c = cellOf(s.x, s.y);
  const world = wyeWorldCell(anchor.ax, anchor.ay, c.lx, c.ly, rot);
  const next: T = {
    ...vehicle,
    x: world.x,
    y: world.y,
    railBranchT: Math.max(0, Math.min(1, t)),
    progress: 0.5,
    turnIntent: null,
  };
  return next;
}

function tryLeaveCurve<T extends WyeVehicleState>(
  vehicle: T,
  tile: GridTile,
  grid: GridData,
  which: 'high' | 'low',
  overflowTiles: number,
): T | null {
  const rot = tile.rotation || 0;
  const hand = handOf(tile.type);
  const anchor = wyeAnchorFromCell(vehicle.x, vehicle.y, tile.localX ?? 0, tile.localY ?? 0, rot);
  const along = toLocalHeading(vehicle.heading, rot) === 0;
  const travelLocal = which === 'high' ? 0 : 180;
  const end = which === 'high'
    ? externalExit(anchor.ax, anchor.ay, rot, logicalX(1, hand), 0, travelLocal)
    : externalExit(anchor.ax, anchor.ay, rot, logicalX(0, hand), 1, travelLocal);
  if (!cellHasRailEntry(grid, end.x, end.y, end.entryPort)) return null;
  const tiles = grid[`${end.x},${end.y}`] || [];
  const rail = tiles.find(t => tileAcceptsRailEntry(t, end.entryPort));
  const movingWithNose = which === 'high' ? along : !along;
  const overflow = Math.max(0, Math.min(0.45, overflowTiles));
  const next: T = {
    ...vehicle,
    x: end.x,
    y: end.y,
    heading: vehicle.heading,
    progress: movingWithNose ? overflow : 1 - overflow,
    zIndex: rail?.type.includes('trestle') ? 1 : 0,
    turnIntent: null,
  };
  delete next.railBranchT;
  return next;
}

/**
 * Advance a train that is on the diverging curve, or commit it to that curve.
 * Returns null when the train should keep the straight rail and the normal
 * tile stepper.
 */
export function stepRailWye<T extends WyeVehicleState>(
  vehicle: T,
  tile: GridTile,
  grid: GridData,
  appliedStep: number,
): T | null {
  if (!isRailWye(tile.type)) return null;
  const onBranch = typeof vehicle.railBranchT === 'number';
  if (!onBranch && appliedStep === 0) return null;

  const rot = tile.rotation || 0;
  const hand = handOf(tile.type);
  const lx = tile.localX ?? 0;
  const ly = tile.localY ?? 0;
  const localFace = toLocalHeading(vehicle.heading, rot);
  if (localFace !== 0 && localFace !== 180) return null;
  const sign = localFace === 0 ? 1 : -1;

  if (!onBranch) {
    const backward = appliedStep < 0;
    const intent = wyeDivergeIntent(lx, ly, localFace, backward, hand);
    // The diverging north cell has no through track. Every move on it
    // follows the curve, including when the driver has no turn intent.
    const onlyCurve = logicalX(lx, hand) === 1 && ly === 0;
    if (!intent && !onlyCurve) return null;
    const manual = !!vehicle.manualOverride;
    const take = onlyCurve
      ? true
      : manual
        ? vehicle.turnIntent === intent
        : wyeAutoPreferBranch(grid, tile, vehicle.x, vehicle.y, vehicle.heading, backward, vehicle.destination);
    if (!take) return null;
  }

  const deltaT = (sign * appliedStep) / ARC_TILES;
  let t: number;
  if (onBranch) {
    t = (vehicle.railBranchT as number) + deltaT;
  } else {
    const seeded = branchTFromProgress(lx, ly, localFace, vehicle.progress, hand);
    if (seeded == null) return null;
    t = seeded + deltaT;
  }

  if (t >= 1 || t <= 0) {
    const which = t >= 1 ? 'high' : 'low';
    const excess = which === 'high' ? t - 1 : -t;
    const left = tryLeaveCurve(vehicle, tile, grid, which, excess * ARC_TILES);
    if (left) return left;
    const clamped = which === 'high' ? 0.999 : 0.001;
    const manual = !!vehicle.manualOverride;
    const allowReverse = !manual && vehicle.turnAroundAtDeadEnd !== false;
    if (allowReverse) {
      return {
        ...vehicle,
        railBranchT: clamped,
        heading: snap90(vehicle.heading + 180),
        progress: 0.5,
        isMoving: true,
      };
    }
    return { ...vehicle, railBranchT: clamped, progress: 0.5 };
  }

  return placeOnCurve(vehicle, tile, t);
}

/** Back the locomotive onto the rail tile behind it, keeping its nose heading. */
export function retreatTrain<T extends WyeVehicleState>(
  vehicle: T,
  grid: GridData,
  progress: number,
): T | null {
  if (progress >= 0) return null;
  const heading = snap90(vehicle.heading);
  const back = snap90(heading + 180);
  const step = stepOf(back);
  const nx = vehicle.x + step.dx;
  const ny = vehicle.y + step.dy;
  const entryPort = heading / 90;
  if (!cellHasRailEntry(grid, nx, ny, entryPort)) return null;
  const tiles = grid[`${nx},${ny}`] || [];
  const rail = tiles.find(t => tileAcceptsRailEntry(t, entryPort));
  const overflow = Math.min(0.45, -progress);
  const next: T = {
    ...vehicle,
    x: nx,
    y: ny,
    heading,
    progress: 1 - overflow,
    zIndex: rail?.type.includes('trestle') ? 1 : 0,
  };
  if (!isRailWye(rail?.type)) delete next.railBranchT;
  if (!(isRailWye(rail?.type) && vehicle.manualOverride)) {
    if (!vehicle.manualOverride) next.turnIntent = null;
  }
  return next;
}

export function wyeKeepsTurnIntent(nextType: string | undefined, manual: boolean | undefined): boolean {
  return isRailWye(nextType) && !!manual;
}

/** Smooth pose of a locomotive committed to the diverging curve. */
export function wyeBranchPose(
  x: number,
  y: number,
  heading: number,
  railBranchT: number,
  localX: number,
  localY: number,
  rotation: number,
  hand: WyeHand = 'right',
): { posX: number; posY: number; rotation: number } {
  const t = Math.max(0, Math.min(1, railBranchT));
  const s = sampleAt(t, hand);
  const anchor = wyeAnchorFromCell(x, y, localX, localY, rotation);
  const world = footprintToWorldPx(anchor.ax, anchor.ay, rotation, s.x, s.y);
  const along = toLocalHeading(heading, rotation) === 0;
  let rot = s.heading + (rotation || 0);
  if (!along) rot += 180;
  return { posX: world.x, posY: world.y, rotation: rot };
}

function rightNormal(dx: number, dy: number): WyePoint {
  const len = Math.hypot(dx, dy) || 1;
  return { x: -dy / len, y: dx / len };
}

export interface WyeCellArt {
  /** One or more polylines. A new strip starts when the rail leaves the cell. */
  left: WyePoint[][];
  right: WyePoint[][];
  ties: [WyePoint, WyePoint][];
}

/** How far a clipped rail may extend past the cell so the stroke meets the neighbor. */
const ART_PAD = 0.75;

/**
 * Clip a footprint-space segment to one cell, returned in that cell's pixels.
 * The pad lets the stroke cross the shared edge; each cell SVG still rotates
 * about its own center, so art must not live in a neighbor's box.
 */
function clipSegment(
  ax: number,
  ay: number,
  bx: number,
  by: number,
  localX: number,
  localY: number,
): [WyePoint, WyePoint] | null {
  const x0 = localX * TILE_PX - ART_PAD;
  const y0 = localY * TILE_PX - ART_PAD;
  const x1 = (localX + 1) * TILE_PX + ART_PAD;
  const y1 = (localY + 1) * TILE_PX + ART_PAD;
  let u0 = 0;
  let u1 = 1;
  const dx = bx - ax;
  const dy = by - ay;
  const p = [-dx, dx, -dy, dy];
  const q = [ax - x0, x1 - ax, ay - y0, y1 - ay];
  for (let i = 0; i < 4; i++) {
    if (Math.abs(p[i]) < 1e-8) {
      if (q[i] < 0) return null;
      continue;
    }
    const r = q[i] / p[i];
    if (p[i] < 0) {
      if (r > u1) return null;
      if (r > u0) u0 = r;
    } else {
      if (r < u0) return null;
      if (r < u1) u1 = r;
    }
  }
  const local = (u: number): WyePoint => ({
    x: ax + u * dx - localX * TILE_PX,
    y: ay + u * dy - localY * TILE_PX,
  });
  return [local(u0), local(u1)];
}

function pushSeg(strips: WyePoint[][], a: WyePoint, b: WyePoint) {
  if (Math.hypot(b.x - a.x, b.y - a.y) < 0.04) return;
  const cur = strips[strips.length - 1];
  const end = cur?.[cur.length - 1];
  if (end && Math.hypot(end.x - a.x, end.y - a.y) < 0.2) cur.push(b);
  else strips.push([a, b]);
}

/**
 * Diverging rails in one cell's local pixel space (before CSS / 3D rotation).
 * The centerline crosses the shared corner, but the gauge sits about 13px
 * off that line, so near the crossing the rails run through all four cells.
 * Each cell keeps only the part inside its own box.
 */
export function wyeCellArt(localX: number, localY: number, hand: WyeHand = 'right'): WyeCellArt {
  const at = (i: number): WyePoint => {
    const s = CURVE[i];
    return { x: mirrorFootX(s.x, hand), y: s.y };
  };
  const rails: { l: WyePoint; r: WyePoint }[] = [];
  for (let i = 0; i < CURVE.length; i++) {
    const s = at(i);
    const prev = at(Math.max(0, i - 1));
    const next = at(Math.min(CURVE.length - 1, i + 1));
    const n = rightNormal(next.x - prev.x, next.y - prev.y);
    rails.push({
      l: { x: s.x - n.x * GAUGE, y: s.y - n.y * GAUGE },
      r: { x: s.x + n.x * GAUGE, y: s.y + n.y * GAUGE },
    });
  }
  const left: WyePoint[][] = [];
  const right: WyePoint[][] = [];
  const ties: [WyePoint, WyePoint][] = [];
  for (let i = 1; i < rails.length; i++) {
    const l0 = rails[i - 1].l;
    const l1 = rails[i].l;
    const r0 = rails[i - 1].r;
    const r1 = rails[i].r;
    const lc = clipSegment(l0.x, l0.y, l1.x, l1.y, localX, localY);
    const rc = clipSegment(r0.x, r0.y, r1.x, r1.y, localX, localY);
    if (lc) pushSeg(left, lc[0], lc[1]);
    if (rc) pushSeg(right, rc[0], rc[1]);
    if (i % 4 === 0) {
      const dx = r1.x - l1.x;
      const dy = r1.y - l1.y;
      const len = Math.hypot(dx, dy) || 1;
      const ux = (dx / len) * TIE_EXTRA;
      const uy = (dy / len) * TIE_EXTRA;
      const tie = clipSegment(l1.x - ux, l1.y - uy, r1.x + ux, r1.y + uy, localX, localY);
      if (tie && Math.hypot(tie[1].x - tie[0].x, tie[1].y - tie[0].y) > 1.5) ties.push(tie);
    }
  }
  return { left, right, ties };
}

export function wyePath(strips: WyePoint[][]): string {
  return strips
    .filter(points => points.length >= 2)
    .map(points => points
      .map((p, i) => `${i === 0 ? 'M' : 'L'}${p.x.toFixed(2)} ${p.y.toFixed(2)}`)
      .join(' '))
    .join(' ');
}
