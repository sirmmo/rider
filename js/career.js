// The career: what a rider has (money, kit, the bicycle's state, the platform's rating and the
// neighbourhoods' stima), what they have done (the best of each shift, totals), kept in the
// browser (localStorage, guarded: a private window plays without saving). Also the day's shift:
// one a day, the same for everyone on that date, in a city the career has opened.
import { seedFrom, rand, randInt } from '../vendor/openrider/src/rng.js';

const KEY = 'rider.career.v1';
export const COLOURS = ['#e05a3a', '#f2b632', '#3a9ae0', '#59c46a', '#b45ad6', '#ff7aa8', '#2ec4b6', '#f4f1de', '#7a5cff', '#ff9f1c', '#9ad13b', '#ff4f79'];

export function freshCareer() {
  return {
    v: 1, money: 0, owned: ['graziella', 'zaino'], stock: { patch: 0 }, kit: { bike: 'graziella', bag: 'zaino', owned: ['graziella', 'zaino'] },
    best: {}, rating: 4.6, stima: 0, cond: 85, shifts: 0, deliveries: 0, earned: 0, noShows: 0, shared: 0, given: 0, cities: [],
    name: '', color: COLOURS[0], lang: null, sound: true, daily: null, seen: {}, speed: 1, byHand: 0,
  };
}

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
    if (c && c.v === 1) return { ...freshCareer(), ...c, kit: { ...freshCareer().kit, ...c.kit } };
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
