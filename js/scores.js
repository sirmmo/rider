// The day's challenge: one arcade round a day, the same for everyone on that date (the city, the
// hour, the weather, the seed, the objectives: all from the date), played with the standard Arcade
// rules so that scores compare. The best score stays in the browser. Sending it to the day's
// leaderboard is opt-in (the settings: a name the player chooses; nothing leaves the device
// otherwise): Lilienstern's server keeps a small table a day (POST and GET /scores/rider/<board>,
// see Lilienstern's docs/SCORES.md). A score code (RIDER-20261206-4520-K3F9) can be shared by hand.
import { seedFrom, rand, randInt } from '../vendor/openrider/src/rng.js';
import { serverUrl } from './net.js';
import { PRESETS, rulesOf } from './settings.js';

/** The cities a day's challenge may be in (fixed, so that the date alone decides). */
export const DAILY_CITIES = ['bologna', 'roma', 'milano', 'isola', 'paris', 'berlin', 'new-york', 'quarto-oggiaro', 'rogoredo', 'monterotondo-scalo'];

/** The day's round for a date (YYYYMMDD): the same everywhere. */
export function dailyRound(G, date, cities) {
  const st = { rng: seedFrom(`daily-arcade|${date}`) };
  const pool = DAILY_CITIES.filter((c) => cities.includes(c));
  const city = (pool.length ? pool : cities)[randInt(st, (pool.length ? pool : cities).length)];
  const tpl = G.rounds.find((r) => r.id === 'free-round');
  const hour = [12.5, 13, 19.5, 20, 21, 22][randInt(st, 6)];
  const pick = [
    [{ kind: 'deliveries', n: 6 + randInt(st, 3) }, { kind: 'deliveries', n: 5 + randInt(st, 3) }],
    [{ kind: 'combo', n: 4 + randInt(st, 3) }, { kind: 'hot', n: 2 + randInt(st, 3) }, { kind: 'perfect', n: 2 + randInt(st, 2) }, { kind: 'fresh', n: 2 }],
    [{ kind: 'score', n: 2500 + 500 * randInt(st, 4) }, { kind: 'ontime', n: 5 + randInt(st, 3) }],
  ].map((l) => l[randInt(st, l.length)]);
  return {
    ...tpl, id: `daily-${date}`, daily: date, city, level: '', start: Math.round(hour * 3600), date,
    rain: rand(st) < 0.2 ? 1 : 0, secs: 180, objectives: pick, seed: `daily-${date}`,
  };
}

/** The rules a day's challenge is played with for its leaderboard: the Arcade preset's. */
export const dailyRules = () => rulesOf({ mode: 'arcade', f: PRESETS.arcade.f });

/** The scores server: the realtime server's host, over HTTP. */
export function scoresBase() {
  const u = new URL(serverUrl());
  return `${u.protocol === 'wss:' ? 'https:' : 'http:'}//${u.host}`;
}
const board = (date) => `daily-${date}`;

/** The day's top scores: { top: [{ name, score, n }], count } or null (offline, no server). */
export async function fetchTop(date) {
  try {
    const r = await fetch(`${scoresBase()}/scores/rider/${board(date)}`, { cache: 'no-store' });
    return r.ok ? await r.json() : null;
  } catch { return null; }
}

/** A browser's own token for the leaderboard (one line a player a day: the best). */
function token() {
  try { let t = localStorage.getItem('rider.scoretoken'); if (!t) { t = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join(''); localStorage.setItem('rider.scoretoken', t); } return t; } catch { return null; }
}

/** Sends a score (only when the player opted in). Returns { rank, of } or { error }. */
export async function sendScore(date, name, score, deliveries) {
  const tk = token(); if (!tk) return { error: 'storage' };
  try {
    const r = await fetch(`${scoresBase()}/scores/rider/${board(date)}`, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ name: String(name).slice(0, 20), score: Math.round(score), n: deliveries, token: tk }) });
    const j = await r.json().catch(() => ({}));
    return r.ok ? j : { error: j.error || `HTTP ${r.status}` };
  } catch (e) { return { error: e.message || 'net' }; }
}

/** A score as a code to share by hand: RIDER-<date>-<score>-<check>. */
export function scoreCode(date, score, deliveries) {
  const h = seedFrom(`rider|${date}|${score}|${deliveries}`) % (36 ** 4);
  return `RIDER-${date}-${score}-${deliveries}-${h.toString(36).toUpperCase().padStart(4, '0')}`;
}
/** A shared code read back: { date, score, deliveries } or null when it does not check. */
export function readCode(code) {
  const m = /^RIDER-(\d{8})-(\d+)-(\d+)-([0-9A-Z]{4})$/.exec(String(code).trim().toUpperCase());
  if (!m) return null;
  const [, date, score, n] = m;
  return scoreCode(date, Number(score), Number(n)) === m[0] ? { date, score: Number(score), deliveries: Number(n) } : null;
}
