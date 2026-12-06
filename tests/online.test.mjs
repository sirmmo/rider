// Online play. Without a server: two browsers' shifts in a real city, the same events heard at
// different times and in a different order, end in the same state; the first claim wins. With a
// server (RT_URL=ws://127.0.0.1:PORT/rt, a local lilienstern-server): two clients in a realtime
// room race for an order, their shifts agree, and the position relay keeps to its limits.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { world, index } from './load.mjs';
import { createTimeline, localRoom } from '../vendor/openrider/src/timeline.js';
import { riderOf } from '../vendor/openrider/src/shift.js';

const CITY = index().cities.find((c) => c.id === 'isola') ? 'isola' : index().cities[0].id;

test('two browsers, the same events at different times: the same board, the same money', async () => {
  const { G, W } = await world(CITY);
  const day = G.days.find((d) => d.city === CITY) || G.days[0];
  let clock = 5_000_000; const room = localRoom({ now: () => clock }); room.start();
  const events = []; room.on((e) => events.push(e));
  room.send('start', { seed: 'race', day: day.id, bots: 3 }, 1);
  room.send('rider', { name: 'Anna', color: '#e05a3a', rating: 4.8 }, 1);
  room.send('rider', { name: 'Bruno', color: '#3a9ae0', rating: 4.8 }, 2);
  const dayOf = (id) => G.days.find((d) => d.id === id);
  const A = createTimeline(W, { day: dayOf, lag: 350 }); const B = createTimeline(W, { day: dayOf, lag: 350 });
  const late = []; let fed = 0; const claimed = new Set(); let raced = 0;
  for (let ms = 0; ms < 300_000; ms += 200) {
    clock += 200;
    while (fed < events.length) { const e = events[fed++]; A.add(e); late.push({ e, at: room.now() + ((e.seq * 6151) % 2500) }); }
    for (let i = late.length - 1; i >= 0; i--) if (late[i].at <= room.now()) { B.add(late[i].e); late.splice(i, 1); }
    A.advance(room.now()); B.advance(room.now());
    if (ms % 6000 === 0) {
      const v = A.view(); const o = v.orders.find((x) => x.status === 'open' && !claimed.has(x.id) && x.created + 12 <= v.t);
      if (o) {
        claimed.add(o.id);
        const a = room.claim(`order:${o.id}`, 2); const b = room.claim(`order:${o.id}`, 1);
        assert.ok(a.ok && !b.ok && b.owner === 2, 'the first claim wins'); raced++;
        const R = riderOf(A.view(), 2); const mine = A.view().orders.find((x) => x.id === o.id);
        if (R && mine?.rider === 2 && ms % 12000 === 0) { clock += 50; room.send('pickup', { order: o.id }, 2); }
      }
    }
  }
  clock += 10_000; for (const x of late) B.add(x.e); A.advance(room.now()); B.advance(room.now());
  assert.ok(raced >= 10, `races (${raced})`);
  assert.equal(A.fingerprint(), B.fingerprint(), 'both browsers agree');
  assert.ok(B.rollbacks > 0, 'the late browser played some slots again');
  assert.ok(A.st.orders.filter((o) => o.rider === 1).length === 0, 'Anna, second every time, has none');
});

const RT = process.env.RT_URL;
test('a realtime room: the race, the shifts agree, the position relay keeps its limits', { skip: !RT && 'no RT_URL (a local lilienstern-server)' }, async () => {
  const { Realtime } = await import('../js/realtime.js');
  const { G, W } = await world(CITY);
  const dayOf = (id) => G.days.find((d) => d.id === id);
  const day = G.days.find((d) => d.city === CITY) || G.days[0];
  const a = new Realtime(RT, { game: 'rider-test', name: 'Anna', color: '#e05a3a', rate: 8, keep: 20000, meta: { city: CITY } });
  await a.join('');
  const b = new Realtime(RT, { game: 'rider-test', name: 'Bruno', color: '#3a9ae0', rate: 8 });
  await b.join(a.room);
  const TA = createTimeline(W, { day: dayOf, lag: 350 }); const TB = createTimeline(W, { day: dayOf, lag: 350 });
  a.on('event', (e) => TA.add(e)); b.on('event', (e) => TB.add(e));
  a.send('start', { seed: 'rt', day: day.id, bots: 2 });
  a.send('rider', { name: 'Anna' }); b.send('rider', { name: 'Bruno' });
  // Positions: Bruno hears Anna's, eight a second at most, however often she publishes.
  let heard = 0; b.on('state', (id) => { if (id === a.you) heard++; });
  const t0 = Date.now();
  while (Date.now() - t0 < 2000) { a.publish({ x: Math.random() * 100, y: 0, h: 0, v: 5, f: 0 }); await new Promise((r) => setTimeout(r, 5)); }
  await new Promise((r) => setTimeout(r, 400));
  assert.ok(heard >= 8 && heard <= 20, `throttled to the rate (${heard} in 2 s)`);
  // A state too big is refused, not relayed.
  const before = heard; let refused = null; a.on('error', (e) => { refused = e; });
  a.publish({ x: 1, y: 1, blob: 'x'.repeat(800) });
  await new Promise((r) => setTimeout(r, 600));
  assert.equal(heard, before, 'the oversized state never reached Bruno');
  assert.ok(refused && /size/.test(refused.code || refused.msg || ''), 'and Anna was told');
  // The race for an order.
  await new Promise((r) => setTimeout(r, 1500));
  TA.advance(a.now());
  const o = TA.view().orders.find((x) => x.status === 'open');
  const [ra, rb] = await Promise.all([a.claim(`order:${o.id}`), b.claim(`order:${o.id}`)]);
  assert.ok(ra.ok !== rb.ok, 'exactly one wins');
  await new Promise((r) => setTimeout(r, 4000));
  const now = Math.min(a.now(), b.now());
  TA.advance(now); TB.advance(now);
  const done = Math.min(TA.done, TB.done);
  assert.ok(done > 0);
  assert.equal(TA.view().orders.find((x) => x.id === o.id).rider, TB.view().orders.find((x) => x.id === o.id).rider);
  assert.equal(TA.done, TB.done, 'the same slot at the same time');
  assert.equal(TA.fingerprint(), TB.fingerprint(), 'the shifts agree');
  a.leave(); b.leave();
});
