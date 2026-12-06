// The arcade round: the same shared shift (shift.js), with other rules when the start names them
// (`rules.mode = "arcade"`). A shift without them never comes here, so a realistic shift, its saves
// and its fingerprints are exactly what they were.
//
// What changes in a round:
//   - the board: orders pop up close to each rider (around where the rider last told the room it
//     was: `here` events, a kitchen at a pickup, a door at a delivery), a few at a time, short-lived,
//     one of them "hot" (double points); kitchens have them ready or almost ready (a few seconds:
//     wait for it and it is fresh from the oven, a bonus); with `quickKitchens` off, the kinds'
//     own preparation times
//   - points: every delivery scores (its length, on time or late, the food's state, the combo, a
//     second order still in the bag, a perfect stop at the door, fresh food, rain), and the combo
//     grows with deliveries chained without idling (`combo`); an on-time drop adds seconds to the
//     round (`timeBonus`), up to its longest
//   - special orders (`specials`): a wedding cake, a forgotten passport to the station, cat food,
//     a birthday surprise to ring at its exact second
//   - street events (`streetEvents`): a market, roadworks, a parade close a street for a while
//     (on foot or with a hop), a festival in a square pays more
//   - party rules: `steal` (ride through a rival to take the order they carry: a claim
//     `steal:<order>:<times stolen>`, protected for a while after a pickup, a cooldown for the
//     thief), `relay` (hand an order to a teammate: the `relay` event), `live` (a dinner rush, a
//     storm, a golden order, at fixed moments of the round from its seed), teams
//   - style (`style` events): what a rider's own riding earned (drifts, hops, slipstreams, a
//     shortcut, a yellow light's gamble), capped, so that everyone's score agrees
// Times in [arcade] are real seconds at speed 1 (multiplied by [time] scale into game seconds).
import { rand, randInt, weighted } from './rng.js';
import { rideLength } from './route.js';
import { round2 } from './orders.js';
import { F } from './city.js';

/** The engine's numbers for a round ([arcade] in game.toml overrides them). */
export const ARCADE_DEFAULTS = {
  round: 180, maxRound: 300, relaxed: 1.3,
  near: 450, minNear: 40, dropMin: 160, dropMax: 620, perRider: 3, max: 24, life: 40, hotLife: 28, maxSize: 3, sizeCap: 2,
  points: 50, perKm: 100, hot: 2, early: 0.1, late: 0.5,
  dueBase: 22, duePerKm: 150, almost: 0.35, almostMin: 3, almostMax: 7, fresh: 0.3, freshWindow: 4,
  comboWindow: 22, comboMax: 9, stack: 0.25, perfect: 50, timeBonus: 5, timeBonusRelaxed: 8, rain: 0.3,
  noshowPoints: 0.5, giftPoints: 120, sharePoints: 60,
  special: 0.08, cake: 4, passport: 3, catfood: 2, birthday: 4, golden: 5, birthdayWindow: 8,
  protect: 8, stealCooldown: 20, relayPoints: 60, stylePerEvent: 400,
  street: 3, streetMin: 35, streetMax: 60, festival: 0.5, festivalRadius: 90,
  live: 3, rushFor: 30, rushMore: 2, stormFor: 40,
};

/** The rules a round may have, all off unless named. Party rules are a room's. */
export const RULE_KEYS = ['combo', 'timeBonus', 'quickKitchens', 'specials', 'streetEvents', 'perfectStop', 'skill', 'relaxed', 'steal', 'relay', 'live', 'teams'];

/** A start event's rules, cleaned: { mode, ...booleans } or null when not an arcade round. */
export function arcadeRules(x) {
  if (!x || typeof x !== 'object' || x.mode !== 'arcade') return null;
  const out = { mode: 'arcade' };
  for (const k of RULE_KEYS) out[k] = x[k] === true;
  out.party = ['race', 'teams'].includes(x.party) ? x.party : null;
  return out;
}

const A = (W) => ({ ...ARCADE_DEFAULTS, ...(W.G.arcade || {}) });
const secs = (W, s) => Math.round(s * W.G.time.scale);
const SPECIAL_FROM = { cake: ['bakery', 'pastry'], passport: ['cafe', 'bar'], catfood: ['supermarket', 'convenience', 'greengrocer', 'deli'], birthday: ['bakery', 'pastry', 'pizzeria', 'ice_cream', 'florist'] };

/** What the arcade needs of the city, worked out once a world (not state). */
function prep(W) {
  if (W._arc) return W._arc;
  const { city } = W;
  const CELL = 100;
  const grid = (items) => { const g = new Map(); for (const it of items) { const k = Math.floor(it.x / CELL) * 100003 + Math.floor(it.y / CELL); let l = g.get(k); if (!l) g.set(k, l = []); l.push(it); } return g; };
  const within = (g, x, y, r0, r1) => {
    const out = [];
    for (let cx = Math.floor((x - r1) / CELL); cx <= Math.floor((x + r1) / CELL); cx++) for (let cy = Math.floor((y - r1) / CELL); cy <= Math.floor((y + r1) / CELL); cy++) {
      for (const it of g.get(cx * 100003 + cy) || []) { const d = Math.hypot(it.x - x, it.y - y); if (d >= r0 && d <= r1) out.push(it); }
    }
    return out.sort((a, b) => a.i - b.i);
  };
  // Kitchens: the places some kind of order comes from, with that kind.
  const kindOf = new Map();
  // Only kinds that fit a backpack (a party's order needs a cargo bike: not in a round).
  const maxSize = A(W).maxSize;
  for (const k of W.kinds) if (k.size <= maxSize) for (const i of k.pois) { if (!kindOf.has(i)) kindOf.set(i, []); kindOf.get(i).push(k); }
  const kitchens = city.pois.filter((p) => kindOf.has(p.i));
  W._arc = { kitchens: grid(kitchens), doors: grid(city.doors), within, kindOf, station: null, doorsNear: new Map() };
  // The station: the door nearest a railway line, if the city has one.
  let bd = Infinity;
  for (const f of city.b.rails || []) for (let i = 0; i + 1 < f.length; i += 8) {
    const x = f[i] / 10; const y = f[i + 1] / 10;
    for (const d of within(W._arc.doors, x, y, 0, 120)) { const dd = Math.hypot(d.x - x, d.y - y); if (dd < bd || (dd === bd && d.i < W._arc.station.i)) { bd = dd; W._arc.station = d; } }
  }
  return W._arc;
}

/** Sets a round up on a new shift (shift.js newShift, after its riders). */
export function initArcade(W, st, rules) {
  const N = A(W);
  const span = st.end - st.start;
  st.arcade = {
    rules, here: {}, maxEnd: st.start + Math.max(span, secs(W, N.maxRound * (rules.relaxed ? N.relaxed : 1))),
    street: [], live: [], rush: 0, golden: 0, n: 0,
  };
  for (const r of st.riders) arcadeRider(st, r, null);
  const hub = W.city.hub;
  st.arcade.hub = [Math.round(hub.x), Math.round(hub.y)];
  // Street events and the room's live events: fixed moments, from the seed.
  if (rules.streetEvents) {
    const cands = W.city.E.filter((e) => e.cls >= 3 && e.cls <= 6 && e.len >= 30 && e.len <= 160 && !(e.flags & (F.TRAM | F.NOBIKE | F.TUNNEL | F.BRIDGE)) && Math.hypot(e.pts[0][0] - hub.x, e.pts[0][1] - hub.y) < 750);
    const kinds = ['market', 'roadworks', 'parade', 'festival'];
    for (let i = 0; i < N.street && cands.length; i++) {
      const e = cands[randInt(st, cands.length)];
      const kind = kinds[randInt(st, kinds.length)];
      const from = Math.round(span * (0.12 + 0.27 * i));
      const p = e.pts[Math.floor(e.pts.length / 2)];
      st.arcade.street.push({ id: i + 1, kind, e: e.id, x: Math.round(p[0]), y: Math.round(p[1]), from, until: from + secs(W, N.streetMin + rand(st) * (N.streetMax - N.streetMin)), told: 0 });
    }
  }
  if (rules.live) {
    const kinds = ['rush', 'storm', 'golden'];
    for (let i = 0; i < N.live; i++) st.arcade.live.push({ kind: kinds[(i + randInt(st, 3)) % 3], at: Math.round(span * (0.25 + 0.25 * i)), done: 0 });
  }
}

/** A rider's round: points, the combo, what it did. */
export function arcadeRider(st, r, team) {
  r.a = { score: 0, combo: 0, comboUntil: 0, best: 0, hot: 0, fresh: 0, perfect: 0, stacked: 0, specials: 0, byHand: 0, late: 0, onTime: 0,
    kinds: {}, steals: 0, stolen: 0, relays: 0, lastSteal: -1e9, fastest: 0, style: { drift: 0, hop: 0, slip: 0, shortcut: 0, amber: 0, pts: 0 },
    team: team === 0 || team === 1 ? team : (st.riders.filter((x) => x.human).length + 1) % 2 };
}

const msg = (st, key, args = {}, seat = null) => { st.msgs.push({ t: st.t, key, args, seat }); if (st.msgs.length > 80) st.msgs.splice(0, st.msgs.length - 80); };

/** A step of a round: combos that lapsed, street and live events, new orders near the riders. */
export function arcadeStep(W, st) {
  const N = A(W); const R = st.arcade;
  for (const r of st.riders) if (r.a.combo > 0 && st.t > r.a.comboUntil) { if (r.a.combo >= 2) msg(st, 'arc.combo_lost', { was: r.a.combo }, r.seat); r.a.combo = 0; }
  for (const ev of R.street) {
    if (!ev.told && st.t >= ev.from) { ev.told = 1; msg(st, 'arc.street', { kind: ev.kind, e: ev.e, id: ev.id }); }
    if (ev.told === 1 && st.t >= ev.until) { ev.told = 2; msg(st, 'arc.street_over', { kind: ev.kind, e: ev.e, id: ev.id }); }
  }
  for (const ev of R.live) {
    if (ev.done || st.t < ev.at) continue;
    ev.done = 1;
    if (ev.kind === 'rush') R.rush = st.t + secs(W, N.rushFor);
    if (ev.kind === 'storm') { st.rain.set = 0.85; st.rain.until = st.t + secs(W, N.stormFor); st.rain.now = 0.85; }
    if (ev.kind === 'golden') R.golden = 1;
    msg(st, 'arc.live', { kind: ev.kind });
  }
  // New orders: around each person's rider (the computer riders take what they find).
  const humans = st.riders.filter((r) => r.human);
  const open = st.orders.filter((o) => o.status === 'open');
  const target = N.perRider + (st.t < R.rush ? N.rushMore : 0);
  for (const h of humans) {
    if (open.length >= N.max) break;
    const at = R.here[h.seat] || R.hub;
    const near = open.filter((o) => { const p = W.city.pois[o.from]; return Math.hypot(p.x - at[0], p.y - at[1]) <= N.near; });
    const n = near.length < target ? (st.step <= 2 ? target - near.length : 1) : 0;
    for (let i = 0; i < n; i++) {
      // One hot pick a rider at a time: a new one only when theirs is gone.
      const o = spawn(W, st, at, { hot: i === 0 && !open.some((x) => x.hot && x.for === h.seat), for: h.seat });
      if (o) { open.push(o); near.push(o); }
    }
  }
  if (R.golden === 1) {
    R.golden = 2;
    const ps = humans.map((h) => R.here[h.seat] || R.hub);
    const c = ps.length ? [Math.round(ps.reduce((s, p) => s + p[0], 0) / ps.length), Math.round(ps.reduce((s, p) => s + p[1], 0) / ps.length)] : R.hub;
    const o = spawn(W, st, c, { golden: true, hot: true });
    if (o) msg(st, 'arc.golden', { id: o.id });
  }
}

/** A new order near `at` [x, y]. opts: { hot, golden }. */
export function spawn(W, st, at, opts = {}) {
  const N = A(W); const { G, city } = W; const R = st.arcade; const X = prep(W);
  let kitchens = X.within(X.kitchens, at[0], at[1], N.minNear, N.near);
  if (!kitchens.length) kitchens = X.within(X.kitchens, at[0], at[1], 0, N.near * 2.5);
  if (!kitchens.length) return null;
  // A special now and then: one at a time on the whole board.
  let special = null;
  if (opts.golden) special = 'golden';
  else if (R.rules.specials && rand(st) < N.special && !st.orders.some((o) => o.special && ['open', 'taken', 'picked'].includes(o.status))) {
    const hour = Math.floor(((st.start + st.t) / 3600) % 24);
    const kinds = ['cake', 'birthday', 'catfood', ...(X.station ? ['passport'] : [])].filter((k) => k !== 'catfood' || hour >= 18 || hour < 3);
    const k = kinds[randInt(st, kinds.length)];
    const fit = kitchens.filter((p) => SPECIAL_FROM[k].includes(p.kind));
    if (fit.length) { special = k; kitchens = fit; }
  }
  // The kitchen, by the kinds' shares; its kind.
  const weights = kitchens.map((p) => X.kindOf.get(p.i).reduce((s, k) => s + k.share, 0) / Math.sqrt(1 + X.kindOf.get(p.i).length));
  const poi = kitchens[weighted(st, weights)];
  const ks = X.kindOf.get(poi.i);
  const kind = ks[randInt(st, ks.length)];
  // The door: a short ride from the kitchen (the station, for a passport).
  let door = null;
  if (special === 'passport') door = X.station;
  else {
    let doors = X.doorsNear.get(poi.i);
    if (!doors) { doors = X.within(X.doors, poi.x, poi.y, N.dropMin, N.dropMax); X.doorsNear.set(poi.i, doors); }
    if (!doors.length) return null;
    // A door near as the crow flies may be far round the blocks: a few tries for a short ride.
    let bestKm = Infinity;
    for (let tries = 0; tries < 4; tries++) {
      const d = doors[randInt(st, doors.length)];
      const k = rideLength(city, poi.at, d.at, 'bike');
      if (k < bestKm) { bestKm = k; door = d; }
      if (k <= N.dropMax * 1.5) break;
    }
  }
  if (!door) return null;
  const km = Math.round(rideLength(city, poi.at, door.at, 'bike') / 10) / 100;
  if (!Number.isFinite(km) || km <= 0 || (special === 'passport' && km > 1.6)) return null;
  const t = st.t;
  let ready = t;
  let almost = false;
  if (!R.rules.quickKitchens) ready = Math.round(t + (kind.prep[0] + rand(st) * (kind.prep[1] - kind.prep[0])) * 60);
  else if (rand(st) < N.almost) { almost = true; ready = t + secs(W, N.almostMin + rand(st) * (N.almostMax - N.almostMin)); }
  const relax = R.rules.relaxed ? N.relaxed : 1;
  const slack = special === 'cake' ? 1.4 : special === 'passport' ? 0.85 : 1;
  const due = Math.round(ready + secs(W, (N.dueBase + km * N.duePerKm) * relax * slack));
  let pts = Math.round((N.points + km * N.perKm) / 10) * 10;
  const mult = special ? N[special] : opts.hot ? N.hot : 1;
  pts *= mult;
  const P = G.pay;
  const offer = round2((P.base + P.perKm * km + kind.extra) * (city.b.pay ?? 1) * (special ? 1.5 : 1));
  const life = secs(W, (opts.hot ? N.hotLife : N.life) * relax);
  const o = {
    id: st.nextId++, kind: kind.id, from: poi.i, to: door.i, created: t, ready, offerUntil: t + life, due, km, offer,
    size: special === 'cake' ? 3 : Math.min(kind.size, N.sizeCap), name: randInt(st, 1000), noShow: !special && rand(st) < st.noshow, status: 'open', rider: -1,
    pts, hot: !!opts.hot,
  };
  if (almost) o.almost = true;
  if (opts.hot && opts.for !== undefined) o.for = opts.for;
  if (special) o.special = special;
  if (special === 'birthday') { o.exact = Math.round(ready + secs(W, (N.dueBase + km * N.duePerKm) * 0.9 * relax)); o.due = o.exact + secs(W, N.birthdayWindow); }
  st.orders.push(o);
  R.n++;
  return o;
}

/** A pickup in a round: the combo kept alive, fresh food when it was waited for. */
export function arcadePickup(W, st, r, o, at) {
  const N = A(W);
  if (o.almost && at - o.ready <= secs(W, N.freshWindow)) o.fresh = true;
  if (st.arcade.rules.combo && r.a.combo > 0) r.a.comboUntil = Math.max(r.a.comboUntil, at + secs(W, N.comboWindow * (st.arcade.rules.relaxed ? N.relaxed : 1)));
  st.arcade.here[r.seat] = [Math.round(W.city.pois[o.from].x), Math.round(W.city.pois[o.from].y)];
}

/** The points of a delivery (or a no-show) in a round. cmd: { perfect, hand }. Returns them. */
export function arcadeDeliver(W, st, r, o, at, q, cmd = {}) {
  const N = A(W); const R = st.arcade; const ru = R.rules; const a = r.a;
  const door = W.city.addrs[o.to];
  R.here[r.seat] = [Math.round(door.x), Math.round(door.y)];
  const relax = ru.relaxed ? N.relaxed : 1;
  const late = at > o.due;
  let pts = o.pts;
  const parts = { base: o.pts };
  if (o.noShow) pts = Math.round(pts * N.noshowPoints);
  else {
    if (o.special === 'cake' && q < 60) { pts = Math.round(pts * 0.3); parts.broken = 1; }
    if (o.special === 'birthday' && at < o.exact - secs(W, N.birthdayWindow)) { pts = Math.round(pts * N.late); parts.early = 1; }
    if (late) { pts = Math.round(pts * N.late); parts.late = 1; } else if (o.due - at > (o.due - o.ready) * 0.3) { pts = Math.round(pts * (1 + N.early)); parts.quick = 1; }
    pts = Math.round(pts * (q >= 90 ? 1 : 0.5 + q / 200));
    if (o.fresh) { pts = Math.round(pts * (1 + N.fresh)); parts.fresh = 1; }
    if (st.rain.now > 0.3) { pts = Math.round(pts * (1 + N.rain)); parts.rain = 1; }
    const fest = R.street.find((ev) => ev.kind === 'festival' && at >= ev.from && at < ev.until && Math.hypot(ev.x - door.x, ev.y - door.y) < N.festivalRadius);
    if (fest) { pts = Math.round(pts * (1 + N.festival)); parts.festival = 1; }
  }
  // The combo: deliveries chained without idling.
  let mult = 1;
  if (ru.combo) {
    if (late) a.combo = 0;
    else { a.combo = at <= a.comboUntil || a.combo === 0 ? a.combo + 1 : 1; mult = Math.min(N.comboMax, a.combo); a.comboUntil = at + secs(W, N.comboWindow * relax); }
    a.best = Math.max(a.best, a.combo);
  }
  const stack = r.active.some((id) => { const x = st.orders.find((y) => y.id === id); return x && x.status === 'picked'; });
  if (stack) { pts = Math.round(pts * (1 + N.stack)); parts.stack = 1; a.stacked++; }
  pts *= mult;
  if (cmd.perfect && ru.perfectStop && !o.noShow) { pts += N.perfect * mult; parts.perfect = 1; a.perfect++; }
  a.score += pts;
  if (o.hot) a.hot++;
  if (o.fresh) a.fresh++;
  if (o.special && !o.noShow) a.specials++;
  if (cmd.hand) a.byHand++;
  if (late) a.late++; else a.onTime++;
  if (!o.noShow) a.kinds[o.kind] = (a.kinds[o.kind] || 0) + (late ? 0 : 1);
  if (o.picked !== undefined) { const took = at - o.picked; if (!a.fastest || took < a.fastest) a.fastest = took; }
  o.score = pts;
  // Seconds for the round, for an on-time drop.
  let tb = 0;
  if (ru.timeBonus && !late && !o.noShow) { const before = st.end; st.end = Math.min(R.maxEnd, st.end + secs(W, ru.relaxed ? N.timeBonusRelaxed : N.timeBonus)); tb = Math.round((st.end - before) / W.G.time.scale); }
  msg(st, 'arc.scored', { id: o.id, pts, mult, combo: a.combo, tb, late: late ? 1 : 0, ...parts, special: o.special || null }, r.seat);
  return pts;
}

/** What a no-show's food did in a round: a gift or a share scores (kindness counts). */
export function arcadeLeftover(W, st, r, how, to) {
  const N = A(W);
  if (how === 'gift') { r.a.score += N.giftPoints; msg(st, 'arc.kind', { pts: N.giftPoints }, r.seat); }
  if (how === 'share' && to) { r.a.score += N.sharePoints; to.a.score += N.sharePoints; msg(st, 'arc.kind', { pts: N.sharePoints }, r.seat); }
}

/** A round's own commands: here, style, steal, relay. */
export function arcadeApply(W, st, r, cmd, at) {
  const N = A(W); const R = st.arcade; const ru = R.rules;
  const num = (x, lo, hi) => Number.isFinite(x) && x >= lo && x <= hi;
  switch (cmd.op) {
    case 'here': {
      const [x0, y0, x1, y1] = W.city.bounds;
      if (!num(cmd.x, x0 - 50, x1 + 50) || !num(cmd.y, y0 - 50, y1 + 50)) return { ok: false, why: 'where' };
      R.here[r.seat] = [Math.round(cmd.x), Math.round(cmd.y)];
      return { ok: true };
    }
    case 'style': {
      if (!ru.skill) return { ok: false, why: 'off' };
      const s = r.a.style;
      for (const k of ['drift', 'hop', 'slip', 'shortcut', 'amber']) if (num(cmd[k], 0, 20)) s[k] += Math.round(cmd[k]);
      const pts = num(cmd.pts, -N.stylePerEvent, N.stylePerEvent) ? Math.round(cmd.pts) : 0;
      s.pts += pts; r.a.score = Math.max(0, r.a.score + pts);
      return { ok: true };
    }
    case 'steal': {
      if (!ru.steal) return { ok: false, why: 'off' };
      const o = st.orders.find((x) => x.id === cmd.order);
      if (!o || o.status !== 'picked' || o.rider === r.seat || (o.stolen || 0) !== (cmd.gen || 0)) return { ok: false, why: 'gone' };
      const v = st.riders.find((x) => x.seat === o.rider);
      if (!v) return { ok: false, why: 'gone' };
      if (ru.teams && v.a.team === r.a.team) return { ok: false, why: 'team' };
      if (at < Math.max(o.picked, o.stolenAt ?? -1e9) + secs(W, N.protect)) return { ok: false, why: 'protected' };
      if (at < r.a.lastSteal + secs(W, N.stealCooldown)) return { ok: false, why: 'cooldown' };
      v.active = v.active.filter((id) => id !== o.id);
      r.active.push(o.id);
      o.rider = r.seat; o.stolen = (o.stolen || 0) + 1; o.stolenAt = at;
      r.a.steals++; r.a.lastSteal = at; v.a.stolen++;
      if (v.a.combo > 0) v.a.combo = Math.max(0, v.a.combo - 1);
      if (v.bot && !v.human) { v.bot.phase = 'idle'; v.bot.order = null; v.bot.path = null; v.bot.rest = st.t + W.G.bots.pause; }
      msg(st, 'arc.stolen', { id: o.id, by: r.seat, from: v.seat });
      return { ok: true };
    }
    case 'relay': {
      if (!ru.relay) return { ok: false, why: 'off' };
      const o = st.orders.find((x) => x.id === cmd.order);
      const to = st.riders.find((x) => x.seat === cmd.to);
      if (!o || o.status !== 'picked' || o.rider !== r.seat || !to || to === r || !to.human) return { ok: false, why: 'gone' };
      if (ru.teams && to.a.team !== r.a.team) return { ok: false, why: 'team' };
      r.active = r.active.filter((id) => id !== o.id);
      to.active.push(o.id);
      o.rider = to.seat; o.relays = (o.relays || 0) + 1; o.stolenAt = at;
      r.a.relays++; r.a.score += N.relayPoints; to.a.score += N.relayPoints;
      msg(st, 'arc.relay', { id: o.id, from: r.seat, to: to.seat, pts: N.relayPoints });
      return { ok: true };
    }
    default: return { ok: false, why: 'unknown-op' };
  }
}

/** Is a street closed now (a street event)? For the rider's own riding: on foot there (or a hop). */
export function closedStreets(st) {
  if (!st?.arcade) return null;
  const out = new Set();
  for (const ev of st.arcade.street) if (ev.kind !== 'festival' && st.t >= ev.from && st.t < ev.until) out.add(ev.e);
  return out;
}

/** A round's objective, met? obj: { kind, n, of (a kind of order, for "kind") }. */
export function objectiveValue(st, seat, obj) {
  const r = st.riders.find((x) => x.seat === seat);
  if (!r || !r.a) return 0;
  const a = r.a;
  switch (obj.kind) {
    case 'deliveries': return r.deliveries + r.noShows;
    case 'score': return a.score;
    case 'combo': return a.best;
    case 'kind': return a.kinds[obj.of] || 0;
    case 'ontime': return a.late === 0 ? a.onTime : 0;
    case 'gift': return r.given + r.shared;
    case 'hand': return a.byHand;
    case 'perfect': return a.perfect;
    case 'hot': return a.hot;
    case 'fresh': return a.fresh;
    case 'special': return a.specials;
    case 'stack': return a.stacked;
    case 'drift': return a.style.drift;
    case 'hop': return a.style.hop;
    case 'slip': return a.style.slip;
    case 'shortcut': return a.style.shortcut;
    case 'steal': return a.steals;
    case 'relay': return a.relays;
    default: return 0;
  }
}
export const objectiveDone = (st, seat, obj) => objectiveValue(st, seat, obj) >= obj.n;

/** The party's awards at the end: [{ award, seat, value }] (the fastest delivery, the kindest, the best combo, the most shortcuts, the thief, the relay). */
export function awards(st) {
  const humans = st.riders.filter((r) => r.a);
  const best = (f, min = 1, low = false) => {
    let pick = null; let bv = low ? Infinity : -Infinity;
    for (const r of humans) { const v = f(r); if (v === null || v < min) continue; if (low ? v < bv : v > bv) { bv = v; pick = r; } }
    return pick ? { seat: pick.seat, value: bv } : null;
  };
  const out = [];
  const add = (award, x) => { if (x) out.push({ award, ...x }); };
  add('fastest', best((r) => r.a.fastest || null, 1, true));
  add('kindest', best((r) => r.given + r.shared));
  add('combo', best((r) => r.a.best, 2));
  add('shortcut', best((r) => r.a.style.shortcut));
  add('thief', best((r) => r.a.steals));
  add('relay', best((r) => r.a.relays));
  return out;
}

/** The ranking of a round: by score (race: by deliveries, then score); teams summed. */
export function standings(st) {
  const rows = st.riders.filter((r) => r.a).map((r) => ({ seat: r.seat, score: r.a.score, deliveries: r.deliveries + r.noShows, team: r.a.team, human: r.human }));
  const race = st.arcade?.rules.party === 'race';
  rows.sort((a, b) => (race ? b.deliveries - a.deliveries : 0) || b.score - a.score || a.seat - b.seat);
  const teams = [0, 1].map((t) => ({ team: t, score: rows.filter((x) => x.team === t && x.human).reduce((s, x) => s + x.score, 0) }));
  return { rows, teams };
}
