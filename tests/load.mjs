// The game folder and the city bundles from disk, for the tests.
import { readFile } from 'node:fs/promises';
import { readFileSync, existsSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { loadGame } from '../vendor/openrider/src/game.js';
import { loadCity } from '../vendor/openrider/src/bundle.js';
import { makeWorld } from '../vendor/openrider/src/orders.js';

export const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
export const game = (params = {}) => loadGame((n) => readFile(join(ROOT, 'game', n), 'utf8'), { params });
export const index = () => JSON.parse(readFileSync(join(ROOT, 'cities/index.json'), 'utf8'));
export const hasCity = (id) => existsSync(join(ROOT, `cities/${id}.json`));
export const bundle = (id) => JSON.parse(readFileSync(join(ROOT, `cities/${id}.json`), 'utf8'));
export async function world(id, params) { const G = await game(params); const city = loadCity(bundle(id)); return { G, city, W: makeWorld(G, city) }; }
