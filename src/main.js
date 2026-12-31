import * as maplibregl from 'maplibre-gl';
import 'maplibre-gl/dist/maplibre-gl.css';
import workerUrl from 'maplibre-gl/dist/maplibre-gl-worker.mjs?worker&url';
import '@fontsource-variable/bricolage-grotesque/wght.css';
import './style.css';
import { toMeters, toLngLat } from './geo.js';
import { unpackBuildings } from './pack.js';
import { nycTime, nycDate, addDays, daylight, sunAt, shadowCast, shiftTime, countdown, isShaded, insideBuilding, inRing, nextChange } from './sun.js';
import { createLight } from './light.js';
import { createDial } from './dial.js';
import { createSheet } from './sheet.js';

maplibregl.setWorkerUrl(workerUrl);
const $ = (id) => document.getElementById(id);

// ---- Map ----
// Manhattan leans 29 degrees off north; turning the map stands the island upright on a phone.
const BEARING = 29;
const ISLAND = { center: [-73.968, 40.7825], length: 24000, width: 5500 }; // meters
const clockHeight = () => $('clock-area').offsetHeight; // the phone's status bar, when the map runs behind it
const sideBySide = matchMedia('(min-aspect-ratio: 1/1)'); // computers and sideways phones: no sheet

// Some iPhones leave a strip below Home Screen apps that already clears the home bar, so don't pad for it twice.
const bottomPad = () => {
  const strip = matchMedia('(display-mode: standalone)').matches || navigator.standalone ? screen.height - innerHeight : 0;
  return strip >= 20 ? 0 : Math.max(12, $('home-area').offsetHeight);
};
const sheetStops = () => {
  const pad = bottomPad();
  document.documentElement.style.setProperty('--pad', `${pad}px`);
  const dial = Math.min(212, Math.max(176, innerHeight * 0.25));
  document.documentElement.style.setProperty('--small-dial', `${dial}px`);
  const rest = 76 + pad; // handle, buttons and the spaces between
  return [74 + pad, dial + rest, Math.min(285, Math.max(dial + 40, innerWidth * 0.73)) + rest];
};
const sheet = createSheet({ panel: $('panel'), handle: $('handle'), getStops: sheetStops, onSettle: () => fitMap(true) });
$('summary').addEventListener('click', () => sheet.open());
sheet.refresh();

const covered = () => ({ top: clockHeight(), bottom: 56 + (sideBySide.matches ? 0 : sheet.height) }); // 56 = the message
const islandZoom = () => {
  const { width, height } = $('map').getBoundingClientRect();
  const { top, bottom } = covered();
  return Math.log2(59270 / Math.max(ISLAND.length / (height - top - bottom), ISLAND.width / width));
};

const map = new maplibregl.Map({
  container: 'map',
  style: 'https://tiles.openfreemap.org/styles/positron',
  center: ISLAND.center,
  zoom: islandZoom(),
  bearing: BEARING,
  minZoom: 9.5,
  maxZoom: 18,
  maxBounds: [[-74.6, 40.4], [-73.35, 41.15]],
  dragRotate: false,
  pitchWithRotate: false,
  attributionControl: false,
});
map.touchZoomRotate.disableRotation();
map.keyboard.disableRotation();
map.touchPitch.disable();

const canvas = document.createElement('canvas');
canvas.id = 'light';
map.getCanvas().after(canvas);

let moved = false; // has anyone moved the map yet?
let buildings = [];
let land = [];
let light = null;
let marker = null;
let spot = null; // the place being checked: { lngLat, me } where me = the visitor's own location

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
$('day').addEventListener('click', () => {
  try { $('day').showPicker(); } catch { /* the browser opens its own picker */ }
});
$('day').addEventListener('change', () => ($('day').value ? goTo($('day').value) : update()));
// Keyboards and screen readers use a hidden slider that does the same job as the dial.
$('time').addEventListener('input', () => {
  Object.assign(state, { live: false, minutes: +$('time').value });
  update();
});
const dial = createDial($('dial'), {
  onTurn(by) {
    Object.assign(state, { live: false }, shiftTime(state, by));
    update();
  },
  onRelease() {
    if (state.live) return;
    Object.assign(state, shiftTime({ ...state, minutes: Math.round(state.minutes / 5) * 5 }, 0)); // settle on 5 minutes
    update();
  },
});
const tick = () => { if (state.live && !dial.turning && !document.hidden) goLive(); };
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
  const { sunrise, sunset } = daylight(state.day);
  light.draw({
    view,
    bounds,
    cast: shadowCast(sunAt(nycDate(state.day, state.minutes))),
    up: state.minutes >= sunrise && state.minutes < sunset,
  });
}

function describeSpot() {
  if (!spot || !light) return;
  const point = toMeters(spot.lngLat);
  const minutes = Math.floor(state.minutes);
  const sun = sunAt(nycDate(state.day, minutes));
  let text;
  if (!land.some((r) => inRing(point, r))) text = spot.me ? 'You are outside Manhattan, which is all the sun map covers so far.' : 'Tap a spot in Manhattan.';
  else if (insideBuilding(point, buildings)) text = spot.me ? 'Looks like you are indoors. Tap the street outside to check it.' : 'That is a building. Tap a street or park.';
  else if (sun.altitude <= 0) text = '';
  else {
    const shaded = isShaded(point, buildings, sun);
    const change = nextChange(point, buildings, state.day, minutes);
    const until = change === null ? 'for the rest of the day' : `until about ${clock(change)}`;
    text = `${shaded ? 'Shade' : 'Sun'} ${spot.me ? 'where you are' : 'here'} ${until}`;
  }
  $('spot').textContent = text;
}

let frame = 0;
let spotTimer = 0;
function update() {
  const today = nycTime().day;
  const tomorrow = addDays(today, 1);
  const { day } = state;
  const minutes = Math.floor(state.minutes);
  const { sunrise, sunset } = daylight(day);
  const sun = countdown(day, minutes);
  const [time, half] = clock(minutes).split(' ');
  const name = state.live ? 'Now' : day === today ? 'Today' : day === tomorrow ? 'Tomorrow' : day === addDays(today, -1) ? 'Yesterday' : dayLabel(day);

  // The whole app is light while the sun is up and dark while it is down.
  document.documentElement.classList.toggle('night', !sun.up);
  $('theme').content = sun.up ? '#f4f6fb' : '#151b40';

  $('now').setAttribute('aria-pressed', state.live);
  $('pick-label').textContent = dayLabel(day);
  $('day').value = day;
  $('when').textContent = name.replace(/, \d{4}$/, ''); // the date button shows the year
  $('clock').textContent = time;
  $('half').textContent = half;
  $('countdown').textContent = sun.text;
  $('summary-time').textContent = `${time} ${half}`;
  $('summary-sun').textContent = sun.text;
  $('time').value = minutes;
  $('time').setAttribute('aria-valuetext', `${time} ${half}, ${name}. ${sun.text}`);
  dial.render({ minutes: state.minutes, sunrise, sunset });
  if (light && !spot) $('spot').textContent = sun.up ? 'Tap a spot to check it' : '';

  cancelAnimationFrame(frame);
  frame = requestAnimationFrame(draw);
  clearTimeout(spotTimer); // wait for the dial to settle before the slower spot check
  spotTimer = setTimeout(describeSpot, 80);
}

map.on('render', draw);
map.on('click', (e) => {
  marker ??= new maplibregl.Marker({ color: '#e4572e' }).setLngLat(e.lngLat).addTo(map);
  marker.setLngLat(e.lngLat);
  spot = { lngLat: e.lngLat.toArray(), me: false };
  update();
});

// ---- Your location ----
// The browser asks permission the first time someone taps the button. We remember only that they
// said yes, never where they are, and the location itself stays on their device.
const REMEMBER = 'sun-chaser:locate';
const remember = {
  get() { try { return localStorage.getItem(REMEMBER) === 'yes'; } catch { return false; } },
  set(on) { try { on ? localStorage.setItem(REMEMBER, 'yes') : localStorage.removeItem(REMEMBER); } catch { /* private browsing */ } },
};
const locate = new maplibregl.GeolocateControl({
  positionOptions: { enableHighAccuracy: true, timeout: 15000, maximumAge: 30000 },
  fitBoundsOptions: { maxZoom: 16 },
  trackUserLocation: true,
});
map.addControl(locate, 'bottom-right');

// Map credits, tucked behind the small "i" above the location button instead of opening as a banner.
map.addControl(new maplibregl.AttributionControl({ compact: true }), 'bottom-right');
function tuckCredits() {
  const el = document.querySelector('.maplibregl-ctrl-attrib');
  if (!el?.classList.contains('maplibregl-compact-show')) return;
  el.classList.remove('maplibregl-compact-show');
  el.removeAttribute('open');
  map.off('styledata', tuckCredits);
  map.off('sourcedata', tuckCredits);
}
map.on('styledata', tuckCredits);
map.on('sourcedata', tuckCredits);

let firstFix = true;
let lastFix = null;
function located(fix) {
  const { coords } = fix;
  lastFix = fix;
  moved = true;
  remember.set(true);
  // Show the visitor's own spot first, but don't take over from a place they tapped.
  if (firstFix || spot?.me) {
    spot = { lngLat: [coords.longitude, coords.latitude], me: true };
    marker?.remove();
    marker = null;
    update();
  }
  firstFix = false;
}
locate.on('geolocate', located);
locate.on('outofmaxbounds', located);
locate.on('trackuserlocationstart', () => {
  firstFix = true;
  if (lastFix) located(lastFix);
});
locate.on('error', (e) => {
  if (e.code === 1) remember.set(false);
  $('spot').textContent = e.code === 1
    ? 'Location is off for this site. You can turn it on in your browser settings, or tap the map.'
    : 'Could not find your location. Try again, or tap the map.';
});

// Returning visitors go straight to their location, but only if the browser won't have to ask again.
map.once('load', async () => {
  if (!remember.get()) return;
  try {
    const { state: permission } = await navigator.permissions.query({ name: 'geolocation' });
    if (permission === 'granted') locate.trigger();
  } catch { /* this browser can't tell us, so wait for a tap */ }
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
// Until someone moves the map, keep the whole island in view. After that, just keep their place
// centered in the part of the map the sheet leaves uncovered.
function fitMap(smooth) {
  const view = moved ? { padding: covered() } : { center: ISLAND.center, zoom: islandZoom(), padding: covered() };
  const still = !smooth || matchMedia('(prefers-reduced-motion: reduce)').matches;
  map.easeTo({ ...view, duration: still ? 0 : 300 }, { geolocateSource: true }); // the flag keeps "follow me" switched on
}
map.on('movestart', (e) => { if (e.originalEvent) moved = true; });
map.on('resize', () => { if (!moved) fitMap(false); });
addEventListener('resize', () => sheet.refresh());
// The page is made slightly taller than the screen for an iPhone bug (see style.css), so never let it slide.
addEventListener('scroll', () => { if (scrollY) scrollTo(0, 0); });
map.resize();
fitMap(false);
load();
