// A shift: the state every browser shares. It holds the clock, the weather, the order board
// with every order's story, every rider's money, rating and leftovers, the computer riders and
// where they are going, the GlassBox districts and the scripts' variables. It is plain JSON, and
// it only changes two ways:
//
//   step(W, st)        the clock moves on G.time.step game seconds: new orders, orders nobody
//                      took leave the board, the computer riders ride, the scripts run
//   apply(W, st, cmd)  a rider's command, in the order the room (or the solo game) put it:
//                      accept, pickup, deliver, drop, leftover (eat, share, gift), spend, sign;
//                      and the room's claim and release (a person takes a seat over, or hands it
//                      to the computer)
//
// So a shift is its settings and its log ({op: 'step'} and commands): replay() rebuilds it, and
// the FNV fingerprint of two browsers' states says they agree. Where each person's rider is on
// the street is NOT in it (each browser rides its own, see rider.js, and tells the others now and
// then outside the log); only what moves money is, with the game time it happened (`at`, kept
// within the step it was sent in).
import { seedFrom, rand, randInt } from './rng.js';
import { fingerprint } from './fingerprint.js';
import { newState as gbNewState, addUnit, step as gbStep } from './glassbox.js';
import { cmpTest } from './glassbox.js';
import { makeWorld, generate, makeOrder, round2, curveAt } from './orders.js';
import { deliveryPay, rate, money, servicePrice } from './economy.js';
import { botStep, newBot } from './bots.js';
import { arcadeRules, initArcade, arcadeRider, arcadeStep, arcadePickup, arcadeDeliver, arcadeLeftover, arcadeApply } from './arcade.js';

export const OPS = ['rider', 'accept', 'pickup', 'deliver', 'drop', 'leftover', 'spend', 'sign', 'claim', 'release'];
/** Commands only an arcade round knows (arcade.js); a realistic shift never sees them. */
export const ARCADE_OPS = ['here', 'style', 'steal', 'relay'];
export { makeWorld };

/**
 * A new shift. opts: { seed, day ({ id, city, start, end, flags, rain, month }), riders: [{ seat,
 * name, color, human, rating }], bots (computer riders to add), date ("YYYYMMDD"), rules (an arcade
 * round's: arcade.js; anything else, or none, is a realistic shift as it always was) }.
 */
export function newShift(W, opts) {
  const { G, city } = W;
  const day = opts.day;
  const st = {
    v: 1, game: G.id, city: city.id, day: day.id, seed: String(opts.seed ?? 1), rng: seedFrom(`${opts.seed ?? 1}|${city.id}|${day.id}`),
    date: opts.date || day.date || '20260615', start: day.start, end: day.end, t: 0, step: 0,
    demand: 1, surge: 0, noshow: G.board.noshow,
    rain: { now: 0, plan: [], until: null, set: null },
    riders: [], orders: [], nextId: 1, vars: {}, fired: {}, timers: {}, msgs: [], over: false, cmds: 0,
    flags: { ...(day.flags || {}) },
  };
  for (const r of opts.riders || []) st.riders.push(newRider(G, r));
  const nb = opts.bots ?? 0;
  for (let i = 0; i < nb; i++) {
    const r = newRider(G, { seat: 100 + i, name: `bot${i}`, color: BOT_COLOURS[i % BOT_COLOURS.length], human: false, rating: G.rating.start - 0.1 + 0.05 * (i % 4) });
    r.bot = newBot(W, st, i);
    // The simulator rides bots of given speeds (a bicycle's, for its earnings per hour).
    if (opts.botSpeeds && opts.botSpeeds[i]) r.bot.speed = opts.botSpeeds[i];
    st.riders.push(r);
  }
  for (const r of st.riders) if (!r.human && !r.bot) r.bot = newBot(W, st, r.seat);
  const rules = arcadeRules(opts.rules);
  // The weather: rain in ten-minute slices, from the day's chance and its rain window.
  const slices = Math.ceil((st.end - st.start) / 600) + 1;
  const rain = day.rain ?? 0;
  let wet = rand(st) < rain;
  for (let i = 0; i < slices; i++) {
    if (Array.isArray(day.rainAt)) { const clock = st.start + i * 600; wet = clock >= day.rainAt[0] * 3600 && clock < day.rainAt[1] * 3600; } else if (rand(st) < 0.15) wet = rand(st) < rain;
    st.rain.plan.push(wet ? Math.round((0.45 + 0.5 * rand(st)) * 100) / 100 : 0);
  }
  st.rain.now = st.rain.plan[0];
  // GlassBox: the districts' appetite.
  st.gb = gbNewState(G.gb, W.grid.nx * W.grid.ny, 1);
  const homes = G.gb.unit('homes'); const kitchens = G.gb.unit('kitchens');
  W.grid.doorsIn.forEach((n, cell) => { if (n > 0) addUnit(G.gb, st.gb, homes, cell, 0); });
  W.grid.kitchensIn.forEach((n, cell) => { if (n > 0) addUnit(G.gb, st.gb, kitchens, cell, 0); });
  setFactors(W, st);
  for (let i = 0; i < 3; i++) gbStep(G.gb, W.grid.graph, st.gb);
  // An arcade round: its own board, points and events (arcade.js); no scripts, no board warmed up.
  if (rules) { initArcade(W, st, rules); return st; }
  // Clock events.
  for (const ev of G.timed) st.timers[ev.name] = firstTime(ev, st);
  hook(W, st, 'start', {});
  // A few orders waiting already: the board as it stood for the last few minutes.
  for (let i = 0; i < (G.board.warm ?? 30); i++) generate(W, st, {});
  return st;
}

const BOT_COLOURS = ['#7a8a99', '#9a7f6a', '#6f8f74', '#8c7a9e', '#a08a52', '#6f8e95', '#a07070', '#7d8a5c'];

function newRider(G, r) {
  return {
    seat: r.seat, name: r.name || `Rider ${r.seat + 1}`, color: r.color || '#e05a3a', human: r.human !== false,
    rating: r.rating ?? G.rating.start, stima: r.stima ?? 0,
    pay: 0, tips: 0, bonus: 0, spent: 0, deliveries: 0, late: 0, onTime: 0, noShows: 0, dropped: 0,
    eaten: 0, shared: 0, given: 0, received: 0, kindness: 0, waters: 0, km: 0, qSum: 0,
    active: [], leftovers: [], bot: null, spends: {},
  };
}

const firstTime = (ev, st) => {
  if (ev.at !== null) return ev.atRel ? ev.at : ev.at - st.start;
  return ev.every + Math.round(ev.jitter * (rand(st) * 2 - 1));
};

/** Each district's factor: its doors (people) against the average, times the meals' curve. */
function setFactors(W, st) {
  const meals = W.G.curves.meals || W.G.curves.flat;
  const k = curveAt(meals, st.start + st.t) * st.demand;
  W.grid.doorsIn.forEach((n, cell) => { st.gb.factor[cell] = (n / (W.grid.avgDoors || 1)) * k; });
}

export const riderOf = (st, seat) => st.riders.find((r) => r.seat === seat);
const msg = (st, key, args = {}, seat = null) => { st.msgs.push({ t: st.t, key, args, seat }); if (st.msgs.length > 80) st.msgs.splice(0, st.msgs.length - 80); };

/** Advances the shift by one step. */
export function step(W, st) {
  if (st.over) return;
  const { G } = W;
  st.t += G.time.step; st.step++;
  // Weather.
  const slice = Math.min(st.rain.plan.length - 1, Math.floor(st.t / 600));
  const before = st.rain.now;
  st.rain.now = st.rain.set !== null && (st.rain.until === null || st.t < st.rain.until) ? st.rain.set : st.rain.plan[slice];
  if (st.rain.set !== null && st.rain.until !== null && st.t >= st.rain.until) st.rain.set = null;
  if (before <= 0.3 && st.rain.now > 0.3) { msg(st, 'msg.rain_starts'); hook(W, st, 'rain', {}); }
  // GlassBox, once a game minute.
  if (st.t % 60 < G.time.step) { setFactors(W, st); gbStep(G.gb, W.grid.graph, st.gb); }
  // Orders nobody took leave the board.
  for (const o of st.orders) if (o.status === 'open' && st.t > o.offerUntil) o.status = 'gone';
  // New orders.
  if (st.arcade) arcadeStep(W, st);
  else for (const o of generate(W, st, {})) hook(W, st, 'order', { order: o });
  // The computer riders.
  for (const r of st.riders) if (r.bot && !r.human) botStep(W, st, r, api);
  // Timed events.
  if (!st.arcade) for (const ev of G.timed) {
    const at = st.timers[ev.name];
    if (at === null || at === undefined || st.t < at) continue;
    runEvent(W, st, ev, {});
    st.timers[ev.name] = ev.once || ev.at !== null ? null : st.t + ev.every + Math.round(ev.jitter * (rand(st) * 2 - 1));
  }
  hook(W, st, 'step', {});
  if (st.start + st.t >= st.end) finish(W, st);
}

/** The end of the shift: what riders still carry goes back, the end's hooks, the goals' bonuses. */
export function finish(W, st) {
  if (st.over) return;
  for (const o of st.orders) {
    if (o.status === 'taken' || o.status === 'picked') { o.status = 'returned'; const r = riderOf(st, o.rider); if (r) r.active = r.active.filter((id) => id !== o.id); }
    if (o.status === 'open') o.status = 'gone';
  }
  hook(W, st, 'end', {});
  st.over = true;
}

// ---- Commands -----------------------------------------------------------------------------------

/** Applies a command; returns { ok, why }. cmd: { op, faction (the seat), ... }. */
export function apply(W, st, cmd) {
  st.cmds++;
  const seat = cmd.faction ?? cmd.seat;
  const r = riderOf(st, seat);
  const at = Math.max(st.t, Math.min(st.t + W.G.time.step, Number.isFinite(cmd.at) ? cmd.at : st.t));
  if (cmd.op === 'rider') {
    // A person's rider enters the shift, or comes back to it.
    if (r) { r.human = true; if (cmd.name) r.name = String(cmd.name).slice(0, 24); return { ok: true }; }
    if (st.riders.filter((x) => x.human).length >= (W.G.board.maxRiders || 16)) return { ok: false, why: 'full' };
    st.riders.push(newRider(W.G, { seat, name: String(cmd.name || '').slice(0, 24) || undefined, color: typeof cmd.color === 'string' ? cmd.color.slice(0, 16) : undefined,
      human: true, rating: Number.isFinite(cmd.rating) ? Math.max(W.G.rating.min, Math.min(W.G.rating.max, cmd.rating)) : undefined, stima: Number.isFinite(cmd.stima) ? Math.max(0, Math.min(50, Math.round(cmd.stima))) : 0 }));
    if (st.arcade) arcadeRider(st, st.riders[st.riders.length - 1], cmd.team);
    return { ok: true };
  }
  if (cmd.op === 'claim') { if (r) { r.human = true; } return { ok: true }; }
  if (cmd.op === 'release') {
    // The person has gone: what they had accepted goes back, a computer rider takes the seat.
    if (r && r.human) {
      for (const id of r.active) { const o = st.orders.find((x) => x.id === id); if (!o) continue; if (o.status === 'taken' && at < o.offerUntil) { o.status = 'open'; o.rider = -1; } else o.status = 'returned'; }
      r.active = []; r.human = false;
      r.bot = newBot(W, st, seat);
    }
    return { ok: true };
  }
  if (!r) return { ok: false, why: 'no-rider' };
  if (st.over) return { ok: false, why: 'over' };
  switch (cmd.op) {
    case 'sign': r.name = String(cmd.name || '').slice(0, 24) || r.name; return { ok: true };
    case 'accept': return accept(W, st, r, cmd.order, at);
    case 'pickup': return pickup(W, st, r, cmd.order, at);
    case 'deliver': return deliver(W, st, r, cmd.order, at, Number.isFinite(cmd.q) ? cmd.q : 90, cmd);
    case 'drop': return drop(W, st, r, cmd.order, at);
    case 'leftover': return leftover(W, st, r, cmd.order, cmd.how, cmd.to, at);
    case 'spend': return spend(W, st, r, cmd.item, at);
    default: return st.arcade && ARCADE_OPS.includes(cmd.op) ? arcadeApply(W, st, r, cmd, at) : { ok: false, why: 'unknown-op' };
  }
}

const orderOf = (st, id) => st.orders.find((o) => o.id === id);

/** May rider r see order o on the board now? (The algorithm shows new orders first to the best rated.) */
export function visible(W, st, r, o, at = st.t) {
  if (st.arcade) return o.status === 'open';
  return o.status === 'open' && (r.rating >= W.G.rating.priority || at >= o.created + W.G.rating.delay);
}

function accept(W, st, r, id, at) {
  const o = orderOf(st, id);
  if (!o || o.status !== 'open') { msg(st, 'msg.taken_already', { id }, r.seat); return { ok: false, why: 'taken' }; }
  if (!visible(W, st, r, o, at)) return { ok: false, why: 'not-yet' };
  if (r.active.length >= (W.G.board.maxCarry || 6)) return { ok: false, why: 'full' };
  o.status = 'taken'; o.rider = r.seat; o.accepted = at;
  r.active.push(o.id);
  hook(W, st, 'accept', { order: o, rider: r });
  return { ok: true };
}

function pickup(W, st, r, id, at) {
  const o = orderOf(st, id);
  if (!o || o.status !== 'taken' || o.rider !== r.seat) return { ok: false, why: 'not-yours' };
  if (at < o.ready) return { ok: false, why: 'not-ready' };
  o.status = 'picked'; o.picked = at;
  if (st.arcade) arcadePickup(W, st, r, o, at);
  hook(W, st, 'pickup', { order: o, rider: r });
  return { ok: true };
}

function deliver(W, st, r, id, at, q, cmd = {}) {
  const o = orderOf(st, id);
  if (!o || o.status !== 'picked' || o.rider !== r.seat) return { ok: false, why: 'not-carried' };
  q = Math.max(0, Math.min(100, Math.round(q)));
  r.active = r.active.filter((x) => x !== o.id);
  o.done = at; o.q = q;
  r.km = round2(r.km + o.km);
  if (o.noShow) {
    // Nobody opens the door. The platform pays its fee (this time), and the food is the rider's.
    o.status = 'noshow';
    o.pay = round2(o.offer * W.G.pay.noshow);
    r.pay = round2(r.pay + o.pay);
    r.noShows++;
    r.leftovers.push(o.id);
    if (st.arcade) arcadeDeliver(W, st, r, o, at, q, cmd);
    msg(st, 'msg.noshow', { id: o.id, kind: o.kind }, r.seat);
    hook(W, st, 'noshow', { order: o, rider: r });
    return { ok: true, noShow: true };
  }
  const p = deliveryPay(W, st, o, at, q, r);
  o.status = 'done'; o.pay = round2(p.fee + p.early); o.tip = p.tip; o.late = p.late;
  r.pay = round2(r.pay + o.pay); r.tips = round2(r.tips + p.tip);
  r.deliveries++; r.qSum += q;
  if (p.late > 0) r.late++; else r.onTime++;
  const was = r.rating;
  r.rating = rate(W.G, r.rating, p.score);
  // Deliveries ease the district's appetite.
  const ap = W.G.gb.map('Appetite');
  if (ap !== null) { const door = W.city.addrs[o.to]; const cell = W.grid.cellOf(door.x, door.y); st.gb.maps[ap][cell] = Math.max(0, st.gb.maps[ap][cell] - (W.G.board.appetiteTake ?? 3)); }
  if (st.arcade) arcadeDeliver(W, st, r, o, at, q, cmd);
  msg(st, 'msg.delivered', { id: o.id, pay: o.pay, tip: p.tip, late: p.late, rating: r.rating, was }, r.seat);
  hook(W, st, 'deliver', { order: o, rider: r });
  if (p.late > 0) hook(W, st, 'late', { order: o, rider: r });
  return { ok: true };
}

function drop(W, st, r, id, at) {
  const o = orderOf(st, id);
  if (!o || o.rider !== r.seat || !['taken', 'picked'].includes(o.status)) return { ok: false, why: 'not-yours' };
  r.active = r.active.filter((x) => x !== o.id);
  if (o.status === 'taken' && at < o.offerUntil) { o.status = 'open'; o.rider = -1; } else o.status = 'returned';
  r.dropped++;
  r.rating = rate(W.G, r.rating, W.G.rating.dropped);
  return { ok: true };
}

function leftover(W, st, r, id, how, to, at) {
  const o = orderOf(st, id);
  if (!o || !r.leftovers.includes(id)) return { ok: false, why: 'no-food' };
  if (how === 'share') {
    const other = riderOf(st, to);
    if (!other || other === r) return { ok: false, why: 'no-one' };
    other.received++; other.stima++; r.shared++; r.stima++;
    o.status = 'shared'; o.with = other.seat;
    msg(st, 'msg.shared', { id, from: r.seat, to: other.seat }, null);
  } else if (how === 'gift') {
    r.given++; r.kindness++; r.stima += 2;
    o.status = 'given';
    msg(st, 'msg.gift', { id, kind: o.kind }, r.seat);
  } else if (how === 'eat') {
    r.eaten++;
    o.status = 'eaten';
  } else return { ok: false, why: 'how' };
  r.leftovers = r.leftovers.filter((x) => x !== id);
  o.leftAt = at;
  if (st.arcade) arcadeLeftover(W, st, r, how, how === 'share' ? riderOf(st, to) : null);
  hook(W, st, 'leftover', { order: o, rider: r, how });
  return { ok: true };
}

function spend(W, st, r, item, at) {
  const price = servicePrice(W, item);
  if (price === null) return { ok: false, why: 'unknown-item' };
  r.spent = round2(r.spent + price);
  r.spends[item] = (r.spends[item] || 0) + 1;
  if (item === 'water') r.waters++;
  return { ok: true, price, at };
}

// ---- What the computer riders use (bots.js) ------------------------------------------------------

const api = { accept, pickup, deliver, leftover, visible, orderOf, msg };

// ---- Scripts --------------------------------------------------------------------------------------

function hook(W, st, name, ctx) {
  if (st.arcade) return;   // a round has its own events (arcade.js), not the shift's scripts
  for (const ev of W.G.byHook.get(name) || []) runEvent(W, st, ev, ctx);
}

function runEvent(W, st, ev, ctx) {
  if (ev.after && !st.fired[ev.after]) return;
  if (ev.once && st.fired[ev.name]) return;
  for (const s of ev.steps) {
    if (s.t === 'if') { if (!s.c.every((c) => test(W, st, ctx, c))) return; } else if (s.t === 'chance') { if (rand(st) >= s.p) return; } else effect(W, st, ctx, s.e);
  }
  st.fired[ev.name] = (st.fired[ev.name] || 0) + 1;
}

function quantity(W, st, ctx, q) {
  const [head, ...rest] = q.split('.');
  const key = rest.join('.');
  switch (head) {
    case 'time': return st.start + st.t;
    case 'elapsed': return st.t / 60;
    case 'hour': return Math.floor((st.start + st.t) / 3600) % 24;
    case 'rain': return st.rain.now;
    case 'open': return st.orders.filter((o) => o.status === 'open').length;
    case 'riders': return st.riders.length;
    case 'demand': return st.demand;
    case 'surge': return st.surge;
    case 'order': { const o = ctx.order; if (!o) return null; if (key === 'late') return o.late || 0; return o[key] ?? null; }
    case 'rider': { const r = ctx.rider; if (!r) return null; if (key === 'earned') return money(r).net; return r[key] ?? null; }
    case 'ctx': return ctx[key] ?? null;
    case 'var': return st.vars[key] ?? 0;
    case 'day': { const v = st.flags[key]; return v === true ? 1 : v === false || v === undefined ? 0 : v; }
    default: return null;
  }
}

function test(W, st, ctx, c) {
  const v = quantity(W, st, ctx, c.q);
  if (v === null || v === undefined) return false;
  if (typeof c.v === 'string' || typeof v === 'string') return c.cmp === 'is' ? String(v) === String(c.v) : c.cmp === 'isNot' ? String(v) !== String(c.v) : false;
  if (c.cmp === 'isNot') return Math.abs(v - c.v) >= 1e-9;
  return cmpTest(c.cmp, v, c.v);
}

function effect(W, st, ctx, e) {
  switch (e.t) {
    case 'demand': st.demand = e.op === 'set' ? e.f : st.demand * e.f; break;
    case 'surge': st.surge = e.n; break;
    case 'rain': st.rain.set = e.f; st.rain.until = e.mins ? st.t + e.mins * 60 : null; st.rain.now = e.f; break;
    case 'noshow': st.noshow = e.p; break;
    case 'message': msg(st, e.key, { arg: e.arg, id: ctx.order?.id }, ctx.rider?.seat ?? null); break;
    case 'bonus': for (const r of ctx.rider ? [ctx.rider] : st.riders) { r.bonus = round2(r.bonus + e.n); } msg(st, 'msg.bonus', { n: e.n, why: e.why }, ctx.rider?.seat ?? null); break;
    case 'rating': for (const r of ctx.rider ? [ctx.rider] : st.riders) r.rating = Math.max(W.G.rating.min, Math.min(W.G.rating.max, Math.round((r.rating + e.n) * 1000) / 1000)); break;
    case 'var': st.vars[e.name] = e.op === 'set' ? e.n : (st.vars[e.name] || 0) + e.n; break;
    case 'spawn': { const k = W.byId.get(e.kind); if (k) for (let i = 0; i < e.n; i++) makeOrder(W, st, k); break; }
    case 'end': finish(W, st); break;
    default: break;
  }
}

// ---- Results, replays, fingerprints ---------------------------------------------------------------

/** A rider's shift: money, deliveries, the day's goals and stars. */
export function results(W, st, seat, day = null) {
  const r = riderOf(st, seat);
  if (!r) return null;
  const m = money(r);
  const goals = (day?.goals || []).map((g) => ({ ...g, done: goalDone(st, r, g) }));
  const stars = day?.stars ? day.stars.filter((x) => m.net >= x * (W.city.b.pay ?? 1)).length : 0;
  const ranking = [...st.riders].sort((a, b) => money(b).net - money(a).net).map((x) => x.seat);
  const out = { seat, name: r.name, ...m, deliveries: r.deliveries, late: r.late, onTime: r.onTime, noShows: r.noShows, rating: r.rating, stima: r.stima,
    eaten: r.eaten, shared: r.shared, given: r.given, km: r.km, quality: r.deliveries ? Math.round(r.qSum / r.deliveries) : 0, goals, stars, place: ranking.indexOf(seat) + 1, of: ranking.length };
  if (st.arcade) {
    // A round ranks by points (a race by deliveries first).
    const race = st.arcade.rules.party === 'race';
    const rk = [...st.riders].sort((a, b) => (race ? (b.deliveries + b.noShows) - (a.deliveries + a.noShows) : 0) || b.a.score - a.a.score || a.seat - b.seat).map((x) => x.seat);
    Object.assign(out, { arcade: JSON.parse(JSON.stringify(r.a)), score: r.a.score, place: rk.indexOf(seat) + 1, stars: 0 });
  }
  return out;
}

function goalDone(st, r, g) {
  const v = { deliveries: r.deliveries, earned: money(r).net, rating: r.rating, kindness: r.kindness + r.shared, water: r.waters, ontime: r.onTime, noshow: r.noShows, late: r.late }[g.kind];
  if (v === undefined) return false;
  return g.kind === 'late' ? v <= g.n : v >= g.n;
}

/** Rebuilds a shift from its settings and its log ([{op: 'step'} | command]). */
export function replay(W, opts, log) {
  const st = newShift(W, opts);
  for (const c of log) { if (c.op === 'step') step(W, st); else apply(W, st, c); }
  return st;
}

export { fingerprint, money, randInt };
