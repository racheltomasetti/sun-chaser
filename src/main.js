import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import './style.css';
import { CENTER, toMeters, nycNow, nycDate, sunAt, sunTimes, shadowOffset, isShaded, insideBuilding, nextChange } from './sun.js';

maplibregl.setWorkerUrl(workerUrl);

// The area shown, and a wider area to load so outside buildings can still cast shadows into it.
const VIEW = { north: 40.723, south: 40.71, west: -73.994, east: -73.975 };
const PAD = 0.004;
const DATA_URL = 'https://data.cityofnewyork.us/resource/5zhs-2jue.geojson?' + new URLSearchParams({
  $select: 'the_geom,height_roof',
  $where: `within_box(the_geom,${VIEW.north + PAD},${VIEW.west - PAD},${VIEW.south - PAD},${VIEW.east + PAD})`,
  $limit: '30000',
});

const $ = (id) => document.getElementById(id);
const map = new maplibregl.Map({
  container: 'map',
  style: 'https://tiles.openfreemap.org/styles/positron',
  center: [CENTER.lng, CENTER.lat],
  zoom: 15,
  minZoom: 14,
  maxZoom: 18,
  dragRotate: false,
  pitchWithRotate: false,
});
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();
map.touchPitch.disable();

const canvas = document.createElement('canvas');
canvas.id = 'light';
map.getCanvasContainer().appendChild(canvas);
const ctx = canvas.getContext('2d');

let buildings = [];
let marker = null;

const now = nycNow();
const initialSun = sunAt(nycDate(now.day, now.minutes));
$('day').value = now.day;
$('time').value = initialSun.altitude > 0 ? now.minutes : 720;

const clock = (m) => {
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const nycClock = (date) => date.toLocaleTimeString('en-US', { timeZone: 'America/New_York', hour: 'numeric', minute: '2-digit' });

function addPolygon(path, points) {
  // Give every polygon the same winding so overlapping shapes merge instead of cancelling.
  let area = 0;
  points.forEach((p, i) => {
    const q = points[(i + 1) % points.length];
    area += p.x * q.y - q.x * p.y;
  });
  const ordered = area < 0 ? [...points].reverse() : points;
  ordered.forEach((p, i) => (i ? path.lineTo(p.x, p.y) : path.moveTo(p.x, p.y)));
  path.closePath();
}

function draw() {
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  if (canvas.width !== Math.round(w * ratio) || canvas.height !== Math.round(h * ratio)) {
    canvas.width = Math.round(w * ratio);
    canvas.height = Math.round(h * ratio);
  }
  ctx.setTransform(ratio, 0, 0, ratio, 0, 0);
  ctx.clearRect(0, 0, w, h);
  if (!buildings.length) return;

  const sun = sunAt(nycDate($('day').value, +$('time').value));
  const nw = map.project([VIEW.west, VIEW.north]);
  const se = map.project([VIEW.east, VIEW.south]);
  ctx.save();
  ctx.beginPath();
  ctx.rect(nw.x, nw.y, se.x - nw.x, se.y - nw.y);
  ctx.clip();
  ctx.fillStyle = sun.altitude > 0 ? '#ffb628' : '#27336b';
  ctx.fillRect(0, 0, w, h);

  // Screen pixels per meter; the map is flat and north-up, so one scale serves both axes.
  const pxPerM = (se.y - nw.y) / ((VIEW.north - VIEW.south) * 111320);
  const shadows = new Path2D();
  const roofs = new Path2D();
  for (const b of buildings) {
    const base = b.lngLat.map((c) => map.project(c));
    addPolygon(roofs, base);
    const off = shadowOffset(b.height, sun);
    if (!off) continue;
    const moved = base.map((p) => ({ x: p.x + off[0] * pxPerM, y: p.y - off[1] * pxPerM }));
    addPolygon(shadows, moved);
    base.forEach((p, i) => {
      const j = (i + 1) % base.length;
      addPolygon(shadows, [p, base[j], moved[j], moved[i]]);
    });
  }
  ctx.fillStyle = '#27336b';
  ctx.fill(shadows);
  ctx.globalCompositeOperation = 'destination-out'; // leave the buildings themselves uncolored
  ctx.fill(roofs);
  ctx.restore();
}

function describeSpot() {
  if (!marker) return;
  const { lng, lat } = marker.getLngLat();
  const point = toMeters([lng, lat]);
  const day = $('day').value;
  const minutes = +$('time').value;
  const sun = sunAt(nycDate(day, minutes));
  if (insideBuilding(point, buildings)) {
    $('spot').textContent = 'That is a building. Tap a street or park.';
  } else if (sun.altitude <= 0) {
    $('spot').textContent = 'The sun is down at this time.';
  } else {
    const shaded = isShaded(point, buildings, sun);
    const change = nextChange(point, buildings, day, minutes);
    const until = change === null ? '' : ` until about ${clock(change)}`;
    $('spot').textContent = `${shaded ? 'Shade' : 'Sun'} here${until}`;
  }
}

let frame = 0;
function update() {
  const day = $('day').value;
  if (!day) return;
  $('clock').textContent = clock(+$('time').value);
  const t = sunTimes(day);
  $('sunrise').textContent = `Sunrise ${nycClock(t.sunrise)}`;
  $('sunset').textContent = `Sunset ${nycClock(t.sunset)}`;
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(() => { draw(); describeSpot(); });
}

async function loadBuildings() {
  $('status').textContent = 'Loading buildings…';
  try {
    const res = await fetch(DATA_URL);
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    buildings = data.features.flatMap((f) => {
      const height = parseFloat(f.properties.height_roof) * 0.3048; // feet to meters
      if (!(height > 0) || !f.geometry) return [];
      // Outer outlines only; courtyards are ignored in this prototype.
      return f.geometry.coordinates.map((poly) => {
        const lngLat = poly[0].slice(0, -1);
        return { lngLat, ring: lngLat.map(toMeters), height };
      });
    });
    if (!buildings.length) throw new Error('no buildings returned');
    $('status').textContent = 'Tap a spot to check it';
    update();
  } catch (err) {
    $('status').textContent = `Could not load buildings (${err.message}). Pull to refresh.`;
  }
}

map.on('move', draw);
map.on('resize', draw);
map.on('click', (e) => {
  const { lng, lat } = e.lngLat;
  if (lat > VIEW.north || lat < VIEW.south || lng < VIEW.west || lng > VIEW.east) return;
  marker ??= new maplibregl.Marker({ color: '#e4572e' }).setLngLat(e.lngLat).addTo(map);
  marker.setLngLat(e.lngLat);
  $('spot').textContent = 'Checking…';
  update();
});
$('time').addEventListener('input', update);
$('day').addEventListener('input', update);

update();
loadBuildings();
