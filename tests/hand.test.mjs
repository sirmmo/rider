// Delivering by hand: in Bologna's centre the steps down from Vicolo dell'Orto make Piazza San
// Domenico far quicker on foot than by bicycle; in Rome, the Spanish Steps. OpenRider's byHand()
// says so (the same every time), and a rider who locks the bicycle and walks the route gets there
// in about the time it promised, with the soup unspilt, and finds the bicycle where it was left.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world, hasCity } from './load.mjs';
import { byHand, HAND } from '../vendor/openrider/src/route.js';
import { createRider, ride, park, unpark } from '../vendor/openrider/src/rider.js';
import { kitOf } from '../vendor/openrider/src/economy.js';
import { freshCareer } from '../js/career.js';

const find = (city, name, street, num) => {
  const p = city.pois.find((x) => x.name === name);
  const a = city.addrs.find((x) => x.street === street && x.num === num);
  return p && a ? { p, a } : null;
};

test('Bologna: down the steps to Piazza San Domenico, by hand', { skip: !hasCity('bologna') && 'no Bologna bundle' }, async () => {
  const { G, city } = await world('bologna');
  const c = find(city, 'Vamolimo', 'Piazza San Domenico', '10');
  assert.ok(c, 'the kitchen and the door are in the bundle');
  const h = byHand(city, c.p.at, c.a.at, 'bike', { scale: G.time.scale });
  assert.ok(h.better, 'quicker on foot');
  assert.ok(h.walk.route.steps.some((s) => city.E[s.e].cls === 9), 'down the steps');
  assert.ok(h.walk.there * 2 < h.ride.there, `far quicker (${Math.round(h.walk.there)} s on foot, ${Math.round(h.ride.there)} s by bicycle)`);
  assert.ok(h.walk.round <= h.ride.round, 'there and back too');
  assert.ok(h.walk.route.length <= HAND.reach);
  assert.deepEqual(byHand(city, c.p.at, c.a.at, 'bike', { scale: G.time.scale }), h, 'the same every time');
  // A cargo bike may not take the steps at all; a scooter neither.
  assert.ok(byHand(city, c.p.at, c.a.at, 'cargo', { scale: G.time.scale }).better);

  // Walking it: lock the bicycle at the kitchen, follow the walking route to the door.
  const kit = kitOf(G, freshCareer().kit); kit.gear = new Set();
  const r = createRider(city, kit, { e: c.p.at.e, d: c.p.at.d, dir: h.walk.route.steps[0].dir }, { random: () => 0.99, body: G.body, cond: 80 });
  r.carry.set(1, { kind: G.kinds.find((k) => k.id === 'soup'), q: 100 });
  const spot = park(r);
  const steps = h.walk.route.steps;
  let t = 0;
  while (Math.hypot(r.x - c.a.at.x, r.y - c.a.at.y) > 10 && t < 600) {
    const i = steps.findIndex((s) => s.e === r.e);
    if (i >= 0 && steps[i].dir !== r.dir) r.dir = steps[i].dir;
    const next = i >= 0 && i + 1 < steps.length ? [steps[i + 1].e, steps[i + 1].dir] : null;
    ride(r, 0.05, { throttle: 1, follow: next }, { scale: G.time.scale });
    t += 0.05;
  }
  const walked = t * G.time.scale;
  assert.ok(Math.hypot(r.x - c.a.at.x, r.y - c.a.at.y) <= 10, 'at the door');
  assert.ok(Math.abs(walked - (h.walk.there - HAND.lock)) < 0.35 * h.walk.there, `in about the time promised (${Math.round(walked)} s against ${Math.round(h.walk.there - HAND.lock)})`);
  assert.ok(r.carry.get(1).q > 85, 'the soup carried by hand');
  assert.equal(r.cond, 80, 'the bicycle, locked, wore nothing');
  assert.equal(unpark(r), false, 'the bicycle is back at the kitchen');
  assert.ok(r.parked && r.parked.e === spot.e && r.parked.s === spot.s);
});

test('Rome: the Spanish Steps, on foot', { skip: !hasCity('roma') && 'no Rome bundle' }, async () => {
  const { G, city } = await world('roma');
  const c = find(city, "Babington's", 'Piazza di Spagna', '67');
  assert.ok(c);
  const h = byHand(city, c.p.at, c.a.at, 'bike', { scale: G.time.scale });
  assert.ok(h.better && h.walk.route.steps.some((s) => city.E[s.e].cls === 9));
  // A short hop along an open street: the bicycle, as ever.
  const near = city.addrs.find((a) => a.at.e === c.a.at.e && Math.abs(a.at.d - c.a.at.d) > 20);
  if (near) assert.equal(byHand(city, c.a.at, near.at, 'bike', { scale: G.time.scale }).better, false);
});
