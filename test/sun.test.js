import test from 'node:test';
import assert from 'node:assert/strict';
import { nycDate, nycTime, addDays, sunAt, daylight, shadowCast, shiftTime, countdown, isShaded, nextChange } from '../src/sun.js';
import { toMeters, toLngLat } from '../src/geo.js';
import { turnBetween, dayArc } from '../src/dial.js';
import { settle } from '../src/sheet.js';
import { packBuildings, unpackBuildings, packLand } from '../src/pack.js';

test('New York time converts in winter and summer', () => {
  assert.equal(nycDate('2026-12-30', 720).toISOString(), '2026-12-30T17:00:00.000Z');
  assert.equal(nycDate('2027-06-21', 720).toISOString(), '2027-06-21T16:00:00.000Z');
  assert.deepEqual(nycTime(new Date('2027-01-01T04:30:00Z')), { day: '2026-12-31', minutes: 1410 });
});

test('tomorrow crosses month, year and clock changes', () => {
  assert.equal(addDays('2026-12-31', 1), '2027-01-01');
  assert.equal(addDays('2027-03-13', 1), '2027-03-14');
});

test('winter noon sun is low and in the south', () => {
  const s = sunAt(nycDate('2026-12-30', 715));
  assert.ok(s.altitude > 25 && s.altitude < 27, `altitude ${s.altitude}`);
  assert.ok(Math.abs(s.azimuth - 180) < 2, `azimuth ${s.azimuth}`);
});

test('late December daylight runs about 7:20 AM to 4:37 PM', () => {
  const { sunrise, sunset } = daylight('2026-12-30');
  assert.ok(Math.abs(sunrise - 440) < 4 && Math.abs(sunset - 997) < 4, `${sunrise} ${sunset}`);
});

test('shadows point away from the sun', () => {
  const south = shadowCast({ azimuth: 180, altitude: 45 });
  assert.ok(Math.abs(south.dir[0]) < 1e-9 && Math.abs(south.dir[1] - 1) < 1e-9 && Math.abs(south.perMeter - 1) < 1e-9);
  assert.ok(shadowCast({ azimuth: 90, altitude: 30 }).dir[0] < 0); // morning sun throws shadows west
  assert.equal(shadowCast({ azimuth: 90, altitude: -1 }), null);
});

const block = [{ ring: [[-10, -10], [10, -10], [10, 0], [-10, 0]], height: 20, cx: 0, cy: -5, radius: Math.hypot(10, 5) }];
const south = { azimuth: 180, altitude: 45 };

test('spot just north of a building is shaded, others are sunny', () => {
  assert.equal(isShaded([0, 15], block, south), true);
  assert.equal(isShaded([0, 25], block, south), false);
  assert.equal(isShaded([0, -15], block, south), false);
  assert.equal(isShaded([30, 5], block, south), false);
});

test('reports when a spot changes, and sunset for one that stays sunny', () => {
  const change = nextChange([0, 20], block, '2026-12-30', 720);
  assert.ok(change > 720 && change < 997, `change ${change}`);
  assert.equal(nextChange([0, -500], block, '2026-12-30', 720), daylight('2026-12-30').sunset);
});

test('coordinates round-trip and measure true distance', () => {
  const [lng, lat] = toLngLat(toMeters([-74.01, 40.7]));
  assert.ok(Math.abs(lng + 74.01) < 1e-9 && Math.abs(lat - 40.7) < 1e-9);
  assert.ok(Math.abs(toMeters([-73.97, 40.79])[1] - 1113) < 3);
});

const square = (lng, lat, d) => ({ type: 'MultiPolygon', coordinates: [[[[lng, lat], [lng + d, lat], [lng + d, lat + d], [lng + d / 2, lat + d], [lng, lat + d], [lng, lat]]]] });

test('buildings survive packing, at both ends of Manhattan', () => {
  const features = [
    { properties: { height_roof: '1550' }, geometry: square(-74.02, 40.683, 0.0004) },
    { properties: { height_roof: '60.5' }, geometry: square(-73.91, 40.878, 0.0004) },
    { properties: { height_roof: '0' }, geometry: square(-73.97, 40.78, 0.0004) },
    { properties: {}, geometry: square(-73.97, 40.78, 0.0004) },
    { properties: { height_roof: '50' }, geometry: null },
  ];
  const { buffer, count } = packBuildings(features);
  assert.equal(count, 2);
  const [a, b] = unpackBuildings(buffer.buffer);
  assert.equal(a.ring.length, 4); // the extra point on a straight wall is dropped
  assert.ok(Math.abs(a.height - 472.4) < 0.1 && Math.abs(b.height - 18.4) < 0.1);
  for (const [got, want] of [[a, [-74.02, 40.683]], [b, [-73.91, 40.878]]]) {
    const w = toMeters(want);
    assert.ok(Math.hypot(got.ring[0][0] - w[0], got.ring[0][1] - w[1]) < 0.4);
  }
  assert.equal(packLand([{ geometry: square(-73.97, 40.78, 0.01) }]).length, 1);
});

test('turning past midnight moves to the next or previous day', () => {
  assert.deepEqual(shiftTime({ day: '2026-12-31', minutes: 880 }, 1440), { day: '2027-01-01', minutes: 880 });
  assert.deepEqual(shiftTime({ day: '2026-12-31', minutes: 1430 }, 20), { day: '2027-01-01', minutes: 10 });
  assert.deepEqual(shiftTime({ day: '2027-01-01', minutes: 10 }, -20), { day: '2026-12-31', minutes: 1430 });
});

test('the countdown runs to sunset by day and to the next sunrise by night', () => {
  const { sunrise, sunset } = daylight('2026-12-30');
  assert.deepEqual(countdown('2026-12-30', sunset - 119), { up: true, text: '1 hr 59 min of sun left' });
  assert.deepEqual(countdown('2026-12-30', sunrise - 60), { up: false, text: 'Sunrise in 1 hr' });
  assert.match(countdown('2026-12-30', 1176).text, /^Sunrise in 11 hr 4[2-5] min$/); // 7:36 PM to about 7:20 AM
});

test('the dial takes the short way round, and long summer days draw the long arc', () => {
  assert.equal(turnBetween(170, -170), 20);
  assert.equal(turnBetween(-170, 170), -20);
  assert.match(dayArc(440, 997), / 0 0 1 /);
  assert.match(dayArc(324, 1230), / 0 1 1 /);
});

test('the sheet settles on the nearest height, and a flick carries it to the next', () => {
  const stops = [80, 293, 375];
  assert.equal(settle(270, 0, stops), 1);
  assert.equal(settle(130, 0, stops), 0);
  assert.equal(settle(270, -1, stops), 0); // quick flick down
  assert.equal(settle(300, 0.5, stops), 2); // quick flick up
});
