// Downloads Manhattan's buildings and shoreline from NYC Open Data and packs them into small files in public/data.
// Runs automatically before `dev` and `build`. Refresh by hand with: npm run data -- --force
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { packBuildings, packLand } from '../src/pack.js';

const OUT = new URL('../public/data/', import.meta.url);
const BUILDINGS = new URL('buildings.bin', OUT);
const LAND = new URL('land.json', OUT);
const API = 'https://data.cityofnewyork.us/resource/';
const PAGE = 10000;

if (existsSync(BUILDINGS) && existsSync(LAND) && !process.argv.includes('--force')) {
  console.log('Map data already downloaded.');
  process.exit(0);
}

async function get(dataset, params) {
  const url = `${API}${dataset}.geojson?${new URLSearchParams(params)}`;
  for (let attempt = 1; ; attempt++) {
    try {
      const res = await fetch(url, { signal: AbortSignal.timeout(120000) });
      if (!res.ok) throw new Error(`HTTP ${res.status}`);
      return (await res.json()).features;
    } catch (err) {
      if (attempt === 4) throw new Error(`NYC Open Data request failed: ${err.message}`);
      console.log(`Retrying (${err.message})`);
      await new Promise((r) => setTimeout(r, 3000 * attempt));
    }
  }
}

console.log('Downloading the Manhattan shoreline...');
const land = packLand(await get('gthc-hcne', { $where: "borocode='1'" }));
if (!land.length) throw new Error('The shoreline came back empty.');

const features = [];
for (let offset = 0; ; offset += PAGE) {
  const page = await get('5zhs-2jue', {
    $select: 'the_geom,height_roof',
    $where: "starts_with(base_bbl,'1')", // 1 = Manhattan
    $order: ':id',
    $limit: PAGE,
    $offset: offset,
  });
  features.push(...page);
  console.log(`Downloaded ${features.length} buildings...`);
  if (page.length < PAGE) break;
}
const { buffer, count } = packBuildings(features);
if (count < 30000) throw new Error(`Only ${count} usable buildings came back, expected about 45,000.`);

mkdirSync(OUT, { recursive: true });
writeFileSync(BUILDINGS, buffer);
writeFileSync(LAND, JSON.stringify(land));
console.log(`Saved ${count} buildings (${(buffer.length / 1e6).toFixed(1)} MB).`);
