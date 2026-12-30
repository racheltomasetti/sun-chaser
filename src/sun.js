// Pure sun and shadow math. No map or browser code, so it can be tested in Node.
import * as SunCalc from 'suncalc';

export const CENTER = { lat: 40.7165, lng: -73.985 };
const TZ = 'America/New_York';
const M_PER_DEG_LAT = 111320;
const M_PER_DEG_LNG = 111320 * Math.cos((CENTER.lat * Math.PI) / 180);
const MAX_SHADOW_M = 600; // cap very long shadows near sunrise and sunset

export const toMeters = ([lng, lat]) => [(lng - CENTER.lng) * M_PER_DEG_LNG, (lat - CENTER.lat) * M_PER_DEG_LAT];

const parts = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});
const wall = (date) => Object.fromEntries(parts.formatToParts(date).map((p) => [p.type, p.value]));

export function nycNow() {
  const w = wall(new Date());
  return { day: `${w.year}-${w.month}-${w.day}`, minutes: +w.hour * 60 + +w.minute };
}

// A New York calendar day plus minutes after midnight, as a real instant (works in any device time zone).
export function nycDate(day, minutes) {
  const [y, m, d] = day.split('-').map(Number);
  const target = Date.UTC(y, m - 1, d, 0, minutes);
  let t = target;
  for (let i = 0; i < 2; i++) {
    const w = wall(new Date(t));
    t += target - Date.UTC(+w.year, +w.month - 1, +w.day, +w.hour, +w.minute);
  }
  return new Date(t);
}

export const sunAt = (date) => SunCalc.getPosition(date, CENTER.lat, CENTER.lng);
export const sunTimes = (day) => SunCalc.getTimes(nycDate(day, 720), CENTER.lat, CENTER.lng);

// Ground offset (meters east, north) of a roof point's shadow. Null when the sun is down.
export function shadowOffset(heightM, { azimuth, altitude }) {
  if (altitude <= 0) return null;
  const length = Math.min(heightM / Math.tan((altitude * Math.PI) / 180), MAX_SHADOW_M);
  const az = (azimuth * Math.PI) / 180;
  return [-Math.sin(az) * length, -Math.cos(az) * length];
}

function inRing([x, y], ring) {
  let inside = false;
  for (let i = 0, j = ring.length - 1; i < ring.length; j = i++) {
    const [xi, yi] = ring[i], [xj, yj] = ring[j];
    if (yi > y !== yj > y && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside;
  }
  return inside;
}

function segmentsCross(a, b, c, d) {
  const side = (p, q, r) => Math.sign((q[0] - p[0]) * (r[1] - p[1]) - (q[1] - p[1]) * (r[0] - p[0]));
  return side(a, b, c) !== side(a, b, d) && side(c, d, a) !== side(c, d, b);
}

// buildings: [{ ring: [[x, y] in meters], height: meters }]
export const insideBuilding = (point, buildings) => buildings.some((b) => inRing(point, b.ring));

// A spot is shaded if the path from it toward the sun passes under a building's shadow reach.
export function isShaded(point, buildings, sun) {
  if (sun.altitude <= 0) return true;
  return buildings.some((b) => {
    const off = shadowOffset(b.height, sun);
    const towardSun = [point[0] - off[0], point[1] - off[1]];
    if (inRing(point, b.ring) || inRing(towardSun, b.ring)) return true;
    return b.ring.some((p, i) => segmentsCross(point, towardSun, p, b.ring[(i + 1) % b.ring.length]));
  });
}

// Minutes after midnight when a spot next flips between sun and shade, or null if it never does before midnight.
export function nextChange(point, buildings, day, minutes) {
  const start = isShaded(point, buildings, sunAt(nycDate(day, minutes)));
  for (let m = minutes + 5; m < 1440; m += 5) {
    if (isShaded(point, buildings, sunAt(nycDate(day, m))) !== start) return m;
  }
  return null;
}
