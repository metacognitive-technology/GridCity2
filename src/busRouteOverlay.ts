import type { GridData, GridTile, Point } from './types';
import { driveExitPorts, getOneWayTravel, routeStepCost } from './traffic';
import { PORT_DELTA, worldPorts } from './shared/roadPorts';

const MAX_ROUTE_CELLS = 6000;

function parseStop(key: string): Point | null {
  const [x, y] = key.split(',').map(Number);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

/** Crossings are not in the shared port table; cars go straight across. */
function portsOf(tile: GridTile): number[] {
  if (tile.type === 'rail-road-crossing') {
    const rot = (((tile.rotation || 0) % 360) + 360) % 360 / 90;
    return [0, 1, 2, 3].map(port => (port + rot) % 4);
  }
  return worldPorts(tile.type, tile.rotation || 0);
}

function roadTile(tiles: GridTile[] | undefined): GridTile | undefined {
  if (!tiles?.length) return undefined;
  return tiles.find(t => t.type.startsWith('road') || t.type === 'rail-road-crossing');
}

function acceptsEntry(tile: GridTile, enterPort: number): boolean {
  const oneWay = getOneWayTravel(tile);
  if (oneWay) return enterPort === oneWay.enterPort;
  return portsOf(tile).includes(enterPort);
}

/**
 * Legal ways to leave a tile.
 * One-way tiles only leave with the flow. A crossing continues straight.
 * A dead end (nothing ahead) is handled by the caller, which may turn back
 * out the stem. That turn-back is not offered on a one-way.
 */
function leavePorts(tile: GridTile, entryPort: number | null): number[] {
  const ports = portsOf(tile);
  const oneWay = getOneWayTravel(tile);
  if (oneWay) {
    if (entryPort != null && entryPort !== oneWay.enterPort) return [];
    return ports.includes(oneWay.exitPort) ? [oneWay.exitPort] : [];
  }
  if (entryPort == null) return ports.slice();
  if (tile.type === 'rail-road-crossing') {
    const straight = (entryPort + 2) % 4;
    return ports.includes(straight) ? [straight] : [];
  }
  return driveExitPorts(tile.type, ports, entryPort, null);
}

type Step = { port: number; cost: number };

function stepsFrom(
  grid: GridData,
  tile: GridTile,
  x: number,
  y: number,
  entryPort: number | null,
): Step[] {
  const open = leavePorts(tile, entryPort).filter(port => neighborAccepts(grid, x, y, port));
  if (open.length === 0 && entryPort != null && !getOneWayTravel(tile)) {
    if (neighborAccepts(grid, x, y, entryPort)) {
      return [{ port: entryPort, cost: routeStepCost(tile.type, entryPort, entryPort) }];
    }
    return [];
  }
  const entryForCost = entryPort == null ? null : entryPort;
  return open.map(port => ({
    port,
    cost: routeStepCost(tile.type, entryForCost == null ? (port + 2) % 4 : entryForCost, port),
  }));
}

function neighborAccepts(grid: GridData, x: number, y: number, exitPort: number): boolean {
  const delta = PORT_DELTA[exitPort];
  if (!delta) return false;
  const next = roadTile(grid[`${x + delta.x},${y + delta.y}`]);
  if (!next) return false;
  return acceptsEntry(next, (exitPort + 2) % 4);
}

type HeapNode = {
  cost: number;
  key: string;
  x: number;
  y: number;
  entry: number | null;
};

function siftUp(heap: HeapNode[], index: number) {
  let i = index;
  while (i > 0) {
    const parent = (i - 1) >> 1;
    if (heap[parent].cost <= heap[i].cost) break;
    const swap = heap[parent];
    heap[parent] = heap[i];
    heap[i] = swap;
    i = parent;
  }
}

function siftDown(heap: HeapNode[], index: number) {
  let i = index;
  for (;;) {
    let smallest = i;
    const left = i * 2 + 1;
    const right = left + 1;
    if (left < heap.length && heap[left].cost < heap[smallest].cost) smallest = left;
    if (right < heap.length && heap[right].cost < heap[smallest].cost) smallest = right;
    if (smallest === i) break;
    const swap = heap[smallest];
    heap[smallest] = heap[i];
    heap[i] = swap;
    i = smallest;
  }
}

function stateKey(x: number, y: number, entry: number | null): string {
  return entry == null ? `${x},${y},*` : `${x},${y},${entry}`;
}

/**
 * Shortest legal road path from one stop to the next.
 * The walk uses each tile's connection ports, so a north-south road does not
 * leak sideways into the next column. One-way tiles are only entered and left
 * with traffic. When no legal road connects the stops, the segment is the
 * straight pair so the stop order is still visible.
 * `departHeading` is the heading the bus arrived on. The search tries to
 * leave that way first, then any other legal departure.
 */
export function traceRoadLeg(
  grid: GridData,
  from: Point,
  to: Point,
  departHeading?: number,
): Point[] {
  if (from.x === to.x && from.y === to.y) return [from];
  const constrained = searchRoadLeg(grid, from, to, departHeading);
  if (constrained) return constrained;
  if (departHeading != null) {
    const open = searchRoadLeg(grid, from, to, undefined);
    if (open) return open;
  }
  return [from, to];
}

function searchRoadLeg(
  grid: GridData,
  from: Point,
  to: Point,
  departHeading?: number,
): Point[] | null {
  if (!roadTile(grid[`${from.x},${from.y}`])) return null;
  const best = new Map<string, number>();
  const prev = new Map<string, string | null>();
  const settled = new Set<string>();
  const heap: HeapNode[] = [];

  const push = (
    x: number,
    y: number,
    entry: number | null,
    cost: number,
    prevKey: string | null,
  ) => {
    const key = stateKey(x, y, entry);
    const known = best.get(key);
    if (known != null && known <= cost) return;
    best.set(key, cost);
    prev.set(key, prevKey);
    heap.push({ cost, key, x, y, entry });
    siftUp(heap, heap.length - 1);
  };

  if (departHeading != null && Number.isFinite(departHeading)) {
    const entry = ((Math.round(departHeading / 90) % 4) + 4) % 4;
    push(from.x, from.y, (entry + 2) % 4, 0, null);
  } else {
    push(from.x, from.y, null, 0, null);
  }

  let expanded = 0;
  let goalKey: string | null = null;
  while (heap.length > 0 && expanded < MAX_ROUTE_CELLS) {
    const node = heap[0];
    heap[0] = heap[heap.length - 1];
    heap.pop();
    siftDown(heap, 0);
    if (settled.has(node.key)) continue;
    if (best.get(node.key) !== node.cost) continue;
    settled.add(node.key);
    expanded += 1;

    if (node.x === to.x && node.y === to.y && node.entry != null) {
      goalKey = node.key;
      break;
    }
    if (node.x === to.x && node.y === to.y && node.entry == null) {
      goalKey = node.key;
      break;
    }

    const tile = roadTile(grid[`${node.x},${node.y}`]);
    if (!tile) continue;
    for (const step of stepsFrom(grid, tile, node.x, node.y, node.entry)) {
      const delta = PORT_DELTA[step.port];
      const nx = node.x + delta.x;
      const ny = node.y + delta.y;
      push(nx, ny, (step.port + 2) % 4, node.cost + step.cost, node.key);
    }
  }

  if (!goalKey) return null;
  const path: Point[] = [];
  const seen = new Set<string>();
  let key: string | null = goalKey;
  while (key && !seen.has(key)) {
    seen.add(key);
    const [x, y] = key.split(',').map(Number);
    path.push({ x, y });
    key = prev.get(key) ?? null;
  }
  path.reverse();
  return path;
}

/** True when a bus can drive from one cell straight into the next. */
export function isLegalRoadHop(grid: GridData, from: Point, to: Point): boolean {
  const dx = to.x - from.x;
  const dy = to.y - from.y;
  if (Math.abs(dx) + Math.abs(dy) !== 1) return false;
  const tile = roadTile(grid[`${from.x},${from.y}`]);
  const next = roadTile(grid[`${to.x},${to.y}`]);
  if (!tile || !next) return false;
  const exitPort = dx === 1 ? 1 : dx === -1 ? 3 : dy === 1 ? 2 : 0;
  if (!leavePorts(tile, null).includes(exitPort)) return false;
  return acceptsEntry(next, (exitPort + 2) % 4);
}

function arrivalHeading(leg: Point[]): number | undefined {
  if (leg.length < 2) return undefined;
  const a = leg[leg.length - 2];
  const b = leg[leg.length - 1];
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  if (Math.abs(dx) + Math.abs(dy) !== 1) return undefined;
  if (dx === 1) return 90;
  if (dx === -1) return 270;
  if (dy === 1) return 180;
  if (dy === -1) return 0;
  return undefined;
}

/**
 * Cell centers of the selected route, in stop order.
 * A route with two or more stops is closed back to the first stop,
 * matching the loop a bus drives. Each leg follows the road rules.
 */
export function traceBusRouteCells(grid: GridData, stopKeys: string[]): Point[] {
  const stops: Point[] = [];
  for (const key of stopKeys) {
    const p = parseStop(key);
    if (p) stops.push(p);
  }
  if (stops.length === 0) return [];
  if (stops.length === 1) return [stops[0]];
  const last = stops[stops.length - 1];
  const first = stops[0];
  const seq =
    last.x === first.x && last.y === first.y ? stops : [...stops, first];
  const cells: Point[] = [];
  let depart: number | undefined;
  for (let i = 0; i < seq.length - 1; i++) {
    const leg = traceRoadLeg(grid, seq[i], seq[i + 1], depart);
    depart = arrivalHeading(leg);
    if (cells.length > 0 && leg.length > 0) leg.shift();
    cells.push(...leg);
  }
  return cells;
}
