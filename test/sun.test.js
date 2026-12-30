import test from 'node:test';
import assert from 'node:assert/strict';
import { nycDate, sunAt, sunTimes, shadowOffset, isShaded, nextChange } from '../src/sun.js';

test('New York time converts in winter and summer', () => {
  assert.equal(nycDate('2026-12-30', 720).toISOString(), '2026-12-30T17:00:00.000Z');
  assert.equal(nycDate('2027-06-21', 720).toISOString(), '2027-06-21T16:00:00.000Z');
});

test('winter noon sun is low and in the south', () => {
  const s = sunAt(nycDate('2026-12-30', 715));
  assert.ok(s.altitude > 25 && s.altitude < 27, `altitude ${s.altitude}`);
  assert.ok(Math.abs(s.azimuth - 180) < 2, `azimuth ${s.azimuth}`);
});

test('sunset in late December is about 4:39 PM', () => {
  const diff = Math.abs(sunTimes('2026-12-30').sunset - nycDate('2026-12-30', 999));
  assert.ok(diff < 3 * 60000);
});

test('shadows point away from the sun', () => {
  const [east, north] = shadowOffset(10, { azimuth: 180, altitude: 45 });
  assert.ok(Math.abs(east) < 1e-9 && Math.abs(north - 10) < 1e-9);
  assert.ok(shadowOffset(10, { azimuth: 90, altitude: 30 })[0] < 0); // morning sun throws shadows west
  assert.equal(shadowOffset(10, { azimuth: 90, altitude: -1 }), null);
});

const block = [{ ring: [[-10, -10], [10, -10], [10, 0], [-10, 0]], height: 20 }];
const south = { azimuth: 180, altitude: 45 };

test('spot just north of a building is shaded, others are sunny', () => {
  assert.equal(isShaded([0, 15], block, south), true);
  assert.equal(isShaded([0, 25], block, south), false);
  assert.equal(isShaded([0, -15], block, south), false);
  assert.equal(isShaded([30, 5], block, south), false);
});

test('reports when a shaded spot changes', () => {
  const change = nextChange([0, 20], block, '2026-12-30', 720);
  assert.ok(change > 720 && change < 1440, `change ${change}`);
});
