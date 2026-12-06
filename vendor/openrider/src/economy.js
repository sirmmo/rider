// The economy of a shift: what a delivery pays (the offer, a bonus for being early, the tip),
// how the platform's algorithm rates a rider, what a shift costs (game.toml's [[service]]: a
// coffee while the phone charges, a puncture mended, a fine), and the kit a career buys
// ([[item]]: bicycles, bags, gear). All of it from the state and the commands, so every browser
// agrees on everyone's money.
import { rand } from './rng.js';
import { round2 } from './orders.js';

/** The pay for a delivery made at `at` with quality q (0..100): { fee, early, tip, late (minutes), score }. */
export function deliveryPay(W, st, o, at, q, rider) {
  const { G, city } = W;
  const P = G.pay; const kind = W.byId.get(o.kind) || { tip: 1 };
  const late = Math.max(0, (at - o.due) / 60);
  const fee = o.offer;
  const early = at < o.due ? round2(P.early * Math.min(1, (o.due - at) / 600) * (city.b.pay ?? 1)) : 0;
  // The tip: more likely for a good, timely delivery, in a city that tips, from a neighbourhood
  // that knows the rider's kindness (stima).
  const qf = Math.max(0, Math.min(1, q / 100)) ** 2;
  const lf = late > 0 ? Math.max(0, 1 - late / 15) : 1;
  const chance = Math.min(0.9, P.tipChance * (city.b.tips ?? 1) * kind.tip * qf * lf * (1 + 0.03 * (rider?.stima || 0)));
  const r1 = rand(st); const r2 = rand(st);
  const tip = r1 < chance ? round2(P.tip * (0.5 + r2) * (city.b.tips ?? 1)) : 0;
  const R = G.rating;
  const score = late > 10 || q < 50 ? R.poor : late > 0 || q < 80 ? R.late : R.onTime;
  return { fee, early, tip, late: Math.round(late * 10) / 10, score };
}

/** The algorithm's new rating after a score (an exponential average, clamped). */
export function rate(G, rating, score) {
  const R = G.rating;
  return Math.round(Math.max(R.min, Math.min(R.max, rating + R.weight * (score - rating))) * 1000) / 1000;
}

/** A rider's money in a shift: { gross, spent, net }. */
export function money(r) {
  const gross = round2(r.pay + r.tips + r.bonus);
  return { gross, spent: round2(r.spent), net: round2(gross - r.spent) };
}

/** A [[service]]'s price in a city (prices follow the city's pay level). */
export function servicePrice(W, id) {
  const s = W.G.services.find((x) => x.id === id);
  return s ? round2(s.price * (W.city.b.pay ?? 1)) : null;
}

// ---- The career's kit -----------------------------------------------------------------------------

/** The items of a slot ("bike", "bag", "gear"), cheapest first. */
export const itemsOf = (G, slot) => G.items.filter((i) => i.slot === slot).sort((a, b) => a.price - b.price);

/** What a rider's kit adds up to: { bike, bag, gear: Set, capacity, insulated, ... } from owned ids and the chosen bike and bag. */
export function kitOf(G, kit) {
  const byId = new Map(G.items.map((i) => [i.id, i]));
  const bike = byId.get(kit.bike) || itemsOf(G, 'bike')[0];
  const bag = byId.get(kit.bag) || itemsOf(G, 'bag')[0];
  const gear = new Set((kit.owned || []).filter((id) => byId.get(id)?.slot === 'gear'));
  return {
    bike, bag, gear,
    capacity: (bag?.capacity || 2) + (bike?.capacity || 0),
    insulated: !!(bag?.insulated || bike?.insulated),
    profile: bike?.profile || 'bike',
  };
}

/** Can a career buy an item? { ok, why }. */
export function canBuy(G, career, id) {
  const it = G.items.find((i) => i.id === id);
  if (!it) return { ok: false, why: 'unknown' };
  if ((career.owned || []).includes(id) && !it.consumable) return { ok: false, why: 'owned' };
  if (it.needs && !(career.owned || []).includes(it.needs)) return { ok: false, why: 'needs' };
  if ((career.money || 0) < it.price) return { ok: false, why: 'money' };
  if (it.level && (career.level || 0) < it.level) return { ok: false, why: 'level' };
  return { ok: true };
}

/** Buys an item: a new career (the old one untouched). */
export function buy(G, career, id) {
  const chk = canBuy(G, career, id);
  if (!chk.ok) throw new Error(`cannot buy ${id}: ${chk.why}`);
  const it = G.items.find((i) => i.id === id);
  const c = { ...career, money: round2(career.money - it.price), owned: [...(career.owned || [])], kit: { ...(career.kit || {}) } };
  if (it.consumable) c.stock = { ...(c.stock || {}), [id]: ((c.stock || {})[id] || 0) + (it.uses || 1) };
  else c.owned.push(id);
  if (it.slot === 'bike') c.kit.bike = id;
  if (it.slot === 'bag') c.kit.bag = id;
  c.kit.owned = c.owned;
  return c;
}
