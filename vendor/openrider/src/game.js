// Loading a game folder, the way Lilienstern, OpenColumns, OpenCurator, OpenRogue and
// OpenSignalbox load one:
//
//   game.toml      the game: [time] (the clock), [pay], [rating], [board] (orders), [bots], [body]
//                  (the rider's needs, read by the client), [[platform]], [[kind]] (order kinds),
//                  [[item]] (bicycles, bags, gear), [[service]] (what a shift can cost: coffee,
//                  repairs, fines), [curve] (demand by hour), [[city]] (bundles), [[day]] (shifts),
//                  [[level]] (the career), [[map]] (GlassBox maps), [arcade] (an arcade round's
//                  numbers, arcade.js), [[round]] (arcade rounds: a city, an hour, objectives);
//                  `include` adds files of the same kind
//   params.toml    its numbers, used as $name in the TOML and the scripts
//   *.gbx          GlassBox rules on the city's districts (appetite where people live)
//   *.rdr          event scripts (src/script.js): rushes, rain, surges, the career's days
//   i18n/<lang>.toml  the texts
//
// loadGame(read, opts) takes a function that reads a file of the folder by name (from disk in
// Node, by fetch in a browser) and gives back the game, checked: errors name their file.
import { parseToml } from './toml.js';
import { readParams, applyParams, substitute } from './params.js';
import { Rules, compile } from './glassbox.js';
import { compileScript } from './script.js';
import { ARCADE_DEFAULTS } from './arcade.js';

export class GameError extends Error {
  constructor(errors) {
    super(errors.length === 1 ? errors[0] : `${errors.length} problems:\n  ${errors.join('\n  ')}`);
    this.errors = errors;
  }
}

const list = (x) => (x === undefined ? [] : Array.isArray(x) ? x : [x]);
const isObj = (x) => x && typeof x === 'object' && !Array.isArray(x);
const camel = (k) => k.replace(/_([a-z])/g, (_, c) => c.toUpperCase());
const camelObj = (o) => Object.fromEntries(Object.entries(o || {}).map(([k, v]) => [camel(k), v]));
export const timeSecs = (x, d) => {
  if (x === undefined) return d;
  if (typeof x === 'number') return Math.round(x * 3600);
  const m = /^(\d+):(\d\d)$/.exec(String(x));
  if (!m) throw new Error(`not a time: ${JSON.stringify(x)}`);
  return Number(m[1]) * 3600 + Number(m[2]) * 60;
};

/** The engine's defaults, which game.toml's tables override. */
export const DEFAULTS = {
  time: { scale: 10, step: 20, speeds: [1] },
  pay: { base: 2, perKm: 0.65, early: 1, tipChance: 0.3, tip: 1.8, peak: 0, rain: 0.8, noshow: 1, wait: 0.06, waitFree: 5, drop: 0 },
  rating: { start: 4.6, weight: 0.08, priority: 4.7, delay: 20, late: 4, onTime: 5, poor: 3.5, dropped: 2, min: 1, max: 5 },
  board: { perRider: 4, offer: 480, max: 14, minKm: 0.25, maxKm: 2.2, noshow: 0.06, nightNoshow: 0.1, rainDemand: 1.3, minRiders: 3 },
  bots: { speed: 0.82, accept: 0.45, reach: 1.6, pause: 40 },
  arcade: ARCADE_DEFAULTS,
};
/** Demand by hour (0..23) when a kind names no curve of its own. */
export const FLAT = Array(24).fill(1);

/** Reads a game folder. `read(name)` gives a file's text (or a promise of it). */
export async function loadGame(read, opts = {}) {
  const errors = [];
  let params = {};
  try { params = readParams(await read('params.toml'), 'params.toml'); } catch (e) {
    if (!/ENOENT|404/.test(String(e.message))) throw e;
  }
  params = applyParams(params, opts.params || {});
  const docs = [];
  const readToml = async (file) => {
    const text = substitute(params, file, await read(file));
    const { value } = parseToml(text, file);
    docs.push({ file, value });
    for (const inc of list(value.include)) if (inc) await readToml(inc);
  };
  await readToml('game.toml');
  const root = docs[0].value;
  const all = (key) => docs.flatMap((d) => list(d.value[key]).map((x) => ({ x, file: d.file })));
  const table = (key) => Object.assign({}, ...docs.filter((d) => isObj(d.value[key])).map((d) => d.value[key]));

  const G = {
    id: root.id || 'game', name: root.name || 'Untitled', version: root.version || '0.0.0', params,
    languages: list(root.languages || ['en']), language: root.default_language || list(root.languages || ['en'])[0],
  };
  for (const k of Object.keys(DEFAULTS)) G[k] = { ...DEFAULTS[k], ...camelObj(table(k)) };
  // The game speeds a player may pick for a shift (multipliers of [time] scale, see timeline.js).
  if (!Array.isArray(G.time.speeds) || !G.time.speeds.length || !G.time.speeds.every((x) => typeof x === 'number' && x > 0 && x <= 8) || !G.time.speeds.includes(1)) {
    errors.push('game.toml: [time] speeds: a list of numbers between 0 and 8, with 1 (the usual speed) among them');
  }
  G.body = camelObj(table('body'));
  G.curves = { flat: FLAT };
  for (const [k, v] of Object.entries(table('curve'))) {
    if (!Array.isArray(v) || v.length !== 24) errors.push(`[curve] ${k}: 24 numbers, one an hour`);
    else G.curves[k] = v;
  }
  G.platforms = all('platform').map(({ x }) => camelObj(x));
  G.kinds = [];
  for (const { x, file } of all('kind')) {
    if (!x.id) { errors.push(`${file}: a [[kind]] needs an id`); continue; }
    const k = { size: 1, weight: 1, heat: 0, shake: 0.3, fragile: 0.3, prep: [6, 14], due: 30, extra: 0, curve: 'flat', tip: 1, heavy: 0, ...camelObj(x), from: list(x.from) };
    if (!G.curves[k.curve]) errors.push(`${file}: kind ${k.id}: no curve ${k.curve}`);
    G.kinds.push(k);
  }
  G.items = all('item').map(({ x }) => ({ price: 0, ...camelObj(x) }));
  G.services = all('service').map(({ x }) => ({ price: 0, ...camelObj(x) }));
  G.cities = all('city').map(({ x }) => camelObj(x));
  G.days = [];
  for (const { x, file } of all('day')) {
    if (!x.id || !x.city) { errors.push(`${file}: a [[day]] needs an id and a city`); continue; }
    if (G.cities.length && !G.cities.some((c) => c.id === x.city)) errors.push(`${file}: day ${x.id}: no city ${x.city}`);
    try {
      const start = timeSecs(x.start, 12 * 3600);
      G.days.push({ ...camelObj(x), id: x.id, start, end: x.end ? timeSecs(x.end) : start + Math.round((x.hours ?? 2.5) * 3600), flags: x.flags || {}, goals: list(x.goal), stars: x.stars || null });
    } catch (e) { errors.push(`${file}: day ${x.id}: ${e.message}`); }
  }
  G.levels = all('level').map(({ x }) => camelObj(x));
  // Arcade rounds: [[round]] id, city, level, start (the hour, for the light), date, rain, secs (the
  // round's length in real seconds), objectives [{ kind, n, of }] (three: a star each).
  G.rounds = [];
  for (const { x, file } of all('round')) {
    if (!x.id || !x.city) { errors.push(`${file}: a [[round]] needs an id and a city`); continue; }
    if (G.cities.length && !G.cities.some((c) => c.id === x.city)) errors.push(`${file}: round ${x.id}: no city ${x.city}`);
    try {
      const start = timeSecs(x.start, 12 * 3600);
      G.rounds.push({ ...camelObj(x), id: x.id, start, objectives: list(x.objective).map(camelObj), flags: x.flags || {} });
    } catch (e) { errors.push(`${file}: round ${x.id}: ${e.message}`); }
  }
  for (const L of G.levels) for (const d of list(L.days)) if (!G.days.some((y) => y.id === d)) errors.push(`level ${L.id}: no day ${d}`);

  // Scripts: GlassBox rules and events.
  G.gb = new Rules();
  G.gb.declareUnit('homes', 'homes');
  G.gb.declareUnit('kitchens', 'kitchens');
  for (const m of all('map')) G.gb.declareMap(m.x.id, camelObj(m.x));
  G.events = [];
  for (const file of list(root.scripts)) {
    try {
      const text = substitute(params, file, await read(file));
      compile(G.gb, file, text, ['event']);
      G.events.push(...compileScript(file, text));
    } catch (e) { errors.push(e.message); }
  }
  const names = new Set();
  for (const ev of G.events) { if (names.has(ev.name)) errors.push(`${ev.file}:${ev.line}: event ${ev.name} is declared twice`); names.add(ev.name); }
  G.byHook = new Map();
  for (const ev of G.events) if (ev.on !== 'clock') { const l = G.byHook.get(ev.on) || []; l.push(ev); G.byHook.set(ev.on, l); }
  G.timed = G.events.filter((ev) => ev.on === 'clock');

  // Texts.
  G.texts = {};
  for (const lang of G.languages) {
    try {
      const { value } = parseToml(await read(`i18n/${lang}.toml`), `i18n/${lang}.toml`);
      G.texts[lang] = flatten(value);
    } catch (e) { if (!/ENOENT|404/.test(String(e.message))) errors.push(e.message); G.texts[lang] = {}; }
  }
  if (errors.length) throw new GameError(errors);
  return G;
}

function flatten(o, pre = '', out = {}) {
  for (const [k, v] of Object.entries(o)) {
    const key = pre ? `${pre}.${k}` : k;
    if (isObj(v)) flatten(v, key, out); else out[key] = v;
  }
  return out;
}
