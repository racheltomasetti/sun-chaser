// Pure sun and shadow math. No map or browser code, so it can be tested in Node.
import * as SunCalc from 'suncalc';
import { CENTER } from './geo.js';

const TZ = 'America/New_York';
export const MAX_SHADOW_M = 2000; // cap very long shadows near sunrise and sunset

const parts = new Intl.DateTimeFormat('en-US', {
  timeZone: TZ, hourCycle: 'h23', year: 'numeric', month: '2-digit', day: '2-digit', hour: '2-digit', minute: '2-digit',
});
const wall = (date) => Object.fromEntries(parts.formatToParts(date).map((p) => [p.type, p.value]));

// The calendar day and minutes after midnight in New York, whatever the device's time zone.
export function nycTime(date = new Date()) {
  const w = wall(date);
  return { day: `${w.year}-${w.month}-${w.day}`, minutes: +w.hour * 60 + +w.minute };
}

// A New York calendar day plus minutes after midnight, as a real instant.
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

export function addDays(day, n) {
  const [y, m, d] = day.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10);
}

export const sunAt = (date) => SunCalc.getPosition(date, CENTER.lat, CENTER.lng);

// Sunrise and sunset as minutes after midnight in New York.
const daylightCache = new Map();
export function daylight(day) {
  if (!daylightCache.has(day)) daylightCache.set(day, findDaylight(day));
  return daylightCache.get(day);
}
function findDaylight(day) {
  const t = SunCalc.getTimes(nycDate(day, 720), CENTER.lat, CENTER.lng);
  return { sunrise: nycTime(t.sunrise).minutes, sunset: nycTime(t.sunset).minutes };
}

// Moves a day and time by some minutes, rolling over midnight either way.
export function shiftTime({ day, minutes }, by) {
  const total = minutes + by;
  const days = Math.floor(total / 1440);
  return { day: days ? addDays(day, days) : day, minutes: total - days * 1440 };
}

// How long until the next sunset (if the sun is up) or sunrise (if it is down).
export function countdown(day, minutes) {
  const { sunrise, sunset } = daylight(day);
  const up = minutes >= sunrise && minutes < sunset;
  const left = up ? sunset - minutes : minutes < sunrise ? sunrise - minutes : 1440 - minutes + daylight(addDays(day, 1)).sunrise;
  const h = Math.floor(left / 60), m = left % 60;
  const text = [h && `${h} hr`, (m || !h) && `${m} min`].filter(Boolean).join(' ');
  return { up, text: up ? `${text} of sun left` : `Sunrise in ${text}` };
}

// Where shadows fall: a unit direction (east, north) and meters of shadow per meter of height.
// Null when the sun is down.
export function shadowCast({ azimuth, altitude }) {
  if (altitude <= 0) return null;
  const az = (azimuth * Math.PI) / 180;
  return { dir: [-Math.sin(az), -Math.cos(az)], perMeter: 1 / Math.tan((altitude * Math.PI) / 180) };
}

export function inRing([x, y], ring) {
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

// buildings: [{ ring: [[x, y]], height, cx, cy, radius }] in meters
export const insideBuilding = (point, buildings) =>
  buildings.some((b) => Math.hypot(b.cx - point[0], b.cy - point[1]) <= b.radius && inRing(point, b.ring));

// A spot is shaded if the path from it toward the sun meets a building close enough to reach it.
export function isShaded(point, buildings, sun) {
  const cast = shadowCast(sun);
  if (!cast) return true;
  const ux = -cast.dir[0], uy = -cast.dir[1];
  return buildings.some((b) => {
    const reach = Math.min(b.height * cast.perMeter, MAX_SHADOW_M);
    const dx = b.cx - point[0], dy = b.cy - point[1];
    const along = dx * ux + dy * uy;
    if (along < -b.radius || along > reach + b.radius || Math.abs(dx * uy - dy * ux) > b.radius) return false;
    const end = [point[0] + ux * reach, point[1] + uy * reach];
    if (inRing(point, b.ring) || inRing(end, b.ring)) return true;
    return b.ring.some((p, i) => segmentsCross(point, end, p, b.ring[(i + 1) % b.ring.length]));
  });
}

// Minutes after midnight when a spot next flips between sun and shade that day, or null if it never does.
export function nextChange(point, buildings, day, minutes) {
  const near = buildings.filter((b) => Math.hypot(b.cx - point[0], b.cy - point[1]) < MAX_SHADOW_M + b.radius);
  const start = isShaded(point, near, sunAt(nycDate(day, minutes)));
  const { sunset } = daylight(day);
  for (let m = minutes + 5; m < sunset; m += 5) {
    if (isShaded(point, near, sunAt(nycDate(day, m))) !== start) return m;
  }
  return start ? null : sunset;
}
