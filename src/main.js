import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import './style.css';
import { toMeters, toLngLat } from './geo.js';
import { unpackBuildings } from './pack.js';
import { nycTime, nycDate, addDays, daylight, sunAt, shadowCast, isShaded, insideBuilding, inRing, nextChange } from './sun.js';
import { createLight } from './light.js';

maplibregl.setWorkerUrl(workerUrl);
const $ = (id) => document.getElementById(id);

// ---- Map ----
// Manhattan leans 29 degrees off north; turning the map stands the island upright on a phone.
const BEARING = 29;
const ISLAND = { center: [-73.968, 40.7825], length: 23500, width: 5500 }; // meters
const box = $('map').getBoundingClientRect();
const metersPerPixel = Math.max(ISLAND.length / box.height, ISLAND.width / box.width);

const map = new maplibregl.Map({
  container: 'map',
  style: 'https://tiles.openfreemap.org/styles/positron',
  center: ISLAND.center,
  zoom: Math.log2(59270 / metersPerPixel),
  bearing: BEARING,
  minZoom: 9.5,
  maxZoom: 18,
  maxBounds: [[-74.6, 40.4], [-73.35, 41.15]],
  dragRotate: false,
  pitchWithRotate: false,
});
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();
map.touchPitch.disable();

const canvas = document.createElement('canvas');
canvas.id = 'light';
map.getCanvas().after(canvas);

let buildings = [];
let land = [];
let light = null;
let marker = null;

// ---- Date and time ----
// live = following the clock. Otherwise day and minutes are whatever was picked.
const state = { live: true, ...nycTime() };

const clock = (m) => {
  const h = Math.floor(m / 60);
  return `${h % 12 || 12}:${String(m % 60).padStart(2, '0')} ${h < 12 ? 'AM' : 'PM'}`;
};
const dayLabel = (day) => {
  const date = new Date(`${day}T12:00:00Z`);
  const year = day.slice(0, 4) === nycTime().day.slice(0, 4) ? undefined : 'numeric';
  return date.toLocaleDateString('en-US', { timeZone: 'UTC', weekday: 'short', month: 'short', day: 'numeric', year });
};

function goLive() {
  Object.assign(state, { live: true }, nycTime());
  update();
}

function goTo(day) {
  const { sunrise, sunset } = daylight(day);
  const dark = state.minutes <= sunrise || state.minutes >= sunset;
  Object.assign(state, { live: false, day, minutes: dark ? 720 : state.minutes }); // open on noon rather than darkness
  update();
}

$('now').addEventListener('click', goLive);
$('tomorrow').addEventListener('click', () => goTo(addDays(nycTime().day, 1)));
$('day').addEventListener('click', () => {
  try { $('day').showPicker(); } catch { /* the browser opens its own picker */ }
});
$('day').addEventListener('change', () => ($('day').value ? goTo($('day').value) : update()));
$('time').addEventListener('input', () => {
  Object.assign(state, { live: false, minutes: +$('time').value });
  update();
});
const tick = () => { if (state.live && !document.hidden) goLive(); };
setInterval(tick, 20000);
document.addEventListener('visibilitychange', tick);

// ---- Drawing ----
function draw() {
  if (!light) return;
  const { clientWidth: w, clientHeight: h } = map.getContainer();
  const ratio = Math.min(window.devicePixelRatio || 1, 2);
  const cw = Math.round(w * ratio), ch = Math.round(h * ratio);
  if (canvas.width !== cw || canvas.height !== ch) Object.assign(canvas, { width: cw, height: ch });

  // The map is flat, so three points are enough to describe how meters land on the screen.
  const S = 1000;
  const o = map.project(toLngLat([0, 0])), x = map.project(toLngLat([S, 0])), y = map.project(toLngLat([0, S]));
  const view = [
    (2 * (x.x - o.x)) / S / w, (-2 * (x.y - o.y)) / S / h, 0,
    (2 * (y.x - o.x)) / S / w, (-2 * (y.y - o.y)) / S / h, 0,
    (2 * o.x) / w - 1, 1 - (2 * o.y) / h, 1,
  ];
  const corners = [[0, 0], [w, 0], [0, h], [w, h]].map((p) => toMeters(map.unproject(p).toArray()));
  const xs = corners.map((c) => c[0]), ys = corners.map((c) => c[1]);
  const bounds = { x0: Math.min(...xs), x1: Math.max(...xs), y0: Math.min(...ys), y1: Math.max(...ys) };
  light.draw({ view, bounds, cast: shadowCast(sunAt(nycDate(state.day, state.minutes))) });
}

function describeSpot() {
  if (!marker || !light) return;
  const point = toMeters(marker.getLngLat().toArray());
  const sun = sunAt(nycDate(state.day, state.minutes));
  let text;
  if (!land.some((r) => inRing(point, r))) text = 'Tap a spot in Manhattan.';
  else if (insideBuilding(point, buildings)) text = 'That is a building. Tap a street or park.';
  else if (sun.altitude <= 0) text = 'The sun is down at this time.';
  else {
    const shaded = isShaded(point, buildings, sun);
    const change = nextChange(point, buildings, state.day, state.minutes);
    const until = change === null ? 'for the rest of the day' : `until about ${clock(change)}`;
    text = `${shaded ? 'Shade' : 'Sun'} here ${until}`;
  }
  $('spot').textContent = text;
}

let frame = 0;
let spotTimer = 0;
function update() {
  const today = nycTime().day;
  const tomorrow = addDays(today, 1);
  const { sunrise, sunset } = daylight(state.day);
  const picked = state.day !== today && state.day !== tomorrow;

  $('now').setAttribute('aria-pressed', state.live);
  $('tomorrow').setAttribute('aria-pressed', state.day === tomorrow);
  $('pick').classList.toggle('on', picked);
  $('pick-label').textContent = picked ? dayLabel(state.day) : 'Pick a date';
  $('day').value = state.day;
  $('clock').textContent = clock(state.minutes);
  $('when').textContent = state.live ? 'Right now' : state.day === today ? 'Today' : state.day === tomorrow ? 'Tomorrow' : dayLabel(state.day);
  $('time').value = state.minutes;
  $('time').setAttribute('aria-valuetext', clock(state.minutes));
  $('time').style.setProperty('--rise', `${(sunrise / 1439) * 100}%`);
  $('time').style.setProperty('--set', `${(sunset / 1439) * 100}%`);
  $('sunrise').textContent = `Sunrise ${clock(sunrise)}`;
  $('sunset').textContent = `Sunset ${clock(sunset)}`;
  if (light && !marker) {
    const dark = state.minutes < sunrise || state.minutes >= sunset;
    $('spot').textContent = dark ? 'The sun is down at this time.' : 'Tap a street or park to check it.';
  }
  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(draw);
  clearTimeout(spotTimer); // wait for the slider to settle before the slower spot check
  spotTimer = setTimeout(describeSpot, 80);
}

map.on('render', draw);
map.on('click', (e) => {
  marker ??= new maplibregl.Marker({ color: '#e4572e' }).setLngLat(e.lngLat).addTo(map);
  marker.setLngLat(e.lngLat);
  update();
});

async function load() {
  $('spot').textContent = 'Loading Manhattan…';
  try {
    const [bin, shore] = await Promise.all(['data/buildings.bin', 'data/land.json'].map(async (url) => {
      const res = await fetch(url);
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return url.endsWith('.bin') ? res.arrayBuffer() : res.json();
    }));
    buildings = unpackBuildings(bin);
    land = shore;
    light = createLight(canvas, buildings, land);
    canvas.addEventListener('webglcontextrestored', () => { light.restore(); draw(); });
    update();
  } catch (err) {
    $('spot').textContent = `Could not load the sun map (${err.message}). Try refreshing.`;
  }
}

update();
load();
