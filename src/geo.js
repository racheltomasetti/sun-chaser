// Flat map coordinates in meters around the middle of Manhattan.
// Uses the same Mercator shape as the web map, so points line up exactly on screen.
export const CENTER = { lat: 40.78, lng: -73.97 };
const RAD = Math.PI / 180;
const SCALE = 6378137 * Math.cos(CENTER.lat * RAD);
const mercY = (lat) => Math.log(Math.tan(Math.PI / 4 + (lat * RAD) / 2));
const Y0 = mercY(CENTER.lat);

export const toMeters = ([lng, lat]) => [(lng - CENTER.lng) * RAD * SCALE, (mercY(lat) - Y0) * SCALE];
export const toLngLat = ([x, y]) => [
  CENTER.lng + x / SCALE / RAD,
  (2 * Math.atan(Math.exp(y / SCALE + Y0)) - Math.PI / 2) / RAD,
];
