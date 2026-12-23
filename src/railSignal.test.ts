import assert from 'node:assert/strict';
import test from 'node:test';
import type { GridData, GridTile, TrafficControl, Vehicle } from './types';
import {
  advanceLightPhase,
  clampProgressForRedLight,
  coordinateLightGroup,
  createRailSignal,
  createStoplight,
  cycleLightPhase,
  normalizeTraffic,
  shouldStopForLight,
} from './traffic';
import { signalHoldContext } from './vehicleShapes';
import { activeCrossingKeys, crossingStopLimit } from './railCrossing';

function tile(type: GridTile['type'], rotation = 0): GridTile {
  return { type, rotation };
}

function veh(partial: Partial<Vehicle> & Pick<Vehicle, 'type'>): Vehicle {
  return {
    id: partial.id ?? 'v',
    x: 0,
    y: 0,
    heading: 0,
    lane: 0,
    progress: 0.15,
    color: '#fff',
    zIndex: 0,
    isMoving: true,
    ...partial,
  };
}

function railLine(fromY: number, toY: number, crossingY?: number): GridData {
  const grid: GridData = {};
  const lo = Math.min(fromY, toY);
  const hi = Math.max(fromY, toY);
  for (let y = lo; y <= hi; y++) {
    grid[`1,${y}`] = [tile(y === crossingY ? 'rail-road-crossing' : 'rail-straight')];
  }
  return grid;
}

test('rail signals cycle red and green only', () => {
  assert.equal(cycleLightPhase('red', true), 'green');
  assert.equal(cycleLightPhase('green', true), 'red');
  assert.equal(cycleLightPhase('yellow', true), 'green');
  assert.equal(cycleLightPhase('green'), 'yellow');

  const normalized = normalizeTraffic({
    controls: {
      'stoplight:1': { ...createRailSignal('0,0', 0, 1), phase: 'yellow', yellowMs: 2000, lane: 1 },
    },
  });
  const light = normalized.controls['stoplight:1'];
  assert.equal(light.kind, 'stoplight');
  if (light.kind !== 'stoplight') return;
  assert.equal(light.phase, 'red');
  assert.equal(light.yellowMs, 0);
  assert.equal(light.lane, 0);
  assert.equal(light.rail, true);

  const started = { ...light, phase: 'red' as const, phaseStartedAt: 0, redMs: 1000 };
  const next = advanceLightPhase(started, 1000);
  assert.equal(next && next.kind === 'stoplight' && next.phase, 'green');
});

test('linking road lights does not assign yellow to a rail signal', () => {
  const rail = createRailSignal('0,0', 0, 1);
  const north = { ...createStoplight('1,0', 0, 1, 2), groupId: 'g' };
  const east = { ...createStoplight('1,0', 90, 1, 3), groupId: 'g' };
  const railGrouped = { ...rail, groupId: 'g' };
  const out = coordinateLightGroup([railGrouped, north, east], 'g');
  const kept = out.find(c => c.kind === 'stoplight' && c.rail);
  assert.ok(kept && kept.kind === 'stoplight');
  if (!kept || kept.kind !== 'stoplight') return;
  assert.equal(kept.yellowMs, 0);
  assert.equal(kept.phase, 'red');
  const eastOut = out.find(c => c.kind === 'stoplight' && c.id === 3);
  assert.ok(eastOut && eastOut.kind === 'stoplight' && eastOut.phase === 'red');
});

test('a train stops for a red rail signal and proceeds on green', () => {
  const grid: GridData = {
    '0,0': [tile('rail-straight')],
    '0,-1': [tile('rail-straight')],
  };
  const red = normalizeTraffic({ controls: { 'stoplight:1': createRailSignal('0,0', 0, 1) } });
  const train = veh({ type: 'train', heading: 0, progress: 0.1 });
  const ctx = signalHoldContext(train, grid['0,0'][0], grid);
  assert.equal(shouldStopForLight(train, red, ctx), false);
  const held = clampProgressForRedLight(train, 0.8, red, ctx);
  assert.equal(held.mustStop, true);
  assert.ok(held.progress > 0.2 && held.progress < 0.45);

  const greenLight = red.controls['stoplight:1'] as Extract<TrafficControl, { kind: 'stoplight' }>;
  const green = normalizeTraffic({
    controls: { 'stoplight:1': { ...greenLight, phase: 'green' } },
  });
  const released = clampProgressForRedLight(train, 0.8, green, ctx);
  assert.equal(released.mustStop, false);
  assert.equal(released.progress, 0.8);
  assert.equal(shouldStopForLight({ ...train, progress: 0.5 }, green, ctx), false);
});

test('a car ignores a rail signal and a train ignores a road stoplight', () => {
  const railGrid: GridData = { '0,0': [tile('rail-straight')], '0,-1': [tile('rail-straight')] };
  const rail = normalizeTraffic({ controls: { 'stoplight:1': createRailSignal('0,0', 0, 1) } });
  const car = veh({ type: 'car', heading: 0, lane: 1, progress: 0.1 });
  const carCtx = signalHoldContext(car, railGrid['0,0'][0], railGrid);
  assert.equal(shouldStopForLight({ ...car, progress: 0.5 }, rail, carCtx), false);
  const carRoll = clampProgressForRedLight(car, 0.9, rail, carCtx);
  assert.equal(carRoll.mustStop, false);
  assert.equal(carRoll.progress, 0.9);

  const roadGrid: GridData = { '0,0': [tile('road-straight')], '0,-1': [tile('road-straight')] };
  const road = normalizeTraffic({ controls: { 'stoplight:2': createStoplight('0,0', 0, 1, 2) } });
  const train = veh({ type: 'train', heading: 0, progress: 0.1 });
  const trainCtx = signalHoldContext(train, roadGrid['0,0'][0], roadGrid);
  assert.equal(shouldStopForLight({ ...train, progress: 0.6 }, road, trainCtx), false);
  const trainRoll = clampProgressForRedLight(train, 0.9, road, trainCtx);
  assert.equal(trainRoll.mustStop, false);
  assert.equal(trainRoll.progress, 0.9);
});

test('crossing lamps follow a train that is approaching, occupying, or leaving', () => {
  const grid = railLine(0, 6, 2);
  const toward = veh({ id: 'near', type: 'train', x: 1, y: 0, heading: 180, progress: 0.5 });
  assert.equal(activeCrossingKeys(grid, { near: toward }).has('1,2'), true);

  const away = veh({ id: 'away', type: 'train', x: 1, y: 4, heading: 180, progress: 0.5 });
  assert.equal(activeCrossingKeys(grid, { away }).has('1,2'), false);

  const onIt = veh({ id: 'on', type: 'train', x: 1, y: 2, heading: 0, progress: 0.5 });
  assert.equal(activeCrossingKeys(grid, { on: onIt }).has('1,2'), true);

  const far = veh({ id: 'far', type: 'train', x: 1, y: 6, heading: 0, progress: 0.5 });
  assert.equal(activeCrossingKeys(grid, { far }).has('1,2'), false);

  const dragging = veh({
    id: 'drag',
    type: 'train',
    x: 1,
    y: 3,
    heading: 180,
    progress: 0.5,
    railcars: ['boxcar'],
  });
  assert.equal(activeCrossingKeys(grid, { drag: dragging }).has('1,2'), true);
});

test('road vehicles stop before an active crossing and finish once they are on it', () => {
  const grid = railLine(0, 4, 2);
  grid['0,2'] = [tile('road-straight', 90)];
  grid['2,2'] = [tile('road-straight', 90)];
  const train = veh({ id: 't', type: 'train', x: 1, y: 0, heading: 180, progress: 0.5 });
  const vehicles = { t: train };
  const car = veh({ type: 'car', x: 0, y: 2, heading: 90, lane: 1, progress: 0.2 });
  const limit = crossingStopLimit(car, grid, vehicles);
  assert.ok(limit != null && limit > 0.6 && limit < 0.85);

  const quiet = crossingStopLimit(car, grid, {
    t: veh({ id: 't', type: 'train', x: 1, y: 6, heading: 180, progress: 0.5 }),
  });
  assert.equal(quiet, null);

  const onCrossing = veh({ type: 'car', x: 1, y: 2, heading: 90, lane: 1, progress: 0.4 });
  assert.equal(crossingStopLimit(onCrossing, grid, vehicles), null);

  const engine = veh({ type: 'fire-truck', x: 0, y: 2, heading: 90, progress: 0.2 });
  assert.ok(crossingStopLimit(engine, grid, vehicles) != null);

  const trainLimit = crossingStopLimit(
    veh({ type: 'train', x: 0, y: 2, heading: 90, progress: 0.2 }),
    grid,
    vehicles,
  );
  assert.equal(trainLimit, null);
});
