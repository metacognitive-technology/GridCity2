import assert from 'node:assert/strict';
import test from 'node:test';
import { busServiceSkipsKinematics } from './bus';

test('a bus held for pedestrians still reaches the resume check', () => {
  assert.equal(
    busServiceSkipsKinematics({ busPhase: 'route', isMoving: false, trafficStopReason: 'pedestrian' }),
    false,
  );
  assert.equal(
    busServiceSkipsKinematics({ busPhase: 'route', isMoving: false, trafficStopUntil: 1 }),
    false,
  );
  assert.equal(busServiceSkipsKinematics({ busPhase: 'boarding', isMoving: false }), true);
  assert.equal(busServiceSkipsKinematics({ busPhase: 'refueling', isMoving: false }), true);
  assert.equal(busServiceSkipsKinematics({ busPhase: 'route', isMoving: false }), true);
  assert.equal(busServiceSkipsKinematics({ busPhase: 'route', isMoving: true }), false);
});
