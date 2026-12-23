import { GridData, Vehicle } from './types';
import {
  RAILCAR_LENGTH,
  RAILCAR_OFFSET_BASE,
  RAILCAR_OFFSET_SPACING,
  resolveVehicleExit,
} from './vehicleShapes';
import { vehicleBodyLength } from './traffic';

const TILE_PX = 64;
/** Tiles of travel ahead of the engine that arm a crossing. */
export const CROSSING_APPROACH_TILES = 3;
const CLEARANCE_PX = 8;

function normHeading(heading: number): number {
  const h = ((Math.round(heading / 90) % 4) + 4) % 4;
  return h * 90;
}

function stepOf(heading: number): { dx: number; dy: number } {
  const h = normHeading(heading);
  if (h === 90) return { dx: 1, dy: 0 };
  if (h === 180) return { dx: 0, dy: 1 };
  if (h === 270) return { dx: -1, dy: 0 };
  return { dx: 0, dy: -1 };
}

export function cellIsCrossing(grid: GridData, key: string): boolean {
  return !!grid[key]?.some(t => t.type === 'rail-road-crossing');
}

function engineCenter(train: Vehicle): { x: number; y: number } {
  const h = normHeading(train.heading);
  const vx = Math.floor(train.x);
  const vy = Math.floor(train.y);
  const p = Number.isFinite(train.progress) ? train.progress : 0.5;
  if (h === 90) return { x: vx + p, y: vy + 0.5 };
  if (h === 270) return { x: vx + (1 - p), y: vy + 0.5 };
  if (h === 180) return { x: vx + 0.5, y: vy + p };
  return { x: vx + 0.5, y: vy + (1 - p) };
}

/** Cells occupied by the engine or a railcar center. Straight-track approximation on curves. */
export function trainOccupiedKeys(train: Vehicle): string[] {
  const center = engineCenter(train);
  const keys = new Set<string>([`${Math.floor(center.x)},${Math.floor(center.y)}`]);
  const { dx, dy } = stepOf(train.heading);
  const count = train.railcars?.length ?? 0;
  for (let i = 0; i < count; i++) {
    const back = (RAILCAR_OFFSET_BASE + i * RAILCAR_OFFSET_SPACING + RAILCAR_LENGTH / 2) / TILE_PX;
    keys.add(`${Math.floor(center.x - dx * back)},${Math.floor(center.y - dy * back)}`);
  }
  return [...keys];
}

/** Up to `steps` rail cells ahead, following the exit the train will actually take. */
export function trainAheadKeys(train: Vehicle, grid: GridData, steps = CROSSING_APPROACH_TILES): string[] {
  const keys: string[] = [];
  let x = Math.floor(train.x);
  let y = Math.floor(train.y);
  let heading = train.heading;
  for (let i = 0; i < steps; i++) {
    const tiles = grid[`${x},${y}`];
    const tile = tiles?.find(t => t.type.startsWith('rail'));
    if (!tile) break;
    const probe: Vehicle = { ...train, x, y, heading, type: 'train', progress: 0.5 };
    const exit = resolveVehicleExit(probe, tile, grid);
    const step = stepOf(exit);
    x += step.dx;
    y += step.dy;
    heading = exit;
    const next = grid[`${x},${y}`];
    if (!next?.some(t => t.type.startsWith('rail'))) break;
    keys.push(`${x},${y}`);
  }
  return keys;
}

/**
 * Crossings whose lamps should flash: a train occupies the cell, or the cell
 * is within the next few tiles along the train's travel. A train moving away
 * does not keep the lamps on unless its cars still sit on the crossing.
 */
export function activeCrossingKeys(grid: GridData, vehicles: Record<string, Vehicle>): Set<string> {
  const active = new Set<string>();
  for (const vehicle of Object.values(vehicles)) {
    if (vehicle.type !== 'train') continue;
    for (const key of trainOccupiedKeys(vehicle)) {
      if (cellIsCrossing(grid, key)) active.add(key);
    }
    for (const key of trainAheadKeys(vehicle, grid)) {
      if (cellIsCrossing(grid, key)) active.add(key);
    }
  }
  return active;
}

/**
 * Progress cap for a road vehicle about to enter a flashing crossing.
 * Null when the vehicle may proceed: trains, a quiet crossing, or a vehicle
 * already on the crossing (it finishes crossing).
 * Emergency vehicles stop too — these are not stoplights they may run.
 */
export function crossingStopLimit(
  vehicle: Vehicle,
  grid: GridData,
  vehicles: Record<string, Vehicle>,
  active?: Set<string>,
): number | null {
  if (vehicle.type === 'train') return null;
  const x = Math.floor(vehicle.x);
  const y = Math.floor(vehicle.y);
  if (cellIsCrossing(grid, `${x},${y}`)) return null;
  const { dx, dy } = stepOf(vehicle.heading);
  const nextKey = `${x + dx},${y + dy}`;
  if (!cellIsCrossing(grid, nextKey)) return null;
  const flashing = active ?? activeCrossingKeys(grid, vehicles);
  if (!flashing.has(nextKey)) return null;
  const half = vehicleBodyLength(vehicle.type) / 2;
  const stop = 1 - (half + CLEARANCE_PX) / TILE_PX;
  return Math.max(0.45, Math.min(0.92, stop));
}
