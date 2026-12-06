// Loads a game folder and says what is in it, or what is wrong with it (every error names its file):
//   node tools/check.mjs <game folder> [--city bundle.json]
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadGame } from '../src/game.js';
import { loadCity } from '../src/bundle.js';
import { makeWorld } from '../src/orders.js';

const dir = process.argv[2] || 'examples/town';
try {
  const G = await loadGame((n) => readFile(join(dir, n), 'utf8'));
  console.log(`${G.name} ${G.version}: ${G.kinds.length} kinds of order, ${G.items.length} items, ${G.services.length} services, ${G.days.length} shifts, ${G.levels.length} levels, ${G.events.length} events, maps: ${G.gb.maps.map((m) => m.id).join(', ') || 'none'}; languages: ${G.languages.join(', ')}`);
  const i = process.argv.indexOf('--city');
  if (i > 0) {
    const city = loadCity(JSON.parse(await readFile(process.argv[i + 1], 'utf8')));
    const W = makeWorld(G, city);
    console.log(`${city.name}: ${city.E.length} edges, ${city.pois.length} places, ${city.doors.length} doors; kinds here: ${W.kinds.map((k) => `${k.id} ${k.pois.length}`).join(', ')}`);
  }
} catch (e) {
  console.error(e.message);
  process.exit(1);
}
