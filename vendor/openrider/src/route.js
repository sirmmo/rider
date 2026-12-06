// Routing on the street graph: the app's navigation line and the computer riders' way, by A*
// on travel time. Each vehicle has a profile: how fast it goes on each class of street, what it
// may not use, and which one-ways bind it.
//
//   bike     one-way for bicycles (contraflow lanes open), walks pedestrian streets and steps,
//            likes cycleways, dislikes cobbles and climbs, never on trunk roads
//   cargo    the same, slower, and steps cost it dearly
//   ebike    the same as bike, climbs hardly matter
//   scooter  one-way for cars, no pedestrian streets, paths or cycleways, the limited traffic
//            zone avoided (a fine), never mind the climbs
//   walk     anywhere, both ways
// A profile may be an object (a PROFILES entry changed): `wrongWay` lets a bicycle's route go
// against one-ways at that share of its speed (Rider's arcade rounds).
//
// Costs are seconds of the game's map time (a rider's speed on the map). The result is a list of
// steps {e, dir} from a position on an edge to a position on another, with its length and time.
// Ties are broken by vertex number: the same route in every browser.
import { F } from './city.js';

export const PROFILES = {
  bike: { speed: 9, walk: 3.2, steps: 1.6, cycle: 1.12, rough: [1, 0.85, 0.68], climb: 6, oneway: 'bike', cars: false, ztl: 0 },
  cargo: { speed: 8, walk: 2.8, steps: 0.7, cycle: 1.12, rough: [1, 0.82, 0.62], climb: 8, oneway: 'bike', cars: false, ztl: 0 },
  ebike: { speed: 12, walk: 3.2, steps: 1.4, cycle: 1.1, rough: [1, 0.85, 0.68], climb: 1.5, oneway: 'bike', cars: false, ztl: 0 },
  scooter: { speed: 15, walk: 0, steps: 0, cycle: 0, rough: [1, 0.85, 0.7], climb: 0.5, oneway: 'car', cars: true, ztl: 600 },
  walk: { speed: 3.2, walk: 3.2, steps: 2.5, cycle: 1, rough: [1, 1, 1], climb: 2, oneway: 'none', cars: false, ztl: 0 },
};

/** Map speed (m/s) of profile p on edge e going dir (+1 a->b, -1 b->a); 0 when it may not. */
export function edgeSpeed(p, e, dir) {
  const f = e.flags;
  if (f & F.NOBIKE && !p.cars) return 0;
  // Against a one-way: never, unless the profile allows it at a slower pace (`wrongWay`, a factor:
  // an arcade round's app knows a rider may, and pays for it).
  const against = p.oneway === 'bike' && f & F.BIKE_ONEWAY && dir < 0;
  if (against && !p.wrongWay) return 0;
  if (p.oneway === 'car' && f & F.ONEWAY && dir < 0) return 0;
  if (p.cars && (f & F.NOCAR || e.cls >= 6)) return 0;
  let v;
  if (e.cls === 9) v = p.steps;
  else if (f & F.WALK) v = p.walk;
  else v = p.speed * (f & F.CYCLE ? p.cycle : 1) * p.rough[e.rough];
  if (!v) return 0;
  if (against) v *= p.wrongWay;
  const g = e.grade * dir;
  if (g > 0) v *= Math.max(0.35, 1 - p.climb * g);
  else v *= Math.min(1.2, 1 - g * 1.5);
  return v;
}

/** Seconds to ride edge e in direction dir (Infinity if not allowed). */
export function edgeCost(p, e, dir) {
  const v = edgeSpeed(p, e, dir);
  if (!v) return Infinity;
  let c = e.len / v;
  if (p.ztl && e.flags & F.ZTL) c += p.ztl;
  return c;
}

/** A min-heap of [cost, vertex] ordered by cost then vertex. */
class Heap {
  constructor() { this.a = []; }
  get size() { return this.a.length; }
  push(c, v) {
    const a = this.a; a.push([c, v]); let i = a.length - 1;
    while (i > 0) { const p = (i - 1) >> 1; if (less(a[i], a[p])) { [a[i], a[p]] = [a[p], a[i]]; i = p; } else break; }
  }
  pop() {
    const a = this.a; const top = a[0]; const last = a.pop();
    if (a.length) {
      a[0] = last; let i = 0;
      for (;;) {
        const l = 2 * i + 1; const r = l + 1; let m = i;
        if (l < a.length && less(a[l], a[m])) m = l;
        if (r < a.length && less(a[r], a[m])) m = r;
        if (m === i) break;
        [a[i], a[m]] = [a[m], a[i]]; i = m;
      }
    }
    return top;
  }
}
const less = (x, y) => x[0] < y[0] || (x[0] === y[0] && x[1] < y[1]);

/**
 * The fastest way from `from` {e, d} to `to` {e, d} for profile `prof` (a PROFILES key or an
 * object). opts.dir: the direction the rider faces on from.e (a turn back costs opts.uturn seconds).
 * Returns { steps: [{e, dir, d0, d1}], length, time } or null.
 */
export function route(city, from, to, prof = 'bike', opts = {}) {
  const p = typeof prof === 'string' ? PROFILES[prof] : prof;
  const E = city.E;
  const e0 = E[from.e]; const e1 = E[to.e];
  const uturn = opts.uturn ?? 4;
  const vmax = Math.max(p.speed * 1.4, p.walk * 1.2, 1);
  const tx = to.x ?? city.pointOn(to.e, to.d).x; const ty = to.y ?? city.pointOn(to.e, to.d).y;
  const h = (v) => Math.hypot(city.vx[v] - tx, city.vy[v] - ty) / vmax;
  const part = (e, d0, d1) => { const dir = d1 >= d0 ? 1 : -1; const v = edgeSpeed(p, e, dir); return v ? Math.abs(d1 - d0) / v : Infinity; };
  // The same edge: straight along it, if allowed.
  let direct = null;
  if (from.e === to.e) {
    const c = part(e0, from.d, to.d) + (opts.dir && Math.sign(to.d - from.d) !== opts.dir && to.d !== from.d ? uturn : 0);
    if (c < Infinity) direct = { steps: [{ e: from.e, dir: to.d >= from.d ? 1 : -1, d0: from.d, d1: to.d }], length: Math.abs(to.d - from.d), time: c };
  }
  const g = new Map(); const prev = new Map();
  const heap = new Heap();
  const seed = (v, c, dir) => { if (c < (g.get(v) ?? Infinity)) { g.set(v, c); prev.set(v, { start: true, dir }); heap.push(c + h(v), v); } };
  // Leave from.e towards b (dir +1) or towards a (dir -1).
  const cb = part(e0, from.d, e0.len) + (opts.dir === -1 ? uturn : 0);
  const ca = part(e0, from.d, 0) + (opts.dir === 1 ? uturn : 0);
  seed(e0.b, cb, 1); seed(e0.a, ca, -1);
  // Arrive on to.e from a (going +1) or from b (going -1).
  const endA = part(e1, 0, to.d); const endB = part(e1, e1.len, to.d);
  let best = direct ? direct.time : Infinity; let bestEnd = null;
  const done = new Set();
  while (heap.size) {
    const [f, v] = heap.pop();
    if (done.has(v)) continue;
    done.add(v);
    const gv = g.get(v);
    if (f >= best) break;
    if (v === e1.a && gv + endA < best) { best = gv + endA; bestEnd = { v, dir: 1 }; }
    if (v === e1.b && gv + endB < best) { best = gv + endB; bestEnd = { v, dir: -1 }; }
    for (const [eid, dir] of city.adj[v]) {
      const e = E[eid];
      const c = edgeCost(p, e, dir);
      if (c === Infinity) continue;
      const w = dir > 0 ? e.b : e.a;
      const nc = gv + c;
      if (nc < (g.get(w) ?? Infinity) - 1e-9) { g.set(w, nc); prev.set(w, { v, e: eid, dir }); heap.push(nc + h(w), w); }
    }
  }
  if (!bestEnd) return direct;
  // Walk back.
  const steps = [];
  steps.push({ e: to.e, dir: bestEnd.dir, d0: bestEnd.dir > 0 ? 0 : e1.len, d1: to.d });
  let v = bestEnd.v;
  for (;;) {
    const pr = prev.get(v);
    if (pr.start) { steps.push({ e: from.e, dir: pr.dir, d0: from.d, d1: pr.dir > 0 ? e0.len : 0 }); break; }
    const e = E[pr.e];
    steps.push({ e: pr.e, dir: pr.dir, d0: pr.dir > 0 ? 0 : e.len, d1: pr.dir > 0 ? e.len : 0 });
    v = pr.v;
  }
  steps.reverse();
  const length = steps.reduce((s, st) => s + Math.abs(st.d1 - st.d0), 0);
  return { steps: steps.filter((st) => Math.abs(st.d1 - st.d0) > 1e-6 || steps.length === 1), length, time: best };
}

/** The polyline of a route (for drawing and for following it). */
export function routeLine(city, r) {
  const out = [];
  for (const st of r.steps) {
    const e = city.E[st.e];
    const lo = Math.min(st.d0, st.d1); const hi = Math.max(st.d0, st.d1);
    const pts = [city.pointOn(st.e, lo)];
    for (let i = 1; i < e.pts.length - 1; i++) if (e.cum[i] > lo && e.cum[i] < hi) pts.push({ x: e.pts[i][0], y: e.pts[i][1] });
    pts.push(city.pointOn(st.e, hi));
    if (st.dir < 0) pts.reverse();
    for (const q of pts) { const l = out[out.length - 1]; if (!l || Math.hypot(l[0] - q.x, l[1] - q.y) > 0.05) out.push([q.x, q.y]); }
  }
  return out;
}

// ---- By hand ------------------------------------------------------------------------------------

/**
 * Delivering by hand: the defaults of byHand(), in game seconds and metres. lock and unlock: the
 * bicycle locked where it stands and unlocked on the way back; reach: the longest walk (as the
 * walk route goes); minGain and minShare: walking must reach the door at least this much sooner
 * (seconds, or a share of the ride's time) to be worth suggesting.
 */
export const HAND = { lock: 30, unlock: 20, reach: 400, minGain: 60, minShare: 0.25 };

/**
 * Should the rider at `from` {e, d} lock the bicycle and walk to `to` {e, d} (a kitchen, a door)?
 * Compares the walk profile's way with the vehicle's (`prof`), in game seconds (route times, which
 * are map seconds, times opts.scale: [time] scale): walking there counts the lock; the round
 * trip counts the walk back to the bicycle and the unlock, against riding there and back to the
 * same spot. Walking is `better` when it reaches the door sooner by HAND.minGain seconds or by
 * HAND.minShare of the ride, its walk is within `reach`, and its round trip is no longer than the
 * ride's. Pure and deterministic (the routes break ties alike everywhere). opts: { scale, dir (the
 * way the rider faces), lock, unlock, reach, minGain, minShare }. Returns { better, gain, walk:
 * { route, there, back, round }, ride: { route, there, back, round } } (Infinity where the vehicle
 * cannot go), or null when there is no walking way at all.
 */
export function byHand(city, from, to, prof = 'bike', opts = {}) {
  const o = { ...HAND, ...opts };
  const k = opts.scale ?? 10;
  const walk = route(city, from, to, 'walk');
  if (!walk) return null;
  const walkBack = route(city, to, from, 'walk');
  const ride = route(city, from, to, prof, { dir: opts.dir });
  const rideBack = ride ? route(city, to, from, prof) : null;
  const W = { route: walk, there: o.lock + walk.time * k, back: (walkBack || walk).time * k };
  W.round = W.there + W.back + o.unlock;
  const R = { route: ride, there: ride ? ride.time * k : Infinity, back: rideBack ? rideBack.time * k : Infinity };
  R.round = R.there + R.back;
  const gain = R.there - W.there;
  const better = walk.length <= o.reach && gain > 0 && (gain >= o.minGain || gain >= o.minShare * R.there) && W.round <= R.round;
  return { better, gain, walk: W, ride: R };
}

/** Route length in metres between two places (each {e, d}), for pay: the bike's fastest way's length. */
export function rideLength(city, a, b, prof = 'bike') {
  const r = route(city, a, b, prof);
  return r ? r.length : Math.hypot((a.x ?? 0) - (b.x ?? 0), (a.y ?? 0) - (b.y ?? 0)) * 1.3;
}
