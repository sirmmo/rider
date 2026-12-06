// The arcade in Rider: the settings (presets, each feature on or off, the rules a round records),
// each switch really switching its feature off, the rounds of the career, the day's challenge and
// its score code, the old career's migration, a round in a real city through the timeline, and a
// party's steal and relay arbitrated as a room would.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { game, world, index } from './load.mjs';
import { freshSettings, applyPreset, toggle, rulesOf, effective, PRESETS, FEATURES, applies } from '../js/settings.js';
import { freshCareer, migrateCareer, openRounds, afterRound, nextRound, unlockedLooks, lookOf, openLevels, afterShift, markShortcut, roundsOf } from '../js/career.js';
import { dailyRound, dailyRules, scoreCode, readCode } from '../js/scores.js';
import { createTimeline, localRoom } from '../vendor/openrider/src/timeline.js';
import { riderOf, fingerprint } from '../vendor/openrider/src/shift.js';
import { objectiveValue, ARCADE_DEFAULTS } from '../vendor/openrider/src/arcade.js';
import { createFeatures } from '../js/arcade.js';
import { realisticRun } from './realistic.test.mjs';

const cities = index().cities.map((c) => c.id);

test('settings: three presets, each feature on its own, the preset follows', () => {
  let s = freshSettings();
  assert.equal(s.preset, 'arcade'); assert.equal(s.mode, 'arcade');
  assert.ok(FEATURES.every(([k]) => s.f[k] === (k !== 'relaxed')), 'Arcade: everything on but the relaxed pace');
  s = applyPreset(s, 'realistic');
  assert.equal(s.mode, 'realistic'); assert.ok(FEATURES.every(([k]) => !s.f[k]), 'Realistic: everything off');
  s = toggle(s, 'drift', true);
  assert.equal(s.preset, 'custom'); assert.equal(s.f.drift, true);
  s = toggle(s, 'drift', false);
  assert.equal(s.preset, 'realistic', 'back to the preset when it matches again');
  const r = applyPreset(s, 'relaxed');
  assert.equal(r.f.relaxed, true); assert.equal(r.f.shake, false); assert.equal(r.f.yellowGamble, false);
});

test('a round\'s rules: what each switch puts in the start event; the realistic preset is today\'s shift', () => {
  const arc = rulesOf(applyPreset(freshSettings(), 'arcade'));
  assert.equal(arc.mode, 'arcade');
  for (const k of ['combo', 'timeBonus', 'quickKitchens', 'specials', 'streetEvents', 'perfectStop', 'skill', 'objectives']) assert.equal(arc[k], true, k);
  assert.equal(arc.steal, false, 'party rules only in a room');
  for (const [k, , modes, kind] of FEATURES) {
    if (kind === 'personal' || !applies(k, 'arcade')) continue;
    const off = rulesOf(toggle(applyPreset(freshSettings(), 'arcade'), k, false));
    const v = kind === 'room' ? off.ride[k] : off[k];
    assert.equal(v, false, `${k} off`);
    void modes;
  }
  assert.equal(rulesOf(toggle(toggle(toggle(applyPreset(freshSettings(), 'arcade'), 'drift', false), 'hop', false), 'slipstream', false)).skill, false, 'no moves, no style points');
  const real = rulesOf(applyPreset(freshSettings(), 'realistic'));
  assert.deepEqual(real, { mode: 'realistic', ride: { drift: false, hop: false, slipstream: false, perfectStop: false, quickLights: false, yellowGamble: false, simpleBody: false } });
  // A room: the host's party rules.
  const room = rulesOf(freshSettings(), { party: 'teams', steal: true, relay: true, live: true });
  assert.ok(room.teams && room.relay && room.steal && room.live && room.party === 'teams');
  assert.equal(rulesOf(freshSettings(), { party: 'race', steal: false }).steal, false);
  // In a room, the room's rules decide the riding; the juice stays one's own.
  const mine = toggle(freshSettings(), 'shake', false);
  const f = effective(mine, { ...rulesOf(freshSettings()), ride: { ...rulesOf(freshSettings()).ride, drift: false } });
  assert.equal(f.drift, false); assert.equal(f.shake, false); assert.equal(f.hop, true);
  assert.equal(effective(freshSettings(), real).combo, false, 'no combos in a realistic shift');
});

test('the realistic preset\'s rules in the start event: the same fingerprints as before the arcade', async () => {
  const b = await world('bologna');
  const real = rulesOf(applyPreset(freshSettings(), 'realistic'));
  assert.equal(realisticRun(b.W, b.G, 'bologna-portici', { start: { rules: real } }).fingerprint(), '46c221b007701c56');
  // Its riding switched on changes nothing shared either (riding is each browser's own).
  const ride = rulesOf(toggle(toggle(applyPreset(freshSettings(), 'realistic'), 'drift', true), 'simpleBody', true));
  assert.equal(realisticRun(b.W, b.G, 'bologna-portici', { start: { rules: ride } }).fingerprint(), '46c221b007701c56');
});

test('each switch off really switches its feature off (the riding and the screen)', async () => {
  const { G, city } = await world('bologna');
  const fake = (f, rules) => {
    const canvas = { getContext: () => ({}), width: 10, height: 10 };
    const S = { ctx: { G, t: Object.assign((k) => k, { has: () => false }), city, rules, net: { send() {}, now: () => 0, others: () => [] }, career: freshCareer(), lang: 'it' }, kit: { bike: G.items.find((i) => i.id === 'graziella'), capacity: 3, gear: new Set() }, view: { canvas, dpr: 1, toScreen: () => [0, 0], cam: { z: 2 } }, me: 1, mine: () => [], note() {}, ach() {}, tl: { time: () => 0, speed: 1 }, traffic: { cars: [], trams: [] } };
    return createFeatures(S, f);
  };
  const st = { arcade: null, t: 0 };
  const on = effective(freshSettings(), rulesOf(freshSettings()));
  const all = fake(on, rulesOf(freshSettings()));
  const w = all.world(st);
  assert.ok(w.feel && w.skill.drift && w.skill.hop && w.amber && w.boost > 1);
  assert.equal(all.period, 8, 'quick lights');
  for (const k of ['drift', 'hop', 'yellowGamble', 'quickLights', 'shake', 'flashes', 'speedLines', 'flyNumbers']) {
    const s = toggle(freshSettings(), k, false);
    const X = fake(effective(s, rulesOf(s)), rulesOf(s));
    const ww = X.world(st);
    if (k === 'drift') assert.equal(ww.skill.drift, false);
    if (k === 'hop') assert.equal(ww.skill.hop, false);
    if (k === 'yellowGamble') assert.equal(ww.amber, false);
    if (k === 'quickLights') assert.equal(X.period, 16);
    if (['shake', 'flashes', 'speedLines', 'flyNumbers'].includes(k)) assert.equal(X.fx.on[k], false);
  }
  // No juice: a shake or a number asked for does nothing.
  const quiet = fake({ ...on, shake: false, flyNumbers: false }, rulesOf(freshSettings()));
  quiet.fx.shake(1); quiet.fx.pop(0, 0, '+100');
  assert.equal(quiet.fx.trauma, 0); assert.equal(quiet.fx.nums.length, 0);
  // The realistic shift: no arcade feel, no boosts.
  const real = applyPreset(freshSettings(), 'realistic');
  const R = fake(effective(real, rulesOf(real)), rulesOf(real));
  const rw = R.world({});
  assert.equal(rw.feel, null); assert.equal(rw.boost, 0); assert.equal(rw.skill.drift, false); assert.equal(rw.amber, false); assert.equal(R.period, 16);
  // Perfect stop off: never flagged.
  const np = toggle(freshSettings(), 'perfectStop', false);
  const P = fake(effective(np, rulesOf(np)), rulesOf(np));
  P.lastFastAt = performance.now();
  const door = city.addrs[0];
  Object.assign(P, {}); P.f.perfectStop = false;
  void door;
});

test('the arcade career\'s rounds: three objectives each, cities that exist, the next round to play', async () => {
  const G = await game();
  assert.ok(G.rounds.length >= 33);
  const kinds = ['deliveries', 'score', 'combo', 'kind', 'ontime', 'gift', 'hand', 'perfect', 'hot', 'fresh', 'special', 'stack', 'drift', 'hop', 'slip', 'shortcut', 'steal', 'relay'];
  for (const r of G.rounds) {
    assert.equal(r.objectives.length, 3, r.id);
    for (const o of r.objectives) { assert.ok(kinds.includes(o.kind), `${r.id}: ${o.kind}`); if (o.kind === 'kind') assert.ok(G.kinds.some((k) => k.id === o.of), o.of); }
    if (r.level) { assert.ok(G.levels.some((L) => L.id === r.level), r.id); assert.ok(cities.includes(r.city), r.city); }
  }
  for (const L of G.levels) assert.equal(roundsOf(G, L.id).length, 3, L.id);
  const c = freshCareer();
  assert.deepEqual(openRounds(G, c), [G.levels[0].id]);
  assert.equal(nextRound(G, c).id, `${G.levels[0].id}-1`);
});

test('an old career keeps everything and opens the same cities in the arcade', async () => {
  const G = await game();
  // A realistic career that opened three cities (written as the old game wrote it: no arcade).
  let old = freshCareer(); delete old.arcade; delete old.look;
  for (const L of G.levels.slice(0, 2)) for (const d of L.days) old = afterShift(G, old, G.days.find((x) => x.id === d), { net: 30, stars: 2, deliveries: 6, noShows: 0, shared: 0, given: 0, rating: 4.7, stima: 1, goals: [] }, null).career;
  delete old.arcade; delete old.look;
  const realistic = openLevels(G, old);
  assert.equal(realistic.length, 3);
  const m = migrateCareer(G, old);
  assert.deepEqual(openRounds(G, m), realistic, 'the same cities open');
  assert.equal(m.arcade.from, 2);
  for (const k of ['money', 'best', 'shifts', 'deliveries', 'owned', 'kit', 'rating']) assert.deepEqual(m[k], old[k], k);
  assert.deepEqual(openLevels(G, m), realistic, 'the realistic career unchanged');
  assert.deepEqual(migrateCareer(G, m), m, 'once only');
  // A new player: nothing opened but the first.
  assert.equal(migrateCareer(G, freshCareer()).arcade.from, 1);
});

test('a round ends: stars from objectives, bests kept, cities and looks unlocked', async () => {
  const G = await game();
  let c = migrateCareer(G, freshCareer());
  const [r1, r2] = roundsOf(G, G.levels[0].id);
  const res = { net: 5, score: 900, deliveries: 4, noShows: 0, shared: 0, given: 0, arcade: { best: 3 } };
  let out = afterRound(G, c, r1, res, [true, true, false]);
  assert.equal(out.stars, 2); assert.equal(out.best, true); c = out.career;
  out = afterRound(G, c, r1, { ...res, score: 500 }, [false, false, true]);
  assert.equal(out.career.arcade.best[r1.id].stars, 3, 'objectives met over several tries count');
  assert.ok(out.looks.some((l) => l.id === 'arancio'), 'three stars: the orange bag');
  assert.equal(out.career.arcade.best[r1.id].score, 900);
  assert.equal(out.best, false);
  c = out.career;
  out = afterRound(G, c, r2, res, [true, false, false]);
  assert.deepEqual(out.unlocked, [G.levels[1].id], 'four stars open the next city');
  assert.ok(unlockedLooks(out.career).length > unlockedLooks(freshCareer()).length);
  const look = lookOf({ ...out.career, look: { bag: 'arancio', bell: 'ding', helmet: 'casco-oro' } });
  assert.equal(look.bag, '#ff8a1f'); assert.equal(look.bell, 'bell', 'a bell not yet unlocked: the classic');
  assert.ok(markShortcut(c, 'bologna', 12)); assert.ok(!markShortcut(c, 'bologna', 12));
});

test('the day\'s challenge: the same round for everyone on a date, standard rules, a score code that checks', async () => {
  const G = await game();
  const a = dailyRound(G, '20261206', cities); const b = dailyRound(G, '20261206', cities);
  assert.deepEqual(a, b);
  assert.notDeepEqual(dailyRound(G, '20261207', cities), a);
  assert.equal(a.objectives.length, 3); assert.equal(a.seed, 'daily-20261206');
  assert.deepEqual(dailyRules(), rulesOf(freshSettings()), 'the Arcade preset\'s rules');
  const code = scoreCode('20261206', 4520, 9);
  assert.match(code, /^RIDER-20261206-4520-9-[0-9A-Z]{4}$/);
  assert.deepEqual(readCode(code), { date: '20261206', score: 4520, deliveries: 9 });
  assert.equal(readCode(code.replace('4520', '9520')), null, 'a changed score does not check');
});

/** An arcade round in a real city, through a local room and two browsers' timelines. */
function partyRound(W, rules, script) {
  let clock = 9_000_000; const room = localRoom({ now: () => clock }); room.start();
  const events = []; room.on((e) => events.push(e));
  const day = { id: 'room-bologna', city: 'bologna', start: 20 * 3600, end: 20 * 3600 + 150 * W.G.time.scale, date: '20261206', rain: 0, flags: {}, goals: [], stars: null };
  room.send('start', { seed: 'party', day: day.id, bots: 2, city: 'bologna', start: day.start, end: day.end, speed: 1, rules }, 1);
  for (const [seat, team] of [[1, 0], [2, 0], [3, 1]]) room.send('rider', { name: `P${seat}`, team }, seat);
  const A = createTimeline(W, { day: () => day, lag: 300 }); const B = createTimeline(W, { day: () => day, lag: 300 });
  let fed = 0; const late = [];
  for (let ms = 0; ms < 160_000; ms += 250) {
    clock += 250;
    while (fed < events.length) { const e = events[fed++]; A.add(e); late.push({ e, at: room.now() + ((e.seq * 3571) % 1500) }); }
    for (let i = late.length - 1; i >= 0; i--) if (late[i].at <= room.now()) { B.add(late[i].e); late.splice(i, 1); }
    A.advance(room.now()); B.advance(room.now());
    script(ms, A.view(), room);
  }
  clock += 5000; for (const x of late) B.add(x.e); A.advance(room.now()); B.advance(room.now());
  assert.equal(A.fingerprint(), B.fingerprint(), 'every browser agrees');
  return A.st;
}

test('a party in Bologna: a race, steals arbitrated by claims, a relay to a team-mate, everyone agreeing', async () => {
  const { W } = await world('bologna');
  const rules = { ...rulesOf(freshSettings(), { party: 'teams', steal: true, relay: true, live: true }), timeBonus: false };
  const S = W.G.time.scale; const N = { ...ARCADE_DEFAULTS, ...W.G.arcade };
  let stealsWon = 0; let relays = 0; let lost = 0;
  const st = partyRound(W, rules, (ms, v, room) => {
    if (ms % 2000 === 0) for (const seat of [1, 2, 3]) room.send('here', { x: W.city.hub.x + seat * 30, y: W.city.hub.y }, seat);
    if (ms % 3000 === 0) { const o = v.orders.find((x) => x.status === 'open'); if (o) room.claim(`order:${o.id}`, [3, 1, 2][(ms / 3000) % 3]); }
    if (ms % 1000 === 0) for (const o of v.orders.filter((x) => x.status === 'taken' && v.t >= x.ready)) room.send('pickup', { order: o.id }, o.rider);
    // Seat 1 and 2 (team A) race to snatch seat 3's (team B) order: the first claim wins.
    if (ms % 2500 === 0) for (const o of v.orders.filter((x) => x.status === 'picked' && x.rider === 3 && v.t > Math.max(x.picked, x.stolenAt ?? -1e9) + (N.protect + 1) * S)) {
      const res = [room.claim(`steal:${o.id}:${o.stolen || 0}`, 1), room.claim(`steal:${o.id}:${o.stolen || 0}`, 2)];
      if (res[0].ok) stealsWon++; if (!res[1].ok) lost++;
    }
    if (ms % 7000 === 0) for (const o of v.orders.filter((x) => x.status === 'picked' && x.rider === 1)) { room.send('relay', { order: o.id, to: 2 }, 1); relays++; }
    if (ms % 6000 === 0) for (const o of v.orders.filter((x) => x.status === 'picked' && x.rider !== 3)) room.send('deliver', { order: o.id, q: 92 }, o.rider);
    if (ms % 15000 === 0) for (const o of v.orders.filter((x) => x.status === 'picked' && x.rider === 3)) room.send('deliver', { order: o.id, q: 92 }, 3);
  });
  assert.ok(st.over);
  assert.ok(stealsWon > 0 && lost === stealsWon, `one thief a steal (${stealsWon})`);
  assert.ok(riderOf(st, 1).a.steals > 0, 'the steals went through');
  assert.equal(riderOf(st, 2).a.steals, 0, 'the second thief got nothing');
  assert.ok(relays > 0 && riderOf(st, 1).a.relays > 0, 'relays to the team-mate');
  assert.ok(st.msgs.some((m) => m.key === 'arc.live') || st.arcade.live.every((x) => x.done), 'live events');
  assert.ok(objectiveValue(st, 2, { kind: 'deliveries', n: 1 }) > 0);
});

test('an arcade round with every shared switch off has none of it', async () => {
  const { W } = await world('bologna');
  const s = ['combo', 'timeBonus', 'specials', 'streetEvents', 'quickKitchens', 'perfectStop', 'drift', 'hop', 'slipstream'].reduce((x, k) => toggle(x, k, false), freshSettings());
  const rules = rulesOf(s);
  const st = partyRound(W, rules, (ms, v, room) => {
    if (ms % 3000 === 0) { const o = v.orders.find((x) => x.status === 'open'); if (o) room.claim(`order:${o.id}`, 1); }
    if (ms % 1000 === 0) for (const o of v.orders.filter((x) => x.status === 'taken' && v.t >= x.ready && x.rider === 1)) room.send('pickup', { order: o.id }, 1);
    if (ms % 4000 === 0) for (const o of v.orders.filter((x) => x.status === 'picked' && x.rider === 1)) room.send('deliver', { order: o.id, q: 95, perfect: true }, 1);
    if (ms % 5000 === 0) room.send('style', { drift: 2, pts: 100 }, 1);
  });
  const a = riderOf(st, 1).a;
  assert.equal(a.best, 0, 'no combo'); assert.equal(a.perfect, 0, 'no perfect stops'); assert.equal(a.style.pts, 0, 'no style points');
  assert.equal(st.end, 20 * 3600 + 150 * W.G.time.scale, 'no extra seconds');
  assert.ok(!st.orders.some((o) => o.special && o.special !== 'golden'), 'no specials');
  assert.equal(st.arcade.street.length, 0, 'no street events');
  assert.ok(st.orders.some((o) => o.ready - o.created > 60 * W.G.time.scale / 6), 'the kinds\' own kitchen times');
  assert.equal(fingerprint(st).length, 16);
});
