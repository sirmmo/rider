// Builds the city bundles (cities/<id>.json and cities/index.json) from cities/cities.toml:
//   node tools/build-cities.mjs [id ...] [--fetch] [--fetch-only] [--refetch]
// With --fetch, the OpenStreetMap extract of each city missing from data/osm/ is fetched from
// Overpass (one city at a time, politely: a generic User-Agent, backing off when the server is
// busy) and kept there, with the elevation grid (data/dem/, SRTM by way of OpenTopoData's public
// API, one request a second). Without it, only what is on disk is built. The extracts are not in
// git (they are large); the bundles are. See DATA.md.
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parseToml } from '../vendor/openrider/src/toml.js';
import { cityQuery, boxAround, overpass, parseOsm, ENDPOINTS } from '../vendor/openrider/src/osm.js';
import { demGrid, DEM_SOURCE } from '../vendor/openrider/src/dem.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const args = process.argv.slice(2);
const flag = (f) => args.includes(f);
const only = args.filter((a) => !a.startsWith('--'));
const { value } = parseToml(readFileSync(join(ROOT, 'cities/cities.toml'), 'utf8'), 'cities/cities.toml');
const cities = value.city.filter((c) => !only.length || only.includes(c.id));
for (const d of ['data/osm', 'data/dem']) mkdirSync(join(ROOT, d), { recursive: true });
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

async function fetchOsm(c) {
  const file = join(ROOT, `data/osm/${c.id}.json`);
  if (existsSync(file) && !flag('--refetch')) return;
  const box = boxAround(c.lat, c.lon, c.half);
  console.log(`${c.id}: asking Overpass for ${box.join(',')} ...`);
  const t0 = Date.now();
  const json = await overpass(cityQuery(box), {
    // The main instance is often at capacity: the builder asks the VK mirror first, one query at a time.
    endpoints: process.env.OVERPASS ? [process.env.OVERPASS] : [...ENDPOINTS].reverse(),
    retries: 12, wait: 20000, maxWait: 300000,
    onRetry: (i, wait, e) => console.log(`${c.id}: ${e?.message || e}; again in ${Math.round(wait / 1000)} s (try ${i + 1})`),
  });
  writeFileSync(file, JSON.stringify(json));
  console.log(`${c.id}: ${json.elements.length} elements in ${Math.round((Date.now() - t0) / 1000)} s`);
  await sleep(10000);   // a pause between cities
}

async function fetchDem(c) {
  const file = join(ROOT, `data/dem/${c.id}.json`);
  if (!c.dem || (existsSync(file) && !flag('--refetch'))) return;
  const box = boxAround(c.lat, c.lon, c.half);
  console.log(`${c.id}: elevation grid from ${DEM_SOURCE.name} ...`);
  const grid = await demGrid(box, 20, { sleep, onRequest: (i, n) => process.stdout.write(`  ${i}/${n}\r`) });
  writeFileSync(file, JSON.stringify(grid));
  console.log(`${c.id}: elevations ${Math.min(...grid.z)}..${Math.max(...grid.z)} m`);
}

if (flag('--fetch') || flag('--fetch-only')) {
  for (const c of cities) {
    try { await fetchDem(c); } catch (e) { console.log(`${c.id}: no elevation (${e.message})`); }
    try { await fetchOsm(c); } catch (e) { console.log(`${c.id}: could not fetch (${e.message}); try again later`); }
  }
}
if (flag('--fetch-only')) process.exit(0);
const { buildCity, bundleStats } = await import('../vendor/openrider/src/city.js');

const index = existsSync(join(ROOT, 'cities/index.json')) ? JSON.parse(readFileSync(join(ROOT, 'cities/index.json'), 'utf8')) : { cities: [] };
for (const c of cities) {
  const file = join(ROOT, `data/osm/${c.id}.json`);
  if (!existsSync(file)) { console.log(`${c.id}: no extract in data/osm (run with --fetch)`); continue; }
  const raw = JSON.parse(readFileSync(file, 'utf8'));
  const demFile = join(ROOT, `data/dem/${c.id}.json`);
  const dem = existsSync(demFile) ? JSON.parse(readFileSync(demFile, 'utf8')) : null;
  const t0 = Date.now();
  const bundle = buildCity(parseOsm(raw), { ...c, box: boxAround(c.lat, c.lon, c.half), dem });
  const text = JSON.stringify(bundle);
  writeFileSync(join(ROOT, `cities/${c.id}.json`), text);
  const st = bundleStats(bundle);
  console.log(`${c.id}: ${(text.length / 1e6).toFixed(2)} MB in ${Date.now() - t0} ms: ${JSON.stringify(st)}`);
  const entry = { id: c.id, name: c.name, area: c.area, country: c.country, lat: c.lat, lon: c.lon, half: c.half, lang: c.lang,
    currency: c.currency, note: c.note, osm: bundle.osm, bytes: text.length, stats: st };
  const i = index.cities.findIndex((x) => x.id === c.id);
  if (i >= 0) index.cities[i] = entry; else index.cities.push(entry);
}
const order = value.city.map((c) => c.id);
index.cities.sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id));
writeFileSync(join(ROOT, 'cities/index.json'), JSON.stringify(index, null, 1));
