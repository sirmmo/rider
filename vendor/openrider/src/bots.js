// The computer riders. They live inside the shared state (shift.js), so every browser moves them
// alike: each step a bot rides its route for the step's time at its speed, takes an order when it
// is free (the best pay for the way, within reach, after a moment's thought), waits at the
// kitchen, rides to the door, and eats a no-show's food (bots are not sentimental). Their speed is
// the bike's, times bots.speed. Their way is the app's route (route.js), kept in the state as
// steps with where along it they are, so the views can glide them between steps.
import { rand, randInt } from './rng.js';
import { route, PROFILES } from './route.js';

/** A new computer rider at the hub (a little spread out). */
export function newBot(W, st, i) {
  const { city, G } = W;
  const hub = city.hub;
  return { speed: Math.round(PROFILES.bike.speed * G.bots.speed * (0.92 + 0.16 * rand(st)) * 100) / 100, e: hub.e, d: hub.d, dir: 1, path: null, len: 0, pos: 0, p0: 0, phase: 'idle', order: null, rest: st.t + (3 + randInt(st, 8)) * G.time.step };
}

/** Where a bot is on its path at `pos` metres: { e, d, dir }. */
export function onPath(bot, pos) {
  let acc = 0;
  for (const [e, dir, d0, d1] of bot.path) {
    const l = Math.abs(d1 - d0);
    if (acc + l >= pos) { const k = pos - acc; return { e, d: d0 + dir * k, dir }; }
    acc += l;
  }
  const last = bot.path[bot.path.length - 1];
  return { e: last[0], d: last[3], dir: last[1] };
}

function go(W, bot, to) {
  const r = route(W.city, { e: bot.e, d: bot.d }, to, 'bike', { dir: bot.dir });
  if (!r) return false;
  bot.path = r.steps.map((s) => [s.e, s.dir, Math.round(s.d0 * 100) / 100, Math.round(s.d1 * 100) / 100]);
  bot.len = Math.round(r.length * 100) / 100; bot.pos = 0; bot.p0 = 0;
  return true;
}

/** One step of a computer rider. */
export function botStep(W, st, r, api) {
  const { G, city } = W;
  const bot = r.bot;
  const dist = bot.speed * G.time.step / G.time.scale;
  bot.p0 = bot.pos;
  if (bot.phase === 'toPickup' || bot.phase === 'toDrop' || bot.phase === 'roam') {
    bot.pos = Math.min(bot.len, bot.pos + dist);
    const at = onPath(bot, bot.pos);
    bot.e = at.e; bot.d = Math.round(at.d * 100) / 100; bot.dir = at.dir;
    if (bot.pos < bot.len) return;
    if (bot.phase === 'roam') { bot.phase = 'idle'; return; }
    if (bot.phase === 'toPickup') bot.phase = 'wait';
    else {
      const o = api.orderOf(st, bot.order);
      const res = api.deliver(W, st, r, bot.order, st.t, 80 + Math.round(rand(st) * 20));
      if (res.noShow && o) api.leftover(W, st, r, o.id, 'eat', null, st.t);
      bot.order = null; bot.phase = 'idle'; bot.rest = st.t + G.bots.pause; bot.path = null;
      return;
    }
  }
  if (bot.phase === 'wait') {
    const o = api.orderOf(st, bot.order);
    if (!o || o.status !== 'taken') { bot.phase = 'idle'; bot.order = null; return; }
    if (st.t < o.ready) return;
    api.pickup(W, st, r, o.id, st.t);
    const door = city.addrs[o.to];
    if (!go(W, bot, door.at)) { bot.phase = 'idle'; return; }
    bot.phase = 'toDrop';
    return;
  }
  if (bot.phase !== 'idle' || st.t < bot.rest) return;
  // Free: the best order on the board for the way, within reach.
  const here = city.pointOn(bot.e, bot.d);
  let best = null; let bv = 0;
  for (const o of st.orders) {
    if (!api.visible(W, st, r, o)) continue;
    const poi = city.pois[o.from];
    const dp = Math.hypot(poi.x - here.x, poi.y - here.y);
    if (dp > G.bots.reach * 1000) continue;
    const secs = ((dp * 1.3 + o.km * 1000) / bot.speed) * G.time.scale + Math.max(0, o.ready - st.t - dp * 1.3 / bot.speed * G.time.scale);
    const v = o.offer / Math.max(120, secs);
    if (v > bv || (v === bv && best && o.id < best.id)) { bv = v; best = o; }
  }
  if (best && rand(st) < G.bots.accept) {
    if (api.accept(W, st, r, best.id, st.t).ok) {
      bot.order = best.id;
      if (go(W, bot, city.pois[best.from].at)) bot.phase = 'toPickup';
      else bot.phase = 'wait';
    }
    return;
  }
  if (!best && rand(st) < 0.1 && city.pois.length) {
    // Nothing near: ride towards some kitchens.
    const p = city.pois[randInt(st, city.pois.length)];
    if (Math.hypot(p.x - here.x, p.y - here.y) < 900 && go(W, bot, p.at)) bot.phase = 'roam';
  }
}
