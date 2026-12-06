// The game speed: [time] speeds, the career's last choice, and a shift at 2× that is the same
// shift in game time as at 1× (the same events at the same game times: the same board, pay and
// fingerprint), in half the real time; a start without a speed (an old room, an old log) is 1×.
// The computer riders' names: counted from the texts' table, no gaps, the same in both languages.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join } from 'node:path';
import { game, world, index, ROOT } from './load.mjs';
import { createTimeline, localRoom } from '../vendor/openrider/src/timeline.js';
import { riderOf, results } from '../vendor/openrider/src/shift.js';
import { freshCareer, speedOf, fmtSpeed, afterShift } from '../js/career.js';
import { botCount, botName } from '../js/names.js';
import { makeTexts } from '../vendor/openrider/src/i18n.js';

const CITY = index().cities.find((c) => c.id === 'isola') ? 'isola' : index().cities[0].id;

test('the speeds a shift may be played at; the last choice remembered, an old save at 1×', async () => {
  const G = await game();
  assert.deepEqual(G.time.speeds, [1, 1.5, 2, 3]);
  assert.equal(G.time.scale, 6, 'the clock itself unchanged');
  assert.equal(freshCareer().speed, 1);
  assert.equal(speedOf(G, { speed: 2 }), 2);
  assert.equal(speedOf(G, {}), 1, 'a save without one');
  assert.equal(speedOf(G, { speed: 7 }), 1, 'nor one the game does not offer');
  assert.equal(fmtSpeed(1.5, 'it'), '1,5×'); assert.equal(fmtSpeed(1.5, 'en'), '1.5×'); assert.equal(fmtSpeed(2), '2×');
});

/** A scripted shift: Anna takes, collects and delivers orders at fixed game times. */
async function run(speed) {
  const { G, W } = await world(CITY);
  const day = G.days.find((d) => d.city === CITY) || G.days[0];
  const dayOf = (id) => G.days.find((d) => d.id === id);
  let clock = 7_000_000; const room = localRoom({ now: () => clock }); room.start();
  const events = []; room.on((e) => events.push(e));
  const data = { seed: 'speed', day: day.id, bots: 3 };
  if (speed !== undefined) data.speed = speed;
  room.send('start', data, 1);
  room.send('rider', { name: 'Anna', color: '#e05a3a', rating: 4.8 }, 1);
  const T = createTimeline(W, { day: dayOf, lag: 350 });
  const feed = () => { for (const e of events.slice(T.events.length)) T.add(e); T.advance(room.now()); };
  feed();
  // Room ms for half a step of game time: 1000 ms at 1×, 500 at 2× (whole milliseconds).
  const half = (G.time.step / 2) / (G.time.scale * (speed ?? 1)) * 1000;
  const clocks = [];
  for (let k = 0; k < 240; k++) {
    clock += half; feed();
    if (k % 5 === 0) {
      const v = T.view(); clocks.push(T.time(room.now()));
      const mine = v.orders.filter((o) => o.rider === 1);
      for (const o of mine) if (o.status === 'picked') room.send('deliver', { order: o.id, q: 90 }, 1);
      for (const o of mine) if (o.status === 'taken' && o.ready <= v.t) room.send('pickup', { order: o.id }, 1);
      const open = v.orders.find((o) => o.status === 'open' && o.created + G.rating.delay <= v.t);
      if (open && riderOf(v, 1).active.length < 2) room.claim(`order:${open.id}`, 1);
    }
    clock += half; feed();
  }
  const real = clock - 7_000_000;
  clock += 6 * half; feed();
  return { T, real, clocks, res: results(W, T.st, 1, day), day, G };
}

test('a shift at 2×: the clock twice as fast, the same shift in game time, the same pay and stars', async () => {
  const one = await run(1); const two = await run(2); const old = await run(undefined);
  assert.equal(two.T.speed, 2); assert.equal(old.T.speed, 1);
  assert.equal(two.T.scale, 12, 'twelve game seconds a real second');
  assert.equal(two.real * 2, one.real, 'half the real time');
  assert.deepEqual(two.clocks, one.clocks, 'the same game clock at each step of the script');
  assert.ok(one.res.deliveries >= 3, `Anna delivered (${one.res.deliveries})`);
  assert.equal(two.res.net, one.res.net, 'the same pay');
  assert.equal(two.res.deliveries, one.res.deliveries);
  assert.equal(two.res.stars, one.res.stars, 'and the same stars');
  assert.equal(two.T.fingerprint(), one.T.fingerprint(), 'the same state');
  assert.equal(old.T.fingerprint(), one.T.fingerprint(), 'a start without a speed is 1×');
  // The career takes the shift the same way at either speed.
  const c1 = afterShift(one.G, freshCareer(), one.day, one.res, null).career;
  const c2 = afterShift(two.G, { ...freshCareer(), speed: 2 }, two.day, two.res, null).career;
  assert.equal(c2.money, c1.money); assert.deepEqual(c2.best, c1.best); assert.equal(c2.speed, 2, 'the choice kept');
});

test('the computer riders\' names: a table without gaps, the same in both languages, no Lucía', async () => {
  const G = await game();
  const it = makeTexts(G, 'it'); const en = makeTexts(G, 'en');
  const n = botCount(it);
  assert.equal(n, 7);
  assert.equal(botCount(en), n, 'as many names in English');
  const keys = Object.keys(G.texts.it).filter((k) => k.startsWith('bots.'));
  assert.equal(keys.length, n, 'no gaps in the numbering');
  const names = Array.from({ length: n }, (_, i) => botName(it, 100 + i));
  assert.equal(new Set(names).size, n, 'all different');
  assert.equal(botName(it, 100 + n), names[0], 'round again past the last');
  for (const x of names) assert.ok(!/luc[ií]a/i.test(x));
  // Nowhere in the game's own files (the cities' OpenStreetMap data aside).
  const skip = new Set(['cities', 'data', 'node_modules', '.git', 'fonts', 'icons', 'store']);
  const files = [];
  const walk = (d) => { for (const f of readdirSync(d)) { const p = join(d, f); if (skip.has(f)) continue; if (statSync(p).isDirectory()) walk(p); else if (/\.(js|mjs|toml|md|html|json|css|sh|rdr|gbx)$/.test(f)) files.push(p); } };
  walk(ROOT);
  files.push(join(ROOT, 'store/listing.md'), join(ROOT, 'store/README.md'));
  for (const f of files.filter((x) => !x.endsWith('speed.test.mjs'))) assert.ok(!/luc[ií]a/i.test(readFileSync(f, 'utf8')), f);
});
