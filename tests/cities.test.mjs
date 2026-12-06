// The city bundles: each loads, has a connected street graph, places and doors enough for a
// shift, its local details where OSM has them; every career city exists.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { game, index, hasCity, bundle, world } from './load.mjs';
import { F } from '../vendor/openrider/src/city.js';
import { route } from '../vendor/openrider/src/route.js';

test('every city of the career has a bundle in the index', async () => {
  const G = await game();
  const ids = index().cities.map((c) => c.id);
  for (const L of G.levels) assert.ok(ids.includes(L.city) && hasCity(L.city), `${L.city} is built`);
});

test('each city: a connected graph, places, doors, routes between them', async () => {
  for (const c of index().cities) {
    const { city, W } = await world(c.id);
    const seen = new Set([0]); const stack = [0];
    while (stack.length) { const v = stack.pop(); for (const [eid] of city.adj[v]) { const e = city.E[eid]; for (const w of [e.a, e.b]) if (!seen.has(w)) { seen.add(w); stack.push(w); } } }
    assert.equal(seen.size, city.n, `${c.id}: connected`);
    assert.ok(city.pois.length >= 15, `${c.id}: places (${city.pois.length})`);
    assert.ok(city.doors.length >= 150, `${c.id}: doors (${city.doors.length})`);
    assert.ok(W.kinds.length >= 4, `${c.id}: kinds of order (${W.kinds.length})`);
    const a = city.pois[0].at; const b = city.doors[Math.floor(city.doors.length / 2)].at;
    assert.ok(route(city, a, b, 'bike'), `${c.id}: a route by bicycle`);
    const size = JSON.stringify(bundle(c.id)).length;
    assert.ok(size < 4e6, `${c.id}: small enough for a phone (${(size / 1e6).toFixed(2)} MB)`);
  }
});

test('local details: porticoes in Bologna, nasoni in Rome, contraflow lanes in Paris, trams in Milan, hills in Monterotondo', async () => {
  const has = (id) => index().cities.some((c) => c.id === id);
  if (has('bologna')) { const { city } = await world('bologna'); const km = city.E.filter((e) => e.flags & F.COVERED).reduce((s, e) => s + e.len, 0) / 1000; assert.ok(km > 3, `Bologna's porticoes (${km.toFixed(1)} km)`); }
  if (has('roma')) { const { city } = await world('roma'); assert.ok(city.fountains.filter((f) => f.local).length >= 5, 'nasoni'); assert.ok(city.E.some((e) => e.rough), 'sampietrini'); }
  if (has('paris')) { const { city } = await world('paris'); assert.ok(city.E.filter((e) => e.flags & F.CONTRAFLOW).length >= 20, 'contraflow lanes'); }
  if (has('milano')) { const { city } = await world('milano'); assert.ok(city.E.some((e) => e.flags & F.TRAM), 'trams'); }
  const { city } = await world('monterotondo');
  const zs = city.E.map((e) => e.z0); assert.ok(Math.max(...zs) - Math.min(...zs) > 50, 'a hill town');
  assert.ok(city.E.some((e) => Math.abs(e.grade) > 0.05), 'steep streets');
});
