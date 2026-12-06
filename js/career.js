// The career: what a rider has (money, kit, the bicycle's state, the platform's rating and the
// neighbourhoods' stima), what they have done (the best of each shift, totals), kept in the
// browser (localStorage, guarded: a private window plays without saving). Also the day's shift:
// one a day, the same for everyone on that date, in a city the career has opened.
//
// The arcade career (the default way to play) lives beside it, in `career.arcade`: the rounds'
// best stars and scores, the cities opened, the map explored in each city, the shortcuts found,
// the day's challenges; and `career.look` (helmet, bag, bell: cosmetics that stars unlock). An
// older save has none of it: migrateCareer() opens in the arcade the cities its realistic career
// had opened, and keeps everything else as it was (money, kit, stars of the realistic shifts).
import { seedFrom, rand, randInt } from '../vendor/openrider/src/rng.js';

const KEY = 'rider.career.v1';
export const COLOURS = ['#e05a3a', '#f2b632', '#3a9ae0', '#59c46a', '#b45ad6', '#ff7aa8', '#2ec4b6', '#f4f1de', '#7a5cff', '#ff9f1c', '#9ad13b', '#ff4f79'];

export function freshCareer() {
  return {
    v: 1, money: 0, owned: ['graziella', 'zaino'], stock: { patch: 0 }, kit: { bike: 'graziella', bag: 'zaino', owned: ['graziella', 'zaino'] },
    best: {}, rating: 4.6, stima: 0, cond: 85, shifts: 0, deliveries: 0, earned: 0, noShows: 0, shared: 0, given: 0, cities: [],
    name: '', color: COLOURS[0], lang: null, sound: true, daily: null, seen: {}, speed: 1, byHand: 0,
    arcade: freshArcade(), look: { bag: 'svelto', bell: 'classic', helmet: null },
  };
}
export const freshArcade = () => ({ best: {}, seen: {}, rounds: 0, score: 0, bestCombo: 0, explored: {}, shortcuts: {}, shortcutsN: 0, daily: {}, from: 0 });

/** The game speed to offer: the career's last choice when the game has it, else 1 (an old save has none). */
export function speedOf(G, career) {
  const s = Number(career?.speed);
  return (G.time.speeds || [1]).includes(s) ? s : 1;
}

/** A game speed as the player reads it: 1×, 1,5× (Italian), 1.5× (English). */
export const fmtSpeed = (x, lang = 'it') => `${String(x).replace('.', lang === 'it' ? ',' : '.')}×`;

export function loadCareer() {
  try {
    const c = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (c && c.v === 1) return { ...freshCareer(), ...c, kit: { ...freshCareer().kit, ...c.kit }, arcade: { ...freshArcade(), ...(c.arcade || {}) }, look: { ...freshCareer().look, ...(c.look || {}) } };
  } catch { /* no storage */ }
  return freshCareer();
}

export function saveCareer(c) {
  try { localStorage.setItem(KEY, JSON.stringify(c)); return true; } catch { return false; }
}

/** Stars earned in a level's shifts. */
export const levelStars = (career, L) => (L.days || []).reduce((s, d) => s + (career.best[d]?.stars || 0), 0);

/** The levels open: the first, and each whose previous level has `unlock` stars. */
export function openLevels(G, career, all = false) {
  const out = [];
  G.levels.forEach((L, i) => {
    if (all || i === 0 || levelStars(career, G.levels[i - 1]) >= (L.unlock || 0)) out.push(L.id);
  });
  // A level, once open, stays open even if the stars were somehow lost.
  for (const L of G.levels) if (career.seen?.[L.id] && !out.includes(L.id)) out.push(L.id);
  return out;
}

/** The shift after one has ended: the career moved on. Returns { career, unlocked: [level ids], bonus }. */
export function afterShift(G, career, day, res, rider, opts = {}) {
  const c = structuredClone(career);
  const before = openLevels(G, career);
  let bonus = 0;
  for (const g of res.goals || []) if (g.done) bonus += g.bonus || 0;
  bonus = Math.round(bonus * (opts.pay || 1) * 100) / 100;
  c.money = Math.round((c.money + res.net + bonus) * 100) / 100;
  c.earned = Math.round((c.earned + Math.max(0, res.net)) * 100) / 100;
  c.shifts++; c.deliveries += res.deliveries; c.noShows += res.noShows; c.shared += res.shared; c.given += res.given;
  c.rating = Math.round(res.rating * 1000) / 1000;
  c.stima = res.stima;
  if (rider) { c.cond = Math.round(rider.cond); }
  if (day && !opts.free) {
    const b = c.best[day.id] || { stars: 0, net: -Infinity };
    c.best[day.id] = { stars: Math.max(b.stars, res.stars), net: Math.max(b.net, res.net) };
  }
  if (opts.city && !c.cities.includes(opts.city)) c.cities.push(opts.city);
  const after = openLevels(G, c);
  for (const id of after) c.seen[id] = true;
  return { career: c, unlocked: after.filter((id) => !before.includes(id)), bonus };
}

/** Today's shift: a city the career has opened, lunch or dinner, the weather of the day. */
export function dailyShift(G, career, date, cities) {
  const st = { rng: seedFrom(`daily|${date}`) };
  const open = openLevels(G, career).map((id) => G.levels.find((L) => L.id === id).city).filter((c) => cities.includes(c));
  const pool = open.length ? open : cities.slice(0, 1);
  const city = pool[randInt(st, pool.length)];
  const dinner = rand(st) < 0.5;
  const start = dinner ? (19 * 60 + 15 * randInt(st, 4)) * 60 : (11 * 60 + 45 + 15 * randInt(st, 3)) * 60;
  const kinds = [['deliveries', 5 + randInt(st, 4), 4], ['ontime', 4 + randInt(st, 3), 4], ['water', 1, 2], ['kindness', 1, 3], ['rating', 4.7, 3], ['noshow', 1, 2]];
  const goals = [kinds[0]];
  const extra = kinds[1 + randInt(st, kinds.length - 1)]; goals.push(extra);
  const month = String(1 + randInt(st, 12)).padStart(2, '0');
  return {
    id: `daily-${date}`, city, start, end: start + 1.5 * 3600, hours: 1.5, date: `${date.slice(0, 4)}${month}${date.slice(6, 8) || '15'}`,
    rain: Math.round(rand(st) * 0.5 * 100) / 100, heat: Math.round((0.8 + rand(st) * 0.8) * 10) / 10,
    stars: [16, 27, 38], goals: goals.map(([kind, n, bonus]) => ({ kind, n, bonus })), flags: { daily: 1 }, daily: true,
  };
}

/** Today's date as YYYYMMDD (local time). */
export const today = () => { const d = new Date(); return `${d.getFullYear()}${String(d.getMonth() + 1).padStart(2, '0')}${String(d.getDate()).padStart(2, '0')}`; };

// ---- The arcade career ------------------------------------------------------------------------------

/**
 * An older career (before the arcade): the cities its realistic shifts opened are open in the
 * arcade too, so nobody starts again from the hill town. Run once (career.arcade.from marks it);
 * nothing of the realistic career changes.
 */
export function migrateCareer(G, c) {
  const out = { ...c, arcade: { ...freshArcade(), ...(c.arcade || {}) } };
  if (out.arcade.from) return out;
  out.arcade.seen = { ...out.arcade.seen };
  for (const id of openLevels(G, c)) out.arcade.seen[id] = true;
  out.arcade.from = c.shifts > 0 ? 2 : 1;   // 2: migrated from a realistic career
  return out;
}

/** A level's arcade rounds. */
export const roundsOf = (G, level) => G.rounds.filter((r) => r.level === level);
/** Stars in a level's rounds. */
export const roundStars = (career, G, L) => roundsOf(G, L.id).reduce((s, r) => s + (career.arcade?.best[r.id]?.stars || 0), 0);
/** All the arcade stars a career has. */
export const arcadeStars = (career) => Object.values(career.arcade?.best || {}).reduce((s, b) => s + (b.stars || 0), 0);

/** The levels whose rounds are open: the first, each whose level before has [arcade] round_unlock stars, and those opened once. */
export function openRounds(G, career, all = false) {
  const need = G.arcade?.roundUnlock ?? 4;
  const out = [];
  G.levels.forEach((L, i) => {
    if (all || i === 0 || roundStars(career, G, G.levels[i - 1]) >= need || career.arcade?.seen?.[L.id]) out.push(L.id);
  });
  return out;
}

/** The next round to play: the first open one without three stars. */
export function nextRound(G, career) {
  const open = openRounds(G, career);
  return G.rounds.find((r) => open.includes(r.level) && (career.arcade?.best[r.id]?.stars || 0) < 3) || G.rounds.find((r) => r.level === open[open.length - 1]) || G.rounds[0];
}

/**
 * A round has ended: the career moved on. res: the engine's results (score, net...); met: the
 * objectives met (booleans). opts: { free (the sandbox, the day's challenge: no stars kept), daily (its date) }.
 * Returns { career, stars, best (a new best score), unlocked (level ids), looks (cosmetics newly unlocked) }.
 */
export function afterRound(G, career, round, res, met, opts = {}) {
  const c = structuredClone(career);
  c.arcade = { ...freshArcade(), ...(c.arcade || {}) };
  const before = openRounds(G, career);
  const looksBefore = unlockedLooks(career).map((x) => x.id);
  const stars = met.filter(Boolean).length;
  c.money = Math.round((c.money + Math.max(0, res.net)) * 100) / 100;
  c.earned = Math.round((c.earned + Math.max(0, res.net)) * 100) / 100;
  c.deliveries += res.deliveries; c.noShows += res.noShows; c.shared += res.shared; c.given += res.given;
  c.arcade.rounds++; c.arcade.score += res.score || 0;
  c.arcade.bestCombo = Math.max(c.arcade.bestCombo || 0, res.arcade?.best || 0);
  let best = false;
  if (round && !opts.free) {
    const b = c.arcade.best[round.id] || { stars: 0, score: 0, met: [] };
    best = (res.score || 0) > b.score;
    c.arcade.best[round.id] = { stars: Math.max(b.stars, stars), score: Math.max(b.score, res.score || 0), met: met.map((x, i) => x || !!b.met?.[i]) };
    c.arcade.best[round.id].stars = Math.max(c.arcade.best[round.id].stars, c.arcade.best[round.id].met.filter(Boolean).length);
  }
  if (opts.daily) { const d = c.arcade.daily[opts.daily] || 0; best = (res.score || 0) > d; c.arcade.daily[opts.daily] = Math.max(d, res.score || 0); }
  if (opts.city && !c.cities.includes(opts.city)) c.cities.push(opts.city);
  const after = openRounds(G, c);
  for (const id of after) c.arcade.seen[id] = true;
  const looks = unlockedLooks(c).filter((x) => !looksBefore.includes(x.id));
  return { career: c, stars, best, unlocked: after.filter((id) => !before.includes(id)), looks };
}

// ---- Cosmetics: helmets, bags, bells, unlocked by arcade stars ----------------------------------------

/** [id, kind, colour or sound, stars needed]. */
export const LOOKS = [
  ['svelto', 'bag', '#18a999', 0], ['arancio', 'bag', '#ff8a1f', 3], ['blu', 'bag', '#2f6fdf', 6], ['rosa', 'bag', '#ff7aa8', 9], ['giallo', 'bag', '#f2d21b', 12],
  ['nero', 'bag', '#23272b', 16], ['bianco', 'bag', '#f1f1ea', 20], ['oro', 'bag', '#d4a52b', 30],
  ['classic', 'bell', 'bell', 0], ['ding', 'bell', 'bell_ding', 5], ['cow', 'bell', 'bell_cow', 14], ['horn', 'bell', 'bell_horn', 24],
  ['casco-oro', 'helmet', '#e8b923', 10], ['casco-neon', 'helmet', '#39ff6a', 18], ['casco-notte', 'helmet', '#2b2d5c', 26], ['casco-fucsia', 'helmet', '#ff2fb3', 33],
];
export const unlockedLooks = (career) => LOOKS.filter(([, , , n]) => arcadeStars(career) >= n).map(([id, kind, value, n]) => ({ id, kind, value, n }));
/** The look a rider wears: { helmet colour, bag colour, bell sound }. */
export function lookOf(career) {
  const L = career.look || {}; const ok = unlockedLooks(career);
  const pick = (kind, id, d) => ok.find((x) => x.kind === kind && x.id === id)?.value ?? d;
  return { helmet: pick('helmet', L.helmet, career.color), bag: pick('bag', L.bag, '#18a999'), bell: pick('bell', L.bell, 'bell') };
}

// ---- The map explored, the shortcuts found -----------------------------------------------------------

const CELL = 40;
const maps = new Map();
function mapOf(career, city) {
  let m = maps.get(city.id);
  if (m) return m;
  const [x0, y0, x1, y1] = city.bounds;
  const nx = Math.ceil((x1 - x0) / CELL) + 1; const ny = Math.ceil((y1 - y0) / CELL) + 1;
  const bits = new Uint8Array(Math.ceil(nx * ny / 8));
  const saved = career.arcade?.explored?.[city.id];
  if (saved) { try { const b = atob(saved); for (let i = 0; i < Math.min(b.length, bits.length); i++) bits[i] = b.charCodeAt(i); } catch { /* a broken save: start over */ } }
  m = { career, x0, y0, nx, ny, bits, n: 0, dirty: false };
  for (const v of bits) for (let k = 0; k < 8; k++) if (v & (1 << k)) m.n++;
  maps.set(city.id, m);
  return m;
}
/** The rider was here: the map reveals a little circle around it. */
export function markExplored(career, city, x, y) {
  const m = mapOf(career, city);
  const cx = Math.floor((x - m.x0) / CELL); const cy = Math.floor((y - m.y0) / CELL);
  for (let j = -2; j <= 2; j++) for (let i = -2; i <= 2; i++) {
    if (i * i + j * j > 5) continue;
    const X = cx + i; const Y = cy + j; if (X < 0 || Y < 0 || X >= m.nx || Y >= m.ny) continue;
    const k = Y * m.nx + X;
    if (!(m.bits[k >> 3] & (1 << (k & 7)))) { m.bits[k >> 3] |= 1 << (k & 7); m.n++; m.dirty = true; }
  }
}
/** Is (x, y) explored? */
export function explored(career, city, x, y) {
  const m = mapOf(career, city);
  const X = Math.floor((x - m.x0) / CELL); const Y = Math.floor((y - m.y0) / CELL);
  if (X < 0 || Y < 0 || X >= m.nx || Y >= m.ny) return false;
  const k = Y * m.nx + X; return !!(m.bits[k >> 3] & (1 << (k & 7)));
}
/** The share of a city explored (0..1, of its streets' cells). */
export function exploredShare(career, city) {
  const m = mapOf(career, city);
  if (!m.streets) { m.streets = new Set(); for (const e of city.E) for (const p of e.pts) m.streets.add(Math.floor((p[1] - m.y0) / CELL) * m.nx + Math.floor((p[0] - m.x0) / CELL)); }
  let n = 0; for (const k of m.streets) if (m.bits[k >> 3] & (1 << (k & 7))) n++;
  return m.streets.size ? n / m.streets.size : 0;
}
/** What was explored, into the career (to be saved). */
export function keepExplored(career) {
  career.arcade = career.arcade || freshArcade();
  for (const [id, m] of maps) {
    if (!m.dirty) continue;
    let b = ''; for (const v of m.bits) b += String.fromCharCode(v);
    career.arcade.explored = { ...career.arcade.explored, [id]: btoa(b) };
    m.dirty = false; m.career = career;
  }
  return career;
}
/** A shortcut ridden: true when it is a new one for this career. */
export function markShortcut(career, cityId, eid) {
  career.arcade = career.arcade || freshArcade();
  const list = career.arcade.shortcuts[cityId] || (career.arcade.shortcuts[cityId] = []);
  if (list.includes(eid)) return false;
  list.push(eid); career.arcade.shortcutsN = (career.arcade.shortcutsN || 0) + 1;
  return true;
}
