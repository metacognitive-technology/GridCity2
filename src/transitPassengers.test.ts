import assert from 'node:assert/strict';
import test from 'node:test';
import type { GridData, GridTile, Person, Vehicle } from './types';
import { straightPose } from './vehicleTrajectory';
import {
  advanceWalkingPerson,
  beginWalkTrip,
  exchangeTrainPassengers,
  getPersonMapPlacement,
  isOnRoadAsphalt,
  shouldYieldToPedestrians,
  simulatePersonStep,
  startPersonTravel,
  tickPeopleSimulation,
  trainStationAnchorAt,
  trainPlatformAligned,
  trainPlatformHalt,
  firstPassengerCarPullPx,
} from './people';

function tile(type: GridTile['type'], rotation = 0): GridTile {
  return { type, rotation };
}

function person(partial: Partial<Person> & Pick<Person, 'id' | 'location'>): Person {
  return {
    firstName: 'Ada',
    lastName: 'Lane',
    ageYears: 30,
    ageUpdatedAt: 0,
    sex: 'f',
    familyId: 'fam',
    homeKey: '0,0',
    health: 'healthy',
    ...partial,
  };
}

function bus(partial: Partial<Vehicle> = {}): Vehicle {
  return {
    id: 'bus-1',
    x: 0,
    y: 0,
    heading: 0,
    lane: 1,
    progress: 0.8,
    color: '#2563eb',
    zIndex: 0,
    type: 'bus',
    destination: { x: 0, y: -1 },
    busRoute: ['0,-1'],
    isMoving: true,
    ...partial,
  };
}

test('a bus does not yield to people waiting on its stop', () => {
  const grid: GridData = {
    '0,0': [tile('road-straight')],
    '0,-1': [tile('road-bus-stop')],
    '1,0': [tile('road-straight')],
  };
  const waiting = person({
    id: 'rider',
    activity: 'waiting_bus',
    location: { kind: 'outdoor', atKey: '0,-1', ox: 0.5, oy: 0.5 },
  });
  assert.equal(shouldYieldToPedestrians(bus(), { rider: waiting }, grid), false);

  const crossing = person({
    id: 'walker',
    location: { kind: 'walking', x: 0.5, y: 0.5, path: [], pathIndex: 0, crossing: true },
  });
  assert.equal(shouldYieldToPedestrians(bus(), { walker: crossing }, grid), true);
});

test('driver and passenger icons hide until they leave the vehicle', () => {
  const grid: GridData = {};
  const vehicle = bus({ id: 'car-1', type: 'car', x: 3, y: 4 });
  const driver = person({
    id: 'driver',
    location: { kind: 'vehicle', vehicleId: 'car-1', seat: 'driver' },
  });
  const rider = person({
    id: 'rider',
    location: { kind: 'vehicle', vehicleId: 'car-1', seat: 'passenger' },
  });
  const vehicles = { 'car-1': vehicle };
  const driverPlace = getPersonMapPlacement(driver, grid, vehicles);
  const riderPlace = getPersonMapPlacement(rider, grid, vehicles);
  assert.equal(driverPlace.visible, false);
  assert.equal(driverPlace.inVehicle, true);
  assert.equal(riderPlace.visible, false);
  assert.equal(riderPlace.inVehicle, true);
  assert.equal(riderPlace.x, 3.5);
  assert.equal(riderPlace.y, 4.5);
});

test('a walker arriving at a bus stop stays on one curb', () => {
  const grid: GridData = {
    '0,0': [tile('road-straight')],
    '0,1': [tile('road-straight')],
    '0,2': [tile('road-bus-stop')],
    '0,3': [tile('road-straight')],
    '5,1': [tile('road-bus-stop', 90)],
    '4,1': [tile('road-straight', 90)],
    '6,1': [tile('road-straight', 90)],
  };
  const walker = person({
    id: 'walker',
    activity: 'walking',
    travelIntent: {
      purpose: 'work',
      destinationKey: '4,0',
      transport: 'walk',
      leg: 'to-bus-stop',
      viaKey: '0,2',
      alightKey: '0,4',
    },
    location: {
      kind: 'walking',
      x: 0.12,
      y: 0.5,
      path: [
        { x: 0, y: 0 },
        { x: 0, y: 1 },
        { x: 0, y: 2 },
      ],
      pathIndex: 0,
      destKey: '0,2',
    },
  });

  let stepped = walker;
  const samples: number[] = [];
  for (let i = 0; i < 40 && stepped.location.kind === 'walking'; i++) {
    stepped = advanceWalkingPerson(stepped, grid, null, 1_000 + i, 0.11);
    if (stepped.location.kind === 'walking') samples.push(stepped.location.x);
  }
  assert.notEqual(stepped.location.kind, 'walking');
  assert.equal(stepped.activity, 'waiting_bus');
  assert.equal(stepped.location.kind, 'outdoor');
  if (stepped.location.kind !== 'outdoor') return;
  assert.ok(stepped.location.ox < 0.5, `west curb, ox=${stepped.location.ox}`);
  assert.equal(isOnRoadAsphalt(grid, stepped.location.ox, 2 + (stepped.location.oy ?? 0.5)), false);
  // The old target flipped across the center every step and never finished.
  assert.ok(samples.every(x => x < 0.5), samples.map(x => x.toFixed(3)).join(','));

  let east = person({
    id: 'east',
    activity: 'walking',
    travelIntent: {
      purpose: 'work',
      destinationKey: '8,1',
      transport: 'walk',
      leg: 'to-bus-stop',
      viaKey: '5,1',
      alightKey: '8,1',
    },
    location: {
      kind: 'walking',
      x: 4.5,
      y: 1.12,
      path: [
        { x: 4, y: 1 },
        { x: 5, y: 1 },
      ],
      pathIndex: 0,
      destKey: '5,1',
    },
  });
  for (let i = 0; i < 40 && east.location.kind === 'walking'; i++) {
    east = advanceWalkingPerson(east, grid, null, 2_000 + i, 0.11);
  }
  assert.equal(east.location.kind, 'outdoor');
  if (east.location.kind !== 'outdoor') return;
  assert.ok(east.location.oy < 0.5, `north curb of an east-west stop, oy=${east.location.oy}`);
  assert.equal(isOnRoadAsphalt(grid, 5 + (east.location.ox ?? 0.5), 1 + east.location.oy), false);
});

test('a rider walking off a bus stop stays off the next lane', () => {
  const grid: GridData = {
    '0,3': [tile('road-straight')],
    '0,2': [tile('road-bus-stop')],
    '0,1': [tile('road-straight')],
    '0,0': [tile('road-straight')],
    '1,1': [tile('building-store')],
    '-1,1': [tile('building-office')],
  };
  const departed = bus({
    x: 0,
    y: 1,
    progress: 0.2,
    heading: 0,
    destination: { x: 0, y: 0 },
    busRoute: ['0,3', '0,2', '0,0'],
  });
  for (const dest of ['1,1', '-1,1']) {
    const rider = person({
      id: 'rider',
      activity: 'commuting',
      location: { kind: 'outdoor', atKey: '0,2', ox: 0.26, oy: 0.12 },
      travelIntent: {
        purpose: 'work',
        destinationKey: dest,
        transport: 'walk',
        leg: 'from-bus',
      },
    });
    const started = beginWalkTrip(rider, rider.travelIntent!, grid, null, { 'bus-1': departed }, 0);
    assert.ok(started, dest);
    let walker = started!;
    for (let i = 0; i < 50 && walker.location.kind === 'walking'; i++) {
      const loc = walker.location;
      if (Math.floor(loc.x) === 0 && Math.floor(loc.y) === 1) {
        assert.equal(isOnRoadAsphalt(grid, loc.x, loc.y), false, `${dest} at ${loc.x},${loc.y}`);
      }
      assert.equal(shouldYieldToPedestrians(departed, { rider: walker }, grid), false, dest);
      walker = advanceWalkingPerson(walker, grid, null, i, 0.11);
    }
    assert.notEqual(walker.location.kind, 'walking', dest);
  }
});

test('a walker crossing onto a side street still enters the roadway', () => {
  const grid: GridData = {
    '0,0': [tile('road-straight')],
    '0,1': [tile('road-straight')],
    '1,1': [tile('road-straight', 90)],
  };
  const walker = person({
    id: 'walker',
    location: { kind: 'outdoor', atKey: '0,0', ox: 0.12, oy: 0.5 },
    travelIntent: { purpose: 'work', destinationKey: '1,1', transport: 'walk' },
  });
  const started = beginWalkTrip(walker, walker.travelIntent!, grid, null, {}, 0);
  assert.ok(started);
  let stepped = started!;
  let crossed = false;
  for (let i = 0; i < 40 && stepped.location.kind === 'walking'; i++) {
    const loc = stepped.location;
    if (isOnRoadAsphalt(grid, loc.x, loc.y)) crossed = true;
    stepped = advanceWalkingPerson(stepped, grid, null, i, 0.11);
  }
  assert.equal(crossed, true);
});

test('people walk half the previous step', () => {
  const grid: GridData = {
    '0,0': [tile('road-straight', 90)],
    '4,0': [tile('road-straight', 90)],
  };
  const walker = person({
    id: 'walker',
    location: {
      kind: 'walking',
      x: 0.2,
      y: 0.5,
      path: [{ x: 4, y: 0 }],
      pathIndex: 0,
    },
  });
  const slow = advanceWalkingPerson(walker, grid, null, 0);
  const fast = advanceWalkingPerson(walker, grid, null, 0, 0.4);
  assert.equal(slow.location.kind, 'walking');
  assert.equal(fast.location.kind, 'walking');
  if (slow.location.kind !== 'walking' || fast.location.kind !== 'walking') return;
  const slowDx = slow.location.x - 0.2;
  const fastDx = fast.location.x - 0.2;
  assert.ok(fastDx > 0.3);
  assert.ok(Math.abs(slowDx * 2 - fastDx) < 0.02);
});

test('train passengers board and step off only at the station', () => {
  const grid: GridData = {
    '2,2': [tile('building-station')],
    '2,3': [tile('rail-straight')],
    '8,8': [tile('building-station')],
    '8,9': [tile('rail-straight')],
  };
  const now = 1_000_000;
  const train: Vehicle = {
    id: 'train-1',
    x: 2,
    y: 3,
    heading: 180,
    lane: 0,
    progress: 0.4,
    color: '#111',
    zIndex: 0,
    type: 'train',
    isMoving: false,
    trainStopUntil: now + 4000,
    trainServedAnchor: '2,2',
  };
  assert.equal(trainStationAnchorAt(train, grid), '2,2');

  const waiting = person({
    id: 'wait',
    activity: 'waiting_train',
    location: { kind: 'outdoor', atKey: '2,2', ox: 0.5, oy: 0.5 },
    travelIntent: {
      purpose: 'work',
      destinationKey: '9,9',
      transport: 'train',
      leg: 'to-train-station',
      viaKey: '2,2',
      alightKey: '8,8',
    },
  });
  const alighting = person({
    id: 'off',
    location: { kind: 'vehicle', vehicleId: 'train-1', seat: 'passenger' },
    travelIntent: {
      purpose: 'work',
      destinationKey: '1,1',
      transport: 'train',
      leg: 'train-ride',
      viaKey: '8,8',
      alightKey: '2,2',
    },
  });
  const staying = person({
    id: 'stay',
    location: { kind: 'vehicle', vehicleId: 'train-1', seat: 'passenger' },
    travelIntent: {
      purpose: 'work',
      destinationKey: '9,9',
      transport: 'train',
      leg: 'train-ride',
      viaKey: '2,2',
      alightKey: '8,8',
    },
  });
  const people = { wait: waiting, off: alighting, stay: staying };
  const next = exchangeTrainPassengers(people, train, '2,2', grid, now);
  assert.equal(next.wait.location.kind, 'vehicle');
  assert.equal(next.wait.travelIntent?.leg, 'train-ride');
  assert.equal(next.off.location.kind, 'outdoor');
  assert.equal(next.off.travelIntent?.leg, 'from-train');
  assert.equal(next.stay.location.kind, 'vehicle');
  assert.equal(next.stay.travelIntent?.alightKey, '8,8');

  const away: Vehicle = { ...train, x: 20, y: 20 };
  assert.equal(trainStationAnchorAt(away, grid), null);
  const skipped = exchangeTrainPassengers(people, away, '2,2', grid, now);
  assert.equal(skipped, people);
});

test('the engine stops past the station rail so the first passenger car meets the deck', () => {
  const grid: GridData = {
    '2,2': [tile('building-station')],
    '1,3': [tile('rail-straight', 90)],
    '2,3': [tile('rail-straight', 90)],
    '3,3': [tile('rail-straight', 90)],
    '4,3': [tile('rail-straight', 90)],
  };
  const pull = firstPassengerCarPullPx(['passenger']);
  assert.equal(pull, 49);
  const east = bus({
    id: 'train-1',
    type: 'train',
    x: 2,
    y: 3,
    heading: 90,
    progress: 0.5,
    isMoving: true,
    railcars: ['passenger'],
  });
  const halt = trainPlatformHalt(east, '2,2', grid);
  assert.ok(halt);
  assert.equal(halt.stopX, 2);
  assert.equal(halt.stopY, 3);
  assert.equal(halt.x, 3);
  assert.equal(halt.y, 3);
  assert.ok(Math.abs(halt.progress - (0.5 + 49 / 64 - 1)) < 1e-9);

  assert.equal(trainPlatformAligned(east, '2,2', grid), false);
  const early = { ...east, x: 3, y: 3, progress: halt.progress - 0.05 };
  assert.equal(trainPlatformAligned(early, '2,2', grid), false);
  const parked = { ...east, x: halt.x, y: halt.y, progress: halt.progress };
  assert.equal(trainPlatformAligned(parked, '2,2', grid), true);
  assert.equal(trainStationAnchorAt(parked, grid), '2,2');

  const pose = straightPose(halt.x, halt.y, 90, 0, halt.progress);
  assert.ok(Math.abs(pose.posX - 49 - (2 + 0.5) * 64) < 0.51, `car x ${pose.posX - 49}`);
  assert.ok(Math.abs(pose.posY - (3 + 0.5) * 64) < 0.51, `car y ${pose.posY}`);

  const west = trainPlatformHalt({ ...east, heading: 270 }, '2,2', grid);
  assert.ok(west);
  assert.equal(west.x, 1);
  assert.equal(west.y, 3);

  const second = trainPlatformHalt({ ...east, railcars: ['boxcar', 'passenger'] }, '2,2', grid);
  assert.ok(second);
  assert.equal(second.x, 4);
  assert.equal(second.y, 3);

  const stub: GridData = {
    '2,2': [tile('building-station')],
    '2,3': [tile('rail-straight', 90)],
  };
  assert.equal(trainPlatformHalt(east, '2,2', stub), null);
  assert.equal(trainPlatformAligned(east, '2,2', stub), true);

  const freight = { ...east, railcars: ['boxcar'] as Vehicle['railcars'] };
  assert.equal(trainPlatformHalt(freight, '2,2', grid), null);
  assert.equal(trainPlatformAligned(freight, '2,2', grid), true);
});

test('a train rider walks to the nearest station, waits, then walks on from the station by the destination', () => {
  const grid: GridData = {
    '0,0': [tile('building-home')],
    '1,0': [tile('road-straight')],
    '2,0': [tile('building-station')],
    '2,1': [tile('rail-straight')],
    '3,0': [tile('road-straight')],
    '4,0': [tile('road-straight')],
    '5,0': [tile('building-station')],
    '6,0': [tile('building-factory')],
  };
  const now = Date.now();
  const rider = person({
    id: 'ada',
    travelPreference: 'train',
    workplaceKey: '6,0',
    location: { kind: 'home', homeKey: '0,0' },
    activity: 'home',
  });
  const car = bus({ id: 'car-1', type: 'car', x: 0, y: 0, homeKey: '0,0', isMoving: false, destination: null });
  const ctx = {
    grid,
    buildings: {},
    vehicles: { 'car-1': car },
    people: { ada: rider },
    traffic: null,
  };
  const started = startPersonTravel(
    rider,
    { purpose: 'work', destinationKey: '6,0', transport: 'train' },
    now,
    ctx,
  );
  assert.equal(started.person.location.kind, 'walking');
  if (started.person.location.kind !== 'walking') return;
  assert.equal(started.person.location.destKey, '2,0');
  assert.equal(started.person.travelIntent?.viaKey, '2,0');
  assert.equal(started.person.travelIntent?.alightKey, '5,0');
  assert.equal(started.person.travelIntent?.leg, 'to-train-station');
  assert.equal(started.person.travelIntent?.destinationKey, '6,0');
  assert.equal(started.vehicleDestination, undefined);

  const waiting = simulatePersonStep(
    {
      ...started.person,
      location: { kind: 'outdoor', atKey: '2,0', ox: 0.5, oy: 0.2 },
      activity: 'commuting',
    },
    now,
    ctx,
  );
  assert.equal(waiting.person.activity, 'waiting_train');
  assert.equal(waiting.person.location.kind, 'outdoor');
  assert.equal(waiting.person.travelIntent?.leg, 'to-train-station');
  assert.equal(waiting.vehicleDestination, undefined);

  const train = bus({
    id: 'train-1',
    type: 'train',
    x: 2,
    y: 1,
    isMoving: false,
    destination: null,
    trainStopUntil: now + 4000,
    trainServedAnchor: '2,0',
  });
  const held = simulatePersonStep(waiting.person, now, {
    ...ctx,
    vehicles: { ...ctx.vehicles, 'train-1': train },
  });
  assert.equal(held.person.activity, 'waiting_train');
  assert.equal(held.person.location.kind, 'outdoor');
  assert.equal(held.vehicleDestination, undefined);

  const boarded = exchangeTrainPassengers({ ada: waiting.person }, train, '2,0', grid, now).ada;
  assert.equal(boarded.location.kind, 'vehicle');
  assert.equal(boarded.travelIntent?.leg, 'train-ride');
  assert.equal(boarded.travelIntent?.alightKey, '5,0');

  const off = exchangeTrainPassengers(
    { ada: boarded },
    { ...train, x: 5, y: 0, trainServedAnchor: '5,0' },
    '5,0',
    grid,
    now,
  ).ada;
  assert.equal(off.travelIntent?.leg, 'from-train');
  const walked = simulatePersonStep(off, now, ctx);
  assert.equal(walked.person.location.kind, 'walking');
  if (walked.person.location.kind !== 'walking') return;
  assert.equal(walked.person.location.destKey, '6,0');
  assert.equal(walked.person.travelIntent?.leg, 'from-train');
  assert.equal(walked.vehicleDestination, undefined);
});

test('a robotaxi lets passengers out on the nearest road when the building is behind the rails', () => {
  const grid: GridData = {
    '0,0': [tile('building-taxi-station')],
    '1,0': [tile('road-straight')],
    '1,1': [tile('rail-straight')],
    '1,2': [tile('rail-straight')],
    '1,3': [tile('building-factory')],
  };
  const now = 1_700_000_000_000;
  const rider = person({
    id: 'ada',
    ageUpdatedAt: now,
    activity: 'commuting',
    workplaceKey: '1,3',
    location: { kind: 'vehicle', vehicleId: 'cab', seat: 'passenger' },
    travelIntent: { purpose: 'work', destinationKey: '1,3', transport: 'taxi' },
    taxiRideId: 'ride-1',
  });
  const taxi = bus({
    id: 'cab',
    type: 'taxi',
    x: 1,
    y: 0,
    heading: 90,
    isMoving: false,
    destination: null,
    progress: 0.5,
    passengerIds: ['ada'],
  });
  const economy = {
    itemDefs: [],
    buildings: {
      '0,0': {
        anchorKey: '0,0',
        role: 'taxi-station' as const,
        inventory: {},
        taxiFleetIds: ['cab'],
        activeTaxiRides: [{
          id: 'ride-1',
          taxiId: 'cab',
          passengerId: 'ada',
          phase: 'to_dropoff' as const,
          pickupKey: '3,-1',
          destinationKey: '1,3',
          purpose: 'work' as const,
          startedAt: now,
        }],
      },
    },
    showInventoryLabels: false,
    showCargoLabels: false,
    economyPaused: false,
    people: { ada: rider },
    families: {},
  };
  const { economy: nextEco, vehicles } = tickPeopleSimulation(
    economy,
    { cab: taxi },
    grid,
    now,
    null,
    { realNow: now },
  );
  assert.equal(nextEco.people.ada.location.kind, 'building');
  if (nextEco.people.ada.location.kind === 'building') {
    assert.equal(nextEco.people.ada.location.buildingKey, '1,3');
  }
  assert.equal(nextEco.people.ada.activity, 'working');
  assert.equal(nextEco.buildings['0,0'].activeTaxiRides?.length, 0);
  assert.equal(vehicles.cab.passengerIds?.length, 0);
  assert.equal(vehicles.cab.parkOnNextLot, true);
});

test('a failed walk on a bus stop stands on the curb instead of the lane', () => {
  const grid: GridData = {
    '-1,-2': [tile('road-bus-stop')],
    '1,-6': [tile('building-store')],
  };
  const now = 1_700_000_000_000;
  const stuck = person({
    id: 'ada',
    ageUpdatedAt: now,
    activity: 'idle',
    location: { kind: 'outdoor', atKey: '-1,-2', ox: 0.26, oy: 0.12 },
    travelIntent: {
      purpose: 'work',
      destinationKey: '1,-6',
      transport: 'walk',
      leg: 'from-train',
    },
  });
  assert.equal(isOnRoadAsphalt(grid, -1 + 0.26, -2 + 0.12), true);
  const patch = startPersonTravel(stuck, stuck.travelIntent!, now, {
    grid,
    buildings: {},
    vehicles: {},
    people: { ada: stuck },
    traffic: null,
  });
  assert.equal(patch.person.activity, 'idle');
  assert.equal(patch.person.location.kind, 'outdoor');
  if (patch.person.location.kind !== 'outdoor') return;
  const { ox, oy } = patch.person.location;
  assert.equal(isOnRoadAsphalt(grid, -1 + (ox ?? 0.5), -2 + (oy ?? 0.5)), false);
});

test('a robotaxi at the start of a tile does not yield to someone on the next tile', () => {
  const grid: GridData = {
    '-1,-3': [tile('road-straight')],
    '-1,-2': [tile('road-bus-stop')],
  };
  const taxi = bus({
    id: 'cab',
    type: 'taxi',
    x: -1,
    y: -3,
    heading: 180,
    progress: 0.077,
    isMoving: false,
    destination: { x: 3, y: 1 },
  });
  const blocking = person({
    id: 'ada',
    activity: 'idle',
    location: { kind: 'outdoor', atKey: '-1,-2', ox: 0.26, oy: 0.12 },
  });
  assert.equal(isOnRoadAsphalt(grid, -0.74, -1.88), true);
  assert.equal(shouldYieldToPedestrians(taxi, { ada: blocking }, grid), false);
  assert.equal(
    shouldYieldToPedestrians({ ...taxi, progress: 0.9 }, { ada: blocking }, grid),
    true,
  );
});
