// The realistic shift ("Turno realistico") is today's game: fixed shifts in real cities, played
// through a timeline and a local room as a browser plays them, end in the fingerprints recorded
// before the arcade rules existed. The realistic preset's rules in the start event change nothing.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world } from './load.mjs';
import { createTimeline, localRoom } from '../vendor/openrider/src/timeline.js';

export function realisticRun(W, G, dayId, extra = {}) {
  const dayOf = (id) => G.days.find((d) => d.id === id);
  let clock = 2_000_000; const room = localRoom({ now: () => clock }); room.start();
  const tl = createTimeline(W, { day: dayOf, lag: 0, speed: extra.speed });
  room.on((e) => tl.add(e));
  const day = dayOf(dayId);
  room.send('start', { seed: 'golden', day: day.id, bots: 4, date: day.date, city: day.city, start: day.start, end: day.end, speed: extra.speed ?? 1, ...(extra.start || {}) }, 1);
  room.send('rider', { name: 'Anna', color: '#e05a3a', rating: 4.6, stima: 0 }, 1);
  for (let ms = 0; ms < 420_000; ms += 250) {
    clock += 250; tl.advance(room.now());
    if (ms % 6000 === 0) { const v = tl.view(); const o = v.orders.find((x) => x.status === 'open' && x.created + 30 <= v.t); if (o) room.claim(`order:${o.id}`, 1); }
    if (ms % 7000 === 0) { const v = tl.view(); const o = v.orders.find((x) => x.rider === 1 && x.status === 'taken' && v.t >= x.ready); if (o) room.send('pickup', { order: o.id }, 1); }
    if (ms % 13000 === 0) { const v = tl.view(); const o = v.orders.find((x) => x.rider === 1 && x.status === 'picked'); if (o) room.send('deliver', { order: o.id, q: 87 }, 1); }
    if (ms % 50000 === 0) room.send('spend', { item: 'water' }, 1);
  }
  tl.advance(room.now());
  return tl;
}

// Recorded with the engine and game folder of commit 2848862 (before the arcade rules).
const GOLDEN = { 'bologna-portici': '46c221b007701c56', 'roma-sera@2': '531c325de482cbf7' };

test('the realistic shift is unchanged: same fingerprints as before the arcade rules', async () => {
  const b = await world('bologna');
  assert.equal(realisticRun(b.W, b.G, 'bologna-portici').fingerprint(), GOLDEN['bologna-portici']);
  const r = await world('roma');
  assert.equal(realisticRun(r.W, r.G, 'roma-sera', { speed: 2 }).fingerprint(), GOLDEN['roma-sera@2']);
});
