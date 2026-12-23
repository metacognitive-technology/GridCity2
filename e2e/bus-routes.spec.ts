import { expect, test } from '@playwright/test';
import type { BuildingConfig, GridData, GridTile, Vehicle } from '../src/types';
import { isLegalRoadHop, traceBusRouteCells, traceRoadLeg } from '../src/busRouteOverlay';
import {
  addBusRoute,
  appendBusRouteStop,
  assignBusToRoute,
  busRoutesOf,
  deleteBusRoute,
  busStopIndexForGap,
  moveBusRouteStop,
  releaseBusesFromRoute,
  resolveBusRouteId,
  setBusRouteNumber,
  stampRouteIds,
  syncAssignedBuses,
  withBusRoutes,
} from '../src/busRoutes';
import { planBusJourney, type CatalogRoute } from '../src/busJourney';

function station(partial: Partial<BuildingConfig> = {}): BuildingConfig {
  return {
    anchorKey: '10,10',
    role: 'bus-station',
    inventory: {},
    busFleetIds: [],
    ...partial,
  };
}

function bus(partial: Partial<Vehicle> & { id: string }): Vehicle {
  return {
    x: 0,
    y: 0,
    heading: 0,
    lane: 1,
    progress: 0,
    color: '#2563eb',
    zIndex: 0,
    type: 'bus',
    busStationKey: '10,10',
    ...partial,
  };
}

function roadGrid(keys: string[], tile: GridTile = { type: 'road-cross', rotation: 0 }): GridData {
  const grid: GridData = {};
  for (const key of keys) {
    grid[key] = [{ ...tile }];
  }
  return grid;
}

test('route overlay follows roads between stops and closes the loop', () => {
  const grid = roadGrid(['0,0', '1,0', '2,0', '2,1', '2,2', '1,2', '0,2', '0,1']);
  const cells = traceBusRouteCells(grid, ['0,0', '2,0', '2,2']);
  const keys = cells.map(p => `${p.x},${p.y}`);
  expect(keys[0]).toBe('0,0');
  expect(keys).toContain('1,0');
  expect(keys).toContain('2,0');
  expect(keys).toContain('2,1');
  expect(keys).toContain('2,2');
  expect(keys[keys.length - 1]).toBe('0,0');
  expect(keys.filter(k => k === '5,5')).toEqual([]);
});

test('route overlay obeys lane connections and one-way direction', () => {
  const northSouth: GridData = {
    '0,0': [{ type: 'road-straight', rotation: 0 }],
    '1,0': [{ type: 'road-straight', rotation: 0 }],
    '0,1': [{ type: 'road-straight', rotation: 0 }],
  };
  expect(traceRoadLeg(northSouth, { x: 0, y: 0 }, { x: 1, y: 0 })).toEqual([
    { x: 0, y: 0 },
    { x: 1, y: 0 },
  ]);
  expect(isLegalRoadHop(northSouth, { x: 0, y: 0 }, { x: 1, y: 0 })).toBe(false);
  expect(isLegalRoadHop(northSouth, { x: 0, y: 0 }, { x: 0, y: 1 })).toBe(true);
  expect(traceRoadLeg(northSouth, { x: 0, y: 0 }, { x: 0, y: 1 })).toEqual([
    { x: 0, y: 0 },
    { x: 0, y: 1 },
  ]);

  const eastbound = roadGrid(['0,0', '1,0', '2,0'], { type: 'road-oneway-straight', rotation: 90 });
  expect(traceRoadLeg(eastbound, { x: 0, y: 0 }, { x: 2, y: 0 })).toEqual([
    { x: 0, y: 0 },
    { x: 1, y: 0 },
    { x: 2, y: 0 },
  ]);
  expect(traceRoadLeg(eastbound, { x: 2, y: 0 }, { x: 0, y: 0 })).toEqual([
    { x: 2, y: 0 },
    { x: 0, y: 0 },
  ]);

  const around: GridData = {};
  for (const key of ['0,0', '1,0', '2,0', '2,1', '1,1', '0,1']) {
    around[key] = [{
      type: key === '1,0' ? 'road-oneway-straight' : 'road-cross',
      rotation: key === '1,0' ? 90 : 0,
    }];
  }
  expect(traceRoadLeg(around, { x: 0, y: 0 }, { x: 2, y: 0 }).map(p => `${p.x},${p.y}`)).toEqual([
    '0,0', '1,0', '2,0',
  ]);
  const back = traceRoadLeg(around, { x: 2, y: 0 }, { x: 0, y: 0 }).map(p => `${p.x},${p.y}`);
  expect(back).toEqual(['2,0', '2,1', '1,1', '0,1', '0,0']);
  expect(back).not.toContain('1,0');
});

test('route overlay draws a direct segment when stops are not on a connected road', () => {
  const grid = roadGrid(['0,0', '4,4']);
  expect(traceRoadLeg(grid, { x: 0, y: 0 }, { x: 4, y: 4 })).toEqual([
    { x: 0, y: 0 },
    { x: 4, y: 4 },
  ]);
  expect(traceBusRouteCells(grid, ['3,1'])).toEqual([{ x: 3, y: 1 }]);
});

test('legacy single route becomes a stable Route 1', () => {
  const cfg = station({ busRoute: ['1,1', '2,2'] });
  const first = busRoutesOf(cfg);
  const second = busRoutesOf(cfg);
  expect(first).toHaveLength(1);
  expect(first[0].id).toBe('br-legacy-10,10');
  expect(first[0].name).toBe('Route 1');
  expect(first[0].number).toBe(1);
  expect(first[0].stops).toEqual(['1,1', '2,2']);
  expect(second[0].id).toBe(first[0].id);
});

test('a station keeps several routes and each bus takes one', () => {
  let cfg = station();
  const a = addBusRoute(cfg, 'Downtown');
  cfg = appendBusRouteStop(a.cfg, a.route.id, '3,1');
  cfg = appendBusRouteStop(cfg, a.route.id, '5,1');
  const b = addBusRoute(cfg, 'Uptown');
  cfg = appendBusRouteStop(b.cfg, b.route.id, '8,1');

  const routes = busRoutesOf(cfg);
  expect(routes.map(r => r.name)).toEqual(['Downtown', 'Uptown']);
  expect(routes[0].stops).toEqual(['3,1', '5,1']);
  expect(routes[1].stops).toEqual(['8,1']);
  // First route stays mirrored for older readers.
  expect(cfg.busRoute).toEqual(['3,1', '5,1']);

  const downtown = routes[0];
  const uptown = routes[1];
  const vehicles: Record<string, Vehicle> = {
    north: assignBusToRoute(bus({ id: 'north' }), downtown, '10,10'),
    south: assignBusToRoute(bus({ id: 'south' }), uptown, '10,10'),
  };
  expect(resolveBusRouteId(vehicles.north, routes)).toBe(downtown.id);
  expect(resolveBusRouteId(vehicles.south, routes)).toBe(uptown.id);
  expect(vehicles.north.busRoute).toEqual(['3,1', '5,1']);
  expect(vehicles.north.busRouteNumber).toBe(1);
  expect(vehicles.south.busRoute).toEqual(['8,1']);
  expect(vehicles.south.busRouteNumber).toBe(2);
  expect(vehicles.north.isMoving).toBe(false);
});

test('dragging a stop reorders the route and the bus keeps its current stop', () => {
  let cfg = withBusRoutes(station({ busFleetIds: ['north'] }), [
    { id: 'br-a', name: 'Downtown', number: 1, stops: ['1,0', '2,0', '3,0'] },
  ]);
  expect(busStopIndexForGap(0, 0)).toBe(0);
  expect(busStopIndexForGap(0, 3)).toBe(2);
  expect(busStopIndexForGap(2, 0)).toBe(0);
  expect(busStopIndexForGap(1, 1)).toBe(1);
  expect(busStopIndexForGap(1, 2)).toBe(1);
  cfg = moveBusRouteStop(cfg, 'br-a', 2, busStopIndexForGap(2, 0));
  expect(busRoutesOf(cfg)[0].stops).toEqual(['3,0', '1,0', '2,0']);
  const running = bus({
    id: 'north',
    busRouteId: 'br-a',
    busRoute: ['1,0', '2,0', '3,0'],
    busRouteIndex: 1,
    busPhase: 'route',
    isMoving: true,
    destination: { x: 2, y: 0 },
  });
  const synced = syncAssignedBuses(
    { north: running },
    '10,10',
    'br-a',
    busRoutesOf(cfg)[0].stops,
    1,
  );
  expect(synced.north.busRoute).toEqual(['3,0', '1,0', '2,0']);
  expect(synced.north.busRouteIndex).toBe(2);
  expect(synced.north.destination).toEqual({ x: 2, y: 0 });
});

test('editing one route updates only the buses assigned to it', () => {
  const downtown = { id: 'br-a', name: 'Downtown', stops: ['3,1'] };
  const uptown = { id: 'br-b', name: 'Uptown', stops: ['8,1'] };
  const cfg = withBusRoutes(station({ busFleetIds: ['north', 'south'] }), [downtown, uptown]);
  const running = bus({
    id: 'north',
    busRouteId: 'br-a',
    busRoute: ['3,1'],
    busRouteIndex: 0,
    busPhase: 'route',
    isMoving: true,
    destination: { x: 3, y: 1 },
  });
  const other = bus({
    id: 'south',
    busRouteId: 'br-b',
    busRoute: ['8,1'],
    busRouteIndex: 0,
    busPhase: 'route',
    isMoving: true,
    destination: { x: 8, y: 1 },
  });
  const nextCfg = appendBusRouteStop(cfg, 'br-a', '4,1');
  const synced = syncAssignedBuses(
    { north: running, south: other },
    '10,10',
    'br-a',
    busRoutesOf(nextCfg)[0].stops,
  );
  expect(synced.north.busRoute).toEqual(['3,1', '4,1']);
  expect(synced.north.destination).toEqual({ x: 3, y: 1 });
  expect(synced.south.busRoute).toEqual(['8,1']);
  expect(synced.south.destination).toEqual({ x: 8, y: 1 });
});

test('deleting a route clears only that route’s buses', () => {
  const vehicles = releaseBusesFromRoute(
    {
      north: bus({ id: 'north', busRouteId: 'br-a', busRoute: ['3,1'], busPhase: 'route', isMoving: true }),
      south: bus({ id: 'south', busRouteId: 'br-b', busRoute: ['8,1'], busPhase: 'route', isMoving: true }),
    },
    'br-a',
  );
  expect(vehicles.north.busRouteId).toBeUndefined();
  expect(vehicles.north.busRoute).toBeUndefined();
  expect(vehicles.north.busPhase).toBeUndefined();
  expect(vehicles.north.isMoving).toBe(false);
  expect(vehicles.north.busStationKey).toBe('10,10');
  expect(vehicles.south.busRouteId).toBe('br-b');
  expect(vehicles.south.isMoving).toBe(true);
});

test('route numbers stay unique and copy onto the assigned bus', () => {
  let cfg = station();
  const first = addBusRoute(cfg, 'Local');
  cfg = first.cfg;
  const second = addBusRoute(cfg, 'Cross');
  cfg = second.cfg;
  expect(busRoutesOf(cfg).map(r => r.number)).toEqual([1, 2]);

  cfg = setBusRouteNumber(cfg, first.route.id, 12);
  expect(busRoutesOf(cfg).find(r => r.id === first.route.id)?.number).toBe(12);
  const blocked = setBusRouteNumber(cfg, second.route.id, 12);
  expect(blocked).toBe(cfg);
  expect(busRoutesOf(cfg).find(r => r.id === second.route.id)?.number).toBe(2);

  const local = busRoutesOf(cfg)[0];
  const assigned = assignBusToRoute(bus({ id: 'north' }), local, '10,10');
  expect(assigned.busRouteNumber).toBe(12);
});

test('a rider changes routes when one line does not reach the destination', () => {
  const routes: CatalogRoute[] = [
    { stationKey: '0,2', id: 'r1', number: 1, name: 'Local', stops: ['2,0', '9,0', '10,0'] },
    { stationKey: '0,2', id: 'r2', number: 12, name: 'Express', stops: ['9,0', '16,0'] },
  ];
  const legs = planBusJourney({ x: 0, y: 0 }, '17,0', routes);
  expect(legs).toEqual([
    { routeId: 'r1', routeNumber: 1, boardKey: '2,0', alightKey: '9,0' },
    { routeId: 'r2', routeNumber: 12, boardKey: '9,0', alightKey: '16,0' },
  ]);
});

test('a bus with a matching stop list picks up the legacy route id', () => {
  const routes = busRoutesOf(station({ busRoute: ['5,5', '6,5'] }));
  const stamped = stampRouteIds(
    {
      old: bus({ id: 'old', busRoute: ['5,5', '6,5'], busRouteIndex: 1 }),
    },
    ['old'],
    routes,
    '10,10',
  );
  expect(stamped.old.busRouteId).toBe('br-legacy-10,10');
  expect(stamped.old.busRouteIndex).toBe(1);
  const gone = deleteBusRoute(station({ busRoutes: routes, busRoute: ['5,5', '6,5'] }), routes[0].id);
  expect(busRoutesOf(gone)).toEqual([]);
  expect(gone.busRoute).toEqual([]);
});
