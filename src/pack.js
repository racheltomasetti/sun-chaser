// Turns city GeoJSON into compact data, and reads it back.
// buildings.bin is a run of 16-bit numbers. Per building: point count, height (0.1 m), then x, y pairs (0.4 m).
import { toMeters } from './geo.js';

const XY = 0.4;
const Z = 0.1;
const MIN_HEIGHT = 2.5; // meters; skips sheds and slabs
const MIN_AREA = 15; // square meters

function area(ring) {
  let sum = 0;
  ring.forEach(([x, y], i) => {
    const [x2, y2] = ring[(i + 1) % ring.length];
    sum += x * y2 - x2 * y;
  });
  return Math.abs(sum / 2);
}

// Drops points that sit within `tolerance` meters of a straight wall (Douglas-Peucker).
function simplify(points, tolerance) {
  if (points.length < 3) return points;
  const [ax, ay] = points[0], [bx, by] = points.at(-1);
  const dx = bx - ax, dy = by - ay, len = Math.hypot(dx, dy);
  let worst = 0, index = 0;
  for (let i = 1; i < points.length - 1; i++) {
    const [px, py] = points[i];
    const d = len ? Math.abs(dy * (px - ax) - dx * (py - ay)) / len : Math.hypot(px - ax, py - ay);
    if (d > worst) { worst = d; index = i; }
  }
  if (worst <= tolerance) return [points[0], points.at(-1)];
  return [...simplify(points.slice(0, index + 1), tolerance).slice(0, -1), ...simplify(points.slice(index), tolerance)];
}

const polygons = (g) => (!g ? [] : g.type === 'Polygon' ? [g.coordinates] : g.coordinates);
// Outer outlines only: courtyards are filled in.
const outline = (polygon, tolerance) => simplify(polygon[0].map(toMeters), tolerance).slice(0, -1);

export function packBuildings(features) {
  const out = [];
  let count = 0;
  for (const f of features) {
    const height = parseFloat(f.properties.height_roof) * 0.3048; // feet to meters
    if (!(height >= MIN_HEIGHT)) continue;
    for (const polygon of polygons(f.geometry)) {
      const ring = outline(polygon, 0.5);
      if (ring.length < 3 || area(ring) < MIN_AREA) continue;
      out.push(ring.length, Math.round(height / Z));
      for (const [x, y] of ring) out.push(Math.round(x / XY), Math.round(y / XY));
      count++;
    }
  }
  return { buffer: new Uint8Array(Int16Array.from(out).buffer), count };
}

export function unpackBuildings(arrayBuffer) {
  const data = new Int16Array(arrayBuffer);
  const buildings = [];
  for (let i = 0; i < data.length; ) {
    const n = data[i], height = data[i + 1] * Z;
    const ring = [];
    let cx = 0, cy = 0;
    for (let p = 0; p < n; p++) {
      const x = data[i + 2 + p * 2] * XY, y = data[i + 3 + p * 2] * XY;
      ring.push([x, y]);
      cx += x / n;
      cy += y / n;
    }
    const radius = Math.max(...ring.map(([x, y]) => Math.hypot(x - cx, y - cy)));
    buildings.push({ ring, height, cx, cy, radius });
    i += 2 + n * 2;
  }
  return buildings;
}

export const packLand = (features) =>
  features
    .flatMap((f) => polygons(f.geometry))
    .map((p) => outline(p, 2))
    .filter((r) => r.length > 2 && area(r) > 200)
    .map((r) => r.map(([x, y]) => [Math.round(x), Math.round(y)]));
