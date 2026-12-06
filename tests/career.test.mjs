// The career: saving, the end of a shift (money, best stars, opening the next city), today's
// shift; the kit: buying and what it adds up to. Saves of a shift replay to the same fingerprint.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { game, world, index } from './load.mjs';
import { freshCareer, afterShift, openLevels, dailyShift, levelStars } from '../js/career.js';
import { buy, canBuy, kitOf } from '../vendor/openrider/src/economy.js';
import { newShift, step, apply, replay, results, fingerprint } from '../vendor/openrider/src/shift.js';

test('a new career: the first city open, the creaky bicycle, a backpack', async () => {
  const G = await game();
  const c = freshCareer();
  assert.deepEqual(openLevels(G, c), [G.levels[0].id]);
  const kit = kitOf(G, c.kit);
  assert.equal(kit.bike.id, 'graziella'); assert.equal(kit.bag.id, 'zaino'); assert.equal(kit.capacity, 3);
});

test('stars open the next city; money and bests are kept', async () => {
  const G = await game();
  let c = freshCareer();
  const [d1, d2] = G.levels[0].days.map((id) => G.days.find((d) => d.id === id));
  let r = afterShift(G, c, d1, { net: 20, stars: 2, deliveries: 5, noShows: 1, shared: 0, given: 1, rating: 4.7, stima: 2, goals: [{ done: true, bonus: 3 }] }, { cond: 70 });
  c = r.career;
  assert.equal(c.money, 23); assert.equal(c.cond, 70); assert.equal(c.best[d1.id].stars, 2);
  assert.deepEqual(r.unlocked, []);
  r = afterShift(G, c, d2, { net: 10, stars: 1, deliveries: 3, noShows: 0, shared: 0, given: 0, rating: 4.6, stima: 2, goals: [] }, null);
  c = r.career;
  assert.equal(levelStars(c, G.levels[0]), 3);
  assert.deepEqual(r.unlocked, [G.levels[1].id], 'three stars open the hill town');
  // A worse run does not lower the best.
  c = afterShift(G, c, d1, { net: 5, stars: 0, deliveries: 1, noShows: 0, shared: 0, given: 0, rating: 4.5, stima: 2, goals: [] }, null).career;
  assert.equal(c.best[d1.id].stars, 2);
});

test('the bike shop', async () => {
  const G = await game();
  let c = { ...freshCareer(), money: 500 };
  assert.equal(canBuy(G, c, 'scooter').why, 'needs');
  assert.equal(canBuy(G, c, 'grande').why, 'needs', 'the large bag after the insulated one');
  c = buy(G, c, 'termica'); c = buy(G, c, 'ebike');
  const kit = kitOf(G, c.kit);
  assert.equal(kit.bike.id, 'ebike'); assert.equal(kit.insulated, true); assert.equal(kit.profile, 'ebike');
  c = buy(G, { ...c, money: 50 }, 'patch');
  assert.equal(c.stock.patch, 2, 'a kit is two repairs');
});

test('today\'s shift is the same for everyone on a date, in an open city', async () => {
  const G = await game();
  const cities = index().cities.map((x) => x.id);
  const a = dailyShift(G, freshCareer(), '20261206', cities); const b = dailyShift(G, freshCareer(), '20261206', cities);
  assert.deepEqual(a, b);
  assert.equal(a.city, G.levels[0].city);
  assert.ok(a.goals.length === 2 && a.end - a.start === 5400);
});

test('a saved shift replays to the same fingerprint', async () => {
  const { G, W } = await world(index().cities[0].id);
  const day = G.days.find((d) => d.city === W.city.id);
  const opts = { seed: 'save', day, bots: 3, riders: [{ seat: 1, name: 'Anna' }] };
  const st = newShift(W, opts); const log = [];
  for (let i = 0; i < 120; i++) {
    const o = st.orders.find((x) => x.status === 'open' && x.created + 12 <= st.t);
    if (o && i % 10 === 0) { const c = { op: 'accept', faction: 1, order: o.id, at: st.t + 3 }; apply(W, st, c); log.push(c); }
    step(W, st); log.push({ op: 'step' });
  }
  const saved = JSON.parse(JSON.stringify({ opts, log }));
  assert.equal(fingerprint(replay(W, saved.opts, saved.log)), fingerprint(st));
  assert.ok(results(W, st, 1, day));
});
