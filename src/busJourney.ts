import type { BuildingConfig, BusRideLeg, Point, Vehicle } from './types';
import { busRoutesOf } from './busRoutes';

/** Walk between a stop on one route and a stop on the next, in tiles. */
export const BUS_TRANSFER_WALK = 6;

export interface CatalogRoute {
  stationKey: string;
  id: string;
  number: number;
  name: string;
  stops: string[];
}

export function catalogBusRoutes(buildings: Record<string, BuildingConfig>): CatalogRoute[] {
  const out: CatalogRoute[] = [];
  for (const [key, cfg] of Object.entries(buildings)) {
    if (!cfg || cfg.role !== 'bus-station') continue;
    const stationKey = cfg.anchorKey || key;
    for (const route of busRoutesOf(cfg)) {
      if (route.stops.length < 2) continue;
      out.push({
        stationKey,
        id: route.id,
        number: route.number,
        name: route.name,
        stops: route.stops,
      });
    }
  }
  return out;
}

function parseKey(key: string): Point | null {
  const [xs, ys] = key.split(',');
  const x = Number(xs);
  const y = Number(ys);
  if (!Number.isFinite(x) || !Number.isFinite(y)) return null;
  return { x, y };
}

function manh(a: Point, b: Point): number {
  return Math.abs(a.x - b.x) + Math.abs(a.y - b.y);
}

function distToKey(origin: Point, key: string): number {
  const p = parseKey(key);
  if (!p) return 9999;
  return manh(origin, p);
}

function nearestStop(origin: Point, stops: string[]): string | null {
  let best: string | null = null;
  let bestD = Infinity;
  for (const stop of stops) {
    const d = distToKey(origin, stop);
    if (d < bestD) {
      bestD = d;
      best = stop;
    }
  }
  return best;
}

interface Hop {
  alight: string;
  board: string;
  walk: number;
}

/** Stops on the current route that meet a stop on the next route within a short walk. */
function transferOptions(
  fromStops: string[],
  toStops: string[],
  avoidFrom: string,
  avoidTo: string | null,
): Hop[] {
  const hops: Hop[] = [];
  for (const alight of fromStops) {
    if (alight === avoidFrom) continue;
    const fromPt = parseKey(alight);
    if (!fromPt) continue;
    for (const board of toStops) {
      if (avoidTo && board === avoidTo) continue;
      const toPt = parseKey(board);
      if (!toPt) continue;
      const walk = alight === board ? 0 : manh(fromPt, toPt);
      if (walk > BUS_TRANSFER_WALK) continue;
      hops.push({ alight, board, walk });
    }
  }
  hops.sort((a, b) => a.walk - b.walk || a.alight.localeCompare(b.alight));
  return hops;
}

interface Scored {
  legs: BusRideLeg[];
  remain: number;
  walk: number;
}

function better(a: Scored, b: Scored): boolean {
  if (a.remain !== b.remain) return a.remain < b.remain;
  if (a.walk !== b.walk) return a.walk < b.walk;
  return a.legs.length < b.legs.length;
}

function leg(route: CatalogRoute, boardKey: string, alightKey: string): BusRideLeg {
  return { routeId: route.id, routeNumber: route.number, boardKey, alightKey };
}

/**
 * Choose a sequence of numbered routes.
 * The rider boards the first route at the stop nearest where they are,
 * rides to the stop nearest the destination, or to a stop where the next
 * route can be boarded, and repeats for at most two transfers.
 * A plan must leave them closer to the destination than walking from here.
 */
export function planBusJourney(
  from: Point,
  destKey: string,
  routes: CatalogRoute[],
): BusRideLeg[] | null {
  const dest = parseKey(destKey);
  if (!dest) return null;
  const usable = routes.filter(r => r.stops.length >= 2);
  if (!usable.length) return null;
  const startDist = manh(from, dest);
  if (startDist <= 0) return null;

  let best: Scored | null = null;
  const consider = (legs: BusRideLeg[], remain: number, walk: number) => {
    if (remain >= startDist || legs.length === 0) return;
    const next = { legs, remain, walk };
    if (!best || better(next, best)) best = next;
  };

  for (const route of usable) {
    const board = nearestStop(from, route.stops);
    const alight = nearestStop(dest, route.stops);
    if (!board || !alight || board === alight) continue;
    const alightPt = parseKey(alight);
    if (!alightPt) continue;
    consider([leg(route, board, alight)], manh(alightPt, dest), distToKey(from, board));
  }

  for (const first of usable) {
    const board = nearestStop(from, first.stops);
    if (!board) continue;
    const access = distToKey(from, board);
    for (const second of usable) {
      if (second.id === first.id) continue;
      const alight = nearestStop(dest, second.stops);
      if (!alight) continue;
      const alightPt = parseKey(alight);
      if (!alightPt) continue;
      const hop = transferOptions(first.stops, second.stops, board, alight)[0];
      if (!hop || hop.board === alight) continue;
      consider(
        [leg(first, board, hop.alight), leg(second, hop.board, alight)],
        manh(alightPt, dest),
        access + hop.walk,
      );
    }
  }

  const forTriples =
    usable.length <= 12
      ? usable
      : [...usable]
          .sort((a, b) => {
            const as = nearestStop(from, a.stops);
            const bs = nearestStop(from, b.stops);
            return (as ? distToKey(from, as) : 9999) - (bs ? distToKey(from, bs) : 9999);
          })
          .slice(0, 12);

  for (const first of forTriples) {
    const board1 = nearestStop(from, first.stops);
    if (!board1) continue;
    const access = distToKey(from, board1);
    for (const mid of forTriples) {
      if (mid.id === first.id) continue;
      const hops12 = transferOptions(first.stops, mid.stops, board1, null).slice(0, 4);
      for (const hop1 of hops12) {
        for (const last of forTriples) {
          if (last.id === first.id || last.id === mid.id) continue;
          const alight = nearestStop(dest, last.stops);
          if (!alight) continue;
          const alightPt = parseKey(alight);
          if (!alightPt) continue;
          const hops23 = transferOptions(mid.stops, last.stops, hop1.board, alight).slice(0, 4);
          for (const hop2 of hops23) {
            if (hop1.board === hop2.alight || hop2.board === alight) continue;
            consider(
              [
                leg(first, board1, hop1.alight),
                leg(mid, hop1.board, hop2.alight),
                leg(last, hop2.board, alight),
              ],
              manh(alightPt, dest),
              access + hop1.walk + hop2.walk,
            );
          }
        }
      }
    }
  }

  return best ? best.legs : null;
}

/** A rider who picked a route only boards a bus publishing that route. */
export function busAcceptsRider(
  bus: Pick<Vehicle, 'busRouteId' | 'busRouteNumber'>,
  rider: { travelIntent?: { busRouteId?: string; busRouteNumber?: number } | null },
): boolean {
  const wantId = rider.travelIntent?.busRouteId;
  const wantNum = rider.travelIntent?.busRouteNumber;
  const routed = !!wantId || wantNum != null;
  if (!routed) return true;
  if (wantId && bus.busRouteId) return bus.busRouteId === wantId;
  if (wantNum != null && bus.busRouteNumber != null && (!wantId || !bus.busRouteId)) {
    return bus.busRouteNumber === wantNum;
  }
  return false;
}
