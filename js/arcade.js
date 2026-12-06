// The arcade on a shift being played (js/play.js): everything new that a player can switch on or
// off (js/settings.js), on top of the realistic shift. For an arcade round (OpenRider's
// arcade.js on the shared state): the countdown, the score and the combo, the objectives, the
// orders on the map with their points, the hot pick, picking up and delivering by just stopping
// there, the perfect stop, steals and relays in a party, the round's events and special orders.
// For any shift, when switched on: the riding's tricks (drifts, hops, slipstreams), quick lights
// and the yellow light's gamble, the simple body (power-ups instead of chores), the juice, the
// quirky customers and the algorithm's jokes, shortcuts found and the map explored.
//
// What a rider's own riding earns goes to the room as `style` events (a few seconds' worth at a
// time), where it is in `here` events, so that the shared state (and everyone's score) agrees.
import { riderOf } from '../vendor/openrider/src/shift.js';
import { objectiveValue, closedStreets, ARCADE_DEFAULTS } from '../vendor/openrider/src/arcade.js';
import { pointOn } from '../vendor/openrider/src/bundle.js';
import { kindColour } from '../vendor/openrider/src/render.js';
import { F } from '../vendor/openrider/src/city.js';
import { onPath } from '../vendor/openrider/src/bots.js';
import { play } from './sound.js';
import { createFx } from './fx.js';
import { customerLine, joke } from './personality.js';
import { markExplored, markShortcut } from './career.js';

const $ = (s) => document.querySelector(s);
const near = (a, b, r) => Math.hypot(a.x - b.x, a.y - b.y) <= r;
// A shortcut: steps, a short passage or alley (a footway, a covered way under a building), a
// contraflow lane ridden against the cars. A long portico along a street is not one.
const SHORTCUT = (e, dir) => e.cls === 9 || ((e.cls === 7 || (e.flags & F.COVERED && e.cls >= 5)) && e.len <= 70) || (e.flags & F.CONTRAFLOW && dir < 0);

/** The features of a shift being played. S: play.js's shift; f: the effective features (settings.js effective()). */
export function createFeatures(S, f) {
  const { ctx } = S; const { G, t, city } = ctx;
  const A = { ...ARCADE_DEFAULTS, ...(G.arcade || {}) };
  const arcade = ctx.rules?.mode === 'arcade';
  const bike = S.kit.bike || {};
  const handling = bike.handling ?? 1;
  const fx = createFx(S.view, { font: '"Barlow Condensed", ui-sans-serif, sans-serif' });
  fx.on = { shake: f.shake, flashes: f.flashes, speedLines: f.speedLines, flyNumbers: f.flyNumbers };
  const X = {
    f, arcade, fx, A, boosts: [], slipT: 0, inSlip: false, lastFastAt: 0, style: { drift: 0, hop: 0, slip: 0, shortcut: 0, amber: 0, pts: 0 }, lastStyle: 0, lastHere: 0, hereAt: null,
    usedPower: new Map(), shortcutsRound: new Set(), lastJoke: 0, idleSince: 0, seenScored: new Set(), told: new Set(), lastTick: -1, cat: null, catPlanned: null, objDone: new Set(), stealTry: 0,
    hopWanted: false, airWas: 0, hopUseful: false, started: false,
  };
  S.feat = X;
  const sfx = (name, arg) => { if (f.arcadeSounds) play(name, arg); };
  const me = S.me;
  const scale = G.time.scale;

  // ---- What riding needs from the features ----------------------------------------------------
  /** The world additions for rider.js's ride(): feel, boost, skill, amber, closed streets. */
  X.world = (st) => {
    const now = performance.now();
    X.boosts = X.boosts.filter((b) => b.until > now);
    // Boosts do not stack: the strongest one counts (a slipstream on top of it, a little).
    let extra = 0;
    for (const b of X.boosts) extra = Math.max(extra, b.k - 1);
    if (X.inSlip) extra = Math.max(extra, A.slipBoost - 1) + 0.04;
    const boost = (arcade ? (A.feelSpeed || 1) : 1) * (1 + Math.min(0.32, extra));
    return {
      feel: arcade ? { accel: A.feelAccel, brake: A.feelBrake, lateral: A.feelLateral * handling, walk: A.feelWalk || 1, wrong: A.feelWrong || 0.65 } : null,
      boost: boost !== 1 ? boost : 0,
      skill: { drift: f.drift, hop: f.hop && bike.hop !== false },
      amber: f.yellowGamble,
      closed: arcade ? closedStreets(st) : null,
    };
  };
  X.boosted = () => X.inSlip || X.boosts.length > 0;
  const addBoost = (k, secs, why) => { X.boosts.push({ k, until: performance.now() + secs * 1000, why }); };
  /** The hop: Shift or J on a keyboard, the hop button on a phone. */
  X.input = (input) => { if (X.hopWanted) { input.hop = true; X.hopWanted = false; } return input; };
  X.hop = () => { X.hopWanted = true; };
  /** The signals' cycle (real seconds): quick lights turn faster. */
  X.period = f.quickLights ? 8 : 16;

  /** A riding event (rider.js); true when the features handled it (play.js then leaves it). */
  X.rideEvent = (e) => {
    const r = S.rider;
    switch (e.type) {
      case 'drift': {
        addBoost(1 + (A.driftBoost - 1) * handling, A.driftFor, 'drift');
        X.style.drift++; X.style.pts += 30; sfx('drift'); fx.pop(r.x, r.y, t('arc.drift'), '#7ee0ff'); fx.shake(0.12);
        return true;
      }
      case 'hop': sfx('hop'); X.airWas = 1; X.hopUseful = false; return true;
      case 'amber': {
        if (!f.yellowGamble) return true;
        if (Math.random() < 0.65) { X.style.amber++; X.style.pts += 40; fx.pop(r.x, r.y, t('arc.amber_ok'), '#ffb22e'); sfx('near'); }
        else { X.style.pts -= 60; fx.pop(r.x, r.y, t('arc.amber_fine'), '#ff6b4a'); play('fine'); fx.shake(0.25); if (!arcade) { ctx.net.send('spend', { item: 'fine-red' }); S.note(t('note.fine_red', { amount: S.price('fine-red') }), 'warn', t('note.fine_head')); } }
        return true;
      }
      case 'red': {
        if (!arcade) return false;
        if (f.yellowGamble && Math.random() < 0.45) { fx.pop(r.x, r.y, t('arc.near_miss'), '#ffffff'); play('honk'); fx.shake(0.3); }
        else { X.style.pts -= 100; fx.pop(r.x, r.y, t('arc.red_fine'), '#ff6b4a'); play('fine'); fx.shake(0.35); fx.flash('#ff3b2f', 0.18); X.say('red'); }
        return true;
      }
      case 'fall': fx.shake(0.6); fx.flash('#ffffff', 0.25); X.say('fall'); return false;
      case 'puncture': case 'chain': return !!f.simpleBody;
      case 'nolights': return arcade;   // a round has no money fines (the lights are part of the bicycle)
      case 'wrongway': case 'rough': case 'walk': return arcade;   // the realistic shift's street notes: a round's app sends you there
      default: return false;
    }
  };

  // ---- Every frame ---------------------------------------------------------------------------
  X.frame = (dt, st, real) => {
    X.st = st;
    const r = S.rider; if (!r || st.over) return;
    const now = performance.now();
    if (r.v > 5) X.lastFastAt = now;
    // The body made simple: power-ups instead of chores.
    if (f.simpleBody) {
      r.battery = 100; r.water = 100; r.cond = 100; r.flat = false;
      for (const p of powerSpots()) {
        if (!near(r, p, 9) || (X.usedPower.get(p.key) || 0) > now || (X.usedPower.get(p.kind) || 0) > now) continue;
        X.usedPower.set(p.key, now + 60000); X.usedPower.set(p.kind, now + 15000);
        if (p.kind === 'espresso') { addBoost(A.espressoBoost, A.espressoFor, 'espresso'); r.energy = Math.min(100, r.energy + 15); }
        if (p.kind === 'fountain') { addBoost(1.12, A.fountainFor, 'fountain'); r.energy = 100; if (p.local && S.localAch) S.ach(S.localAch); }
        if (p.kind === 'snack') r.energy = Math.min(100, r.energy + 45);
        fx.pop(p.x, p.y, t(`arc.power_${p.kind}`), '#9dff8a'); sfx('boost'); fx.flash('#9dff8a', 0.12);
      }
    }
    // A hop's landing: worth something when it cleared something.
    if (r.air > 0) {
      const e = city.E[r.e];
      if (e.flags & F.TRAM || e.rough || X.closedNow?.has(r.e)) X.hopUseful = true;
      if (S.traffic.cars.some((c) => Math.abs(c.x - r.x) < 5 && Math.abs(c.y - r.y) < 5)) X.hopUseful = true;
    } else if (X.airWas) {
      X.airWas = 0; sfx('land');
      if (X.hopUseful) { X.style.hop++; X.style.pts += 25; fx.pop(r.x, r.y, t('arc.hop'), '#c7a6ff'); }
    }
    // Slipstream: close behind a bus, a tram, a car, going the same way.
    if (f.slipstream && r.v > 4 && !r.parked && !r.walking) {
      let behind = false;
      const check = (c, len) => {
        const dot = c.hx * r.hx + c.hy * r.hy; if (dot < 0.85) return;
        const dx = c.x - r.x; const dy = c.y - r.y;
        const along = dx * r.hx + dy * r.hy; const across = Math.abs(-dx * r.hy + dy * r.hx);
        if (along > len / 2 + 1 && along < len / 2 + 12 && across < 2.4) behind = true;
      };
      for (const c of S.traffic.cars) if (c.v > 2) check(c, c.len);
      for (const tr of S.traffic.trams) if (!(tr.stop > 0)) check(tr, tr.len);
      X.slipT = behind ? X.slipT + dt : 0;
      const was = X.inSlip; X.inSlip = X.slipT > 0.5;
      if (X.inSlip && !was) { X.style.slip++; X.style.pts += 30; fx.pop(r.x, r.y, t('arc.slip'), '#a8ffef'); sfx('slip'); }
      if (X.inSlip) X.style.pts += dt * 15;
    } else { X.slipT = 0; X.inSlip = false; }
    // Shortcuts: steps, passages, porticoes, paths, a contraflow lane: found once, remembered on the map.
    if (r.e !== X.lastEdge) {
      X.lastEdge = r.e;
      const e = city.E[r.e];
      if (SHORTCUT(e, r.dir) && e.len > 12 && !X.shortcutsRound.has(r.e)) {
        X.shortcutsRound.add(r.e);
        X.style.shortcut++;
        const fresh = markShortcut(ctx.career, city.id, r.e);
        X.style.pts += fresh ? 80 : 20;
        if (fresh) { fx.pop(r.x, r.y, t('arc.shortcut_new'), '#ffd34d', true); sfx('star', 1); S.ach('SCORCIATOIA'); } else fx.pop(r.x, r.y, t('arc.shortcut'), '#ffe9a0');
        if ((ctx.career.arcade?.shortcutsN || 0) >= 10) S.ach('SCORCIATOIE_10');
      }
    }
    markExplored(ctx.career, city, r.x, r.y);
    // The room hears where I am (orders pop up near me) and what my riding earned.
    if (arcade) {
      if (now - X.lastHere > 2500 && (!X.hereAt || Math.hypot(r.x - X.hereAt[0], r.y - X.hereAt[1]) > 25)) { X.lastHere = now; X.hereAt = [r.x, r.y]; ctx.net.send('here', { x: Math.round(r.x), y: Math.round(r.y) }); }
      if (now - X.lastStyle > 3000) {
        X.lastStyle = now;
        const s = X.style;
        if (s.drift || s.hop || s.slip || s.shortcut || s.amber || Math.abs(s.pts) >= 1) {
          if (ctx.rules.skill || s.pts < 0) ctx.net.send('style', { drift: s.drift, hop: s.hop, slip: s.slip, shortcut: s.shortcut, amber: s.amber, pts: Math.max(-400, Math.min(400, Math.round(s.pts))) });
          X.style = { drift: 0, hop: 0, slip: 0, shortcut: 0, amber: 0, pts: 0 };
        }
      }
      party(st, now);
      syncCarry(st);
      catFrame(dt, st, real);
      // The countdown's last ten seconds.
      const left = Math.ceil(secsLeft(st));
      if (left <= 10 && left >= 1 && left !== X.lastTick) { X.lastTick = left; sfx(left <= 3 ? 'tock' : 'tick'); if (left <= 3) fx.shake(0.08); }
    } else if (now - X.lastStyle > 3000) { X.lastStyle = now; X.style = { drift: 0, hop: 0, slip: 0, shortcut: 0, amber: 0, pts: 0 }; }
    // The algorithm watches: standing still with nothing to do, now and then.
    const busy = S.mine().length > 0;
    if (r.v > 1 || busy) X.idleSince = now; else if (now - X.idleSince > 7000) { X.idleSince = now; X.say('idle'); }
    if (!X.started) { X.started = true; X.say('start'); if (arcade) { fx.banner(t('arc.go'), 'go'); sfx('go'); } }
    if (Math.random() < dt / 45) X.say('random');
  };

  /** The algorithm's joke for a moment (rate-limited; only when switched on). */
  X.say = (why) => {
    if (!f.algoJokes) return;
    const now = performance.now();
    if (now - X.lastJoke < 16000) return;
    const line = joke(t, why, Math.floor(now / 1000));
    if (!line) return;
    X.lastJoke = now;
    S.note(line, '', t('note.algo_head'));
  };

  const secsLeft = (st) => Math.max(0, (st.end - st.start - Math.min(S.tl.time(ctx.net.now()), st.end - st.start)) / scale / S.tl.speed);
  X.secsLeft = secsLeft;

  /** The places that give something to a simple body, near the rider: the two nearest cafés, the nearest bakery, the fountains (a few). */
  function powerSpots() {
    const r = S.rider; const now = performance.now();
    if (X.spots && now - X.spots.at < 700) return X.spots.list;
    const d = (p) => Math.hypot(p.x - r.x, p.y - r.y);
    const fresh = (key) => (X.usedPower.get(key) || 0) < now;
    const pick = (list, n) => list.filter((p) => d(p) < 260).sort((a, b) => d(a) - d(b)).slice(0, n);
    const cafes = pick(city.pois.filter((p) => p.kind === 'cafe' && fresh(`p${p.i}`)), 2).map((p) => ({ key: `p${p.i}`, kind: 'espresso', x: p.at.x, y: p.at.y }));
    const snacks = pick(city.pois.filter((p) => (p.kind === 'bakery' || p.kind === 'pastry') && fresh(`p${p.i}`)), 1).map((p) => ({ key: `p${p.i}`, kind: 'snack', x: p.at.x, y: p.at.y }));
    const water = pick(city.fountains.filter((f) => fresh(`f${f.i}`)), 3).map((f) => ({ key: `f${f.i}`, kind: 'fountain', x: f.at.x, y: f.at.y, local: f.local }));
    X.spots = { at: now, list: [...cafes, ...snacks, ...water] };
    return X.spots.list;
  }
  X.powerSpots = powerSpots;

  // ---- Orders I carry: in step with the shared state (a steal, a relay) -----------------------
  function syncCarry(st) {
    const r = S.rider;
    const mineNow = st.orders.filter((o) => o.rider === me && o.status === 'picked');
    for (const o of mineNow) if (!r.carry.has(o.id)) {
      r.carry.set(o.id, { kind: G.kinds.find((k) => k.id === o.kind), q: 85 });
    }
    for (const id of [...r.carry.keys()]) {
      const o = st.orders.find((x) => x.id === id);
      if (o && o.rider !== me && (o.status === 'picked')) { r.carry.delete(id); if (S.nav === id) S.nav = null; S.routeCache = null; }
    }
  }

  // ---- Party: steal by riding through, hand over to a team-mate --------------------------------
  function party(st, now) {
    const ru = ctx.rules; const r = S.rider;
    if (!ru.steal || r.parked || r.v < 3 || now - X.stealTry < 600) return;
    const R = riderOf(st, me); if (!R) return;
    const scaleT = scale * S.tl.speed;
    if (st.t < R.a.lastSteal + (A.stealCooldown + 0.5) * scale) return;
    const used = S.mine().reduce((s, o) => s + o.size, 0);
    for (const v of victims(st)) {
      if (Math.hypot(v.x - r.x, v.y - r.y) > 3.4) continue;
      const o = st.orders.find((x) => x.rider === v.seat && x.status === 'picked' && st.t > Math.max(x.picked, x.stolenAt ?? -1e9) + (A.protect + 0.5) * scale);
      if (!o || used + o.size > S.kit.capacity) continue;
      if (ru.teams && riderOf(st, v.seat)?.a?.team === R.a.team) continue;
      X.stealTry = now;
      ctx.net.claim(`steal:${o.id}:${o.stolen || 0}`).then((res) => { if (res.ok) { sfx('steal'); fx.banner(t('arc.stolen_by_you', { who: S.nameOf(v.seat) }), 'steal'); fx.shake(0.3); S.ach('SOFFIATO'); } });
      void scaleT;
      return;
    }
  }
  /** Riders I could take an order from: people (their positions) and computer riders (theirs). */
  function victims(st) {
    const out = [];
    for (const o of ctx.net.others()) if (o.f & 2) out.push({ seat: o.id, x: o.x, y: o.y });
    for (const R of st.riders) {
      if (!R.bot || R.human || !R.bot.path || R.bot.phase !== 'toDrop') continue;
      const a = onPath(R.bot, Math.min(R.bot.pos, R.bot.len)); const p = pointOn(city.E[a.e], a.d, 1.2, a.dir);
      out.push({ seat: R.seat, x: p.x, y: p.y });
    }
    return out;
  }
  /** A relay: the team-mates near enough to hand them an order. */
  X.relayTargets = (st) => {
    const ru = ctx.rules; if (!ru?.relay) return [];
    const R = riderOf(st, me); if (!R) return [];
    return ctx.net.others().filter((o) => Math.hypot(o.x - S.rider.x, o.y - S.rider.y) < 7 && riderOf(st, o.id)?.a?.team === R.a.team).map((o) => ({ seat: o.id, name: S.nameOf(o.id) }));
  };

  // ---- A friendly cat (a street event): it follows you while you ride gently ---------------------
  function catFrame(dt, st, real) {
    if (!ctx.rules.streetEvents) return;
    const r = S.rider;
    if (X.catPlanned === null) { const h = hash(`${ctx.seed}|cat`); X.catPlanned = h % 100 < 55 ? 25 + (h % 60) : -1; }
    const el = S.tl.time(ctx.net.now()) / scale;
    if (!X.cat && X.catPlanned > 0 && el > X.catPlanned) {
      X.catPlanned = -1;
      const p = pointOn(city.E[r.e], r.s, 4, -r.dir);
      X.cat = { x: p.x, y: p.y, fast: 0, until: real + 50, hx: 1, hy: 0 };
      S.note(t('arc.cat'), 'city'); sfx('meow');
    }
    if (!X.cat) return;
    const c = X.cat;
    const tx = r.x - r.hx * 3.5; const ty = r.y - r.hy * 3.5;
    const d = Math.hypot(tx - c.x, ty - c.y);
    const sp = Math.min(d, (6.5 + d * 0.3) * dt);
    if (d > 0.01) { c.hx = (tx - c.x) / d; c.hy = (ty - c.y) / d; c.x += c.hx * sp; c.y += c.hy * sp; }
    c.fast = r.v > 8.5 ? c.fast + dt : Math.max(0, c.fast - dt);
    if (c.fast > 3 || real > c.until || d > 60) { S.note(t('arc.cat_gone'), ''); X.cat = null; return; }
    X.style.pts += dt * 4;
  }
  X.catFollowing = () => !!X.cat;

  // ---- The shared state's news: points, combos, steals, events ----------------------------------
  X.msg = (m, st) => {
    const r = S.rider;
    const a = m.args || {};
    switch (m.key) {
      case 'arc.scored': {
        if (m.seat !== me) return true;
        const o = st.orders.find((x) => x.id === a.id); const door = o ? city.addrs[o.to] : r;
        fx.coins(door.x, door.y, Math.min(24, 6 + a.mult * 2));
        fx.pop(door.x, door.y, `+${a.pts}${a.mult > 1 ? ` ×${a.mult}` : ''}`, a.late ? '#ffb0a0' : '#ffd34d', a.mult >= 3);
        if (a.tb) setTimeout(() => fx.pop(door.x, door.y, `+${a.tb}s`, '#9dff8a'), 250);
        if (a.perfect) { setTimeout(() => fx.pop(door.x, door.y, t('arc.perfect'), '#ffffff', true), 120); S.ach('FERMATA_PERFETTA'); }
        if (a.fresh) setTimeout(() => fx.pop(door.x, door.y, t('arc.fresh'), '#ffcf8a'), 380);
        if (a.stack) setTimeout(() => fx.pop(door.x, door.y, t('arc.stack'), '#a8d8ff'), 500);
        sfx('drop', a.mult);
        fx.shake(0.15 + Math.min(0.4, a.mult * 0.05));
        if (a.mult >= 3 && f.combo) { fx.banner(t('arc.combo', { n: a.mult }), a.mult >= 6 ? 'hot' : ''); fx.flash('#ffd34d', 0.12); }
        if (a.combo >= 6) S.ach('COMBO_6');
        if (o?.special && !a.late) { S.ach(`SPECIALE`); if (o.special === 'cake' && !a.broken) S.ach('TORTA'); }
        if (X.cat) S.ach('MICIO');
        if (f.quirky && o) setTimeout(() => S.note(customerLine(ctx, o, st), 'city', t('arc.customer_head', { addr: S.address(ctx, city.addrs[o.to]) })), 700);
        if (a.late) X.say('late'); else if (Math.random() < 0.3) X.say('delivered');
        return true;
      }
      case 'arc.combo_lost': if (m.seat === me) { fx.banner(t('arc.combo_lost', { n: a.was }), 'lost'); sfx('lost'); X.say('combo_lost'); } return true;
      case 'arc.kind': if (m.seat === me) fx.pop(r.x, r.y, `+${a.pts}`, '#ff9ad5'); return true;
      case 'arc.stolen':
        if (a.from === me) { fx.banner(t('arc.stolen_from_you', { who: S.nameOf(a.by) }), 'lost'); play('warn'); fx.shake(0.4); }
        else if (a.by !== me) S.note(t('arc.stolen_other', { who: S.nameOf(a.by), from: S.nameOf(a.from) }), '');
        return true;
      case 'arc.relay':
        if (a.to === me) { fx.banner(t('arc.relay_to_you', { who: S.nameOf(a.from) }), 'go'); sfx('boost'); }
        if (a.from === me) { fx.pop(r.x, r.y, `+${a.pts}`, '#a8d8ff'); S.ach('STAFFETTA'); }
        return true;
      case 'arc.street': {
        const e = city.E[a.e];
        S.note(t(`street.${a.kind}`, { street: e.name || t(`cls.${city.classes[e.cls]}`) }), 'city', t('street.head'));
        return true;
      }
      case 'arc.street_over': return true;
      case 'arc.live': fx.banner(t(`live.${a.kind}`), 'hot'); S.note(t(`live.${a.kind}_note`), 'city', t('live.head')); sfx('special'); fx.flash('#ffd34d', 0.2); return true;
      case 'arc.golden': return true;
      default: return false;
    }
  };

  // ---- The map: orders with their points, the hot pick, power-ups, events, the cat ----------------
  X.markers = (st, out, real) => {
    const r = S.rider;
    if (arcade) {
      for (const o of st.orders) {
        if (o.status !== 'open') continue;
        const poi = city.pois[o.from];
        if (Math.abs(poi.x - r.x) > 600 || Math.abs(poi.y - r.y) > 600) continue;
        const left = (o.offerUntil - st.t) / scale;
        const label = `${o.special ? '★ ' : o.hot ? `${t('arc.hot_tag')} ` : ''}${o.pts}`;
        out.push({ x: poi.at.x, y: poi.at.y, pin: true, glyph: G.kinds.find((k) => k.id === o.kind)?.glyph || 'bag', color: o.special === 'golden' ? '#e0b000' : o.special ? '#d6609f' : o.hot ? '#ff5a1f' : kindColour(poi.kind), label: left < 8 && Math.floor(real * 3) % 2 ? null : label, pulse: o.hot || !!o.special, big: o.hot || !!o.special });
      }
      for (const ev of st.arcade.street) if (st.t >= ev.from && st.t < ev.until && Math.abs(ev.x - r.x) < 500 && Math.abs(ev.y - r.y) < 500) out.push({ x: ev.x, y: ev.y, glyph: ev.kind === 'festival' ? 'star' : 'cross', color: ev.kind === 'festival' ? '#b45ad6' : '#e8892a', label: t(`street.${ev.kind}_tag`) });
    }
    if (f.simpleBody) for (const p of powerSpots()) if ((X.usedPower.get(p.key) || 0) < performance.now() && (X.usedPower.get(p.kind) || 0) < performance.now()) out.push({ x: p.x, y: p.y, glyph: p.kind === 'espresso' ? 'cup' : p.kind === 'fountain' ? 'drop' : 'slice', color: p.kind === 'espresso' ? '#a0522d' : p.kind === 'fountain' ? '#1f9fe0' : '#d89a30', pulse: true });
  };
  /** The closed streets now, for the view and the riding. */
  X.closedNow = null;

  // ---- What can be done here, in a round: pick up and deliver by stopping; relays ----------------
  X.actions = (st, list) => {
    if (!arcade) return;
    const r = S.rider; const R = riderOf(st, me); if (!R) return;
    const stopped = r.v < 1.2 && r.fallen === 0;
    const used = S.mine().reduce((s, o) => s + o.size, 0);
    // An open order here: take it (the hot one first).
    const here = st.orders.filter((o) => o.status === 'open' && near(r, city.pois[o.from].at, 16)).sort((a, b) => (b.hot - a.hot) || (b.pts - a.pts));
    for (const o of here.slice(0, 2)) {
      if (used + o.size > S.kit.capacity) { list.push({ label: t('arc.bag_full'), fn: () => {} }); break; }
      const take = async () => { await S.accept(o); };
      list.push({ label: t(o.ready > st.t ? 'arc.take_wait' : 'arc.take', { pts: o.pts }), cls: 'primary', fn: take, auto: stopped && !X.told.has(`auto${o.id}`) && here[0] === o, key: `auto${o.id}` });
    }
    for (const x of X.relayTargets(st)) for (const o of S.mine().filter((y) => y.status === 'picked').slice(0, 1)) list.push({ label: t('arc.relay', { who: x.name }), cls: '', fn: () => ctx.net.send('relay', { order: o.id, to: x.seat }) });
  };
  /** Should a pickup or a delivery happen by itself (the rider stopped there)? */
  X.autoAct = (kind) => arcade && S.rider.v < 1.2 && S.rider.fallen === 0 && (kind === 'pickup' || kind === 'deliver');
  /** A delivery's flags: a perfect stop at the door; on foot. */
  X.deliverFlags = (o) => {
    const r = S.rider; const door = city.addrs[o.to];
    const perfect = f.perfectStop && Math.hypot(door.at.x - r.x, door.at.y - r.y) <= 5 && r.v < 0.8 && performance.now() - X.lastFastAt < 2600;
    if (perfect && !arcade) fx.pop(r.x, r.y, t('arc.perfect'), '#ffffff', true);
    return { perfect, hand: !!r.parked };
  };
  /** A special order's birthday: not before its moment. */
  X.tooEarly = (o, st) => o.special === 'birthday' && st.t < o.exact - 8 * scale ? Math.ceil((o.exact - 8 * scale - st.t) / scale) : 0;

  // ---- The HUD -------------------------------------------------------------------------------------
  X.hud = (st) => {
    const R = riderOf(st, me);
    const hudEl = $('#arc-hud'); if (!hudEl) return;
    hudEl.hidden = !arcade;
    $('#play').classList.toggle('arcade', arcade);
    $('#play').classList.toggle('simple-body', !!f.simpleBody);
    if (f.simpleBody) { const v = Math.round(S.rider.energy); $('#fiato i').style.width = `${v}%`; $('#fiato').classList.toggle('low', v < 30); }
    if (!arcade || !R) return;
    const left = secsLeft(st);
    const el = $('#a-time'); el.textContent = `${Math.floor(left / 60)}:${String(Math.floor(left % 60)).padStart(2, '0')}`;
    el.classList.toggle('low', left < 10.5);
    $('#a-score').textContent = R.a.score.toLocaleString(ctx.lang === 'it' ? 'it-IT' : 'en-US');
    const comboEl = $('#a-combo');
    const cw = A.comboWindow * (ctx.rules.relaxed ? A.relaxed : 1) * scale;
    const cl = R.a.combo > 0 ? Math.max(0, (R.a.comboUntil - S.tl.time(ctx.net.now())) / cw) : 0;
    comboEl.hidden = !ctx.rules.combo || R.a.combo < 1;
    $('#a-combo-n').textContent = `×${Math.min(A.comboMax, R.a.combo)}`;
    $('#a-combo-bar').style.width = `${Math.round(Math.min(1, cl) * 100)}%`;
    comboEl.classList.toggle('hot', R.a.combo >= 4);
    // Objectives: three, a star each.
    const objs = S.ctx.objectives || [];
    const box = $('#a-objs');
    box.hidden = !objs.length || !ctx.rules.objectives;
    const sig = objs.map((o) => `${objectiveValue(st, me, o)}`).join('|');
    if (sig !== X.objSig) {
      X.objSig = sig;
      box.replaceChildren(...objs.map((o, i) => {
        const v = objectiveValue(st, me, o); const done = v >= o.n;
        if (done && !X.objDone.has(i)) { X.objDone.add(i); if (X.started) { fx.banner(`★ ${objectiveText(t, o)}`, 'star'); sfx('star', X.objDone.size - 1); } }
        const d = document.createElement('div'); d.className = `obj ${done ? 'done' : ''}`;
        d.innerHTML = `<b>${done ? '★' : '☆'}</b><span></span><em>${Math.min(v, o.n)}/${o.n}</em>`;
        d.querySelector('span').textContent = objectiveText(t, o);
        return d;
      }));
    }
    // Teams.
    const tm = $('#a-teams');
    tm.hidden = !ctx.rules.teams;
    if (ctx.rules.teams) { const tt = [0, 1].map((k) => st.riders.filter((x) => x.human && x.a?.team === k).reduce((s, x) => s + x.a.score, 0)); tm.innerHTML = `<span class="ta">A ${tt[0]}</span><span class="tb">B ${tt[1]}</span>`; }
  };

  /** Draws the juice and the arrow to where I am going. */
  X.draw = (dt, target) => {
    const r = S.rider;
    if (arcade && X.st) drawClosed(X.st);
    if (X.cat) drawCat(X.cat);
    if (r && target && !S.ended) arrow(target);
    fx.draw(dt, r ? Math.min(1, r.v / ((S.kit.bike?.vmax || 9) * (arcade ? A.feelSpeed : 1))) : 0, X.boosted());
  };
  function arrow(tg) {
    const v = S.view; const c = v.canvas; const g = c.getContext('2d'); const d = v.dpr;
    const [X0, Y0] = v.toScreen(tg.x, tg.y);
    const m = 46 * d;
    if (X0 > m && Y0 > m && X0 < c.width - m && Y0 < c.height - m) return;
    const cx = c.width / 2; const cy = c.height / 2;
    const ang = Math.atan2(Y0 - cy, X0 - cx);
    const k = Math.min((cx - m) / Math.abs(Math.cos(ang) || 1e-9), (cy - m) / Math.abs(Math.sin(ang) || 1e-9));
    const ax = cx + Math.cos(ang) * k; const ay = cy + Math.sin(ang) * k;
    g.setTransform(1, 0, 0, 1, 0, 0);
    g.save(); g.translate(ax, ay); g.rotate(ang);
    g.fillStyle = tg.color || '#18a999'; g.strokeStyle = '#fff'; g.lineWidth = 3 * d;
    g.beginPath(); g.moveTo(18 * d, 0); g.lineTo(-10 * d, -13 * d); g.lineTo(-4 * d, 0); g.lineTo(-10 * d, 13 * d); g.closePath(); g.fill(); g.stroke();
    g.restore();
    const dist = Math.hypot(tg.x - r0().x, tg.y - r0().y);
    g.font = `700 ${12 * d}px "Barlow Condensed", sans-serif`; g.textAlign = 'center'; g.textBaseline = 'middle';
    g.fillStyle = '#fff'; g.strokeStyle = 'rgba(0,0,0,0.6)'; g.lineWidth = 3 * d;
    const tx = ax - Math.cos(ang) * 26 * d; const ty = ay - Math.sin(ang) * 26 * d;
    const label = `${Math.round(dist / 10) * 10} m`; g.strokeText(label, tx, ty); g.fillText(label, tx, ty);
  }
  const r0 = () => S.rider;
  /** Closed streets (a market, roadworks, a parade): striped barriers along them; a festival's glow. */
  function drawClosed(st) {
    const v = S.view; const g = v.canvas.getContext('2d'); const k = v.cam.z * v.dpr;
    g.setTransform(1, 0, 0, 1, 0, 0);
    for (const ev of st.arcade.street) {
      if (st.t < ev.from || st.t >= ev.until) continue;
      if (Math.abs(ev.x - S.rider.x) > 500 || Math.abs(ev.y - S.rider.y) > 500) continue;
      if (ev.kind === 'festival') {
        const [X0, Y0] = v.toScreen(ev.x, ev.y); const R = (A.festivalRadius || 90) * k;
        g.fillStyle = 'rgba(180,90,214,0.16)'; g.strokeStyle = 'rgba(180,90,214,0.6)'; g.lineWidth = 2 * v.dpr; g.setLineDash([6 * v.dpr, 6 * v.dpr]);
        g.beginPath(); g.arc(X0, Y0, R, 0, 7); g.fill(); g.stroke(); g.setLineDash([]);
        continue;
      }
      const e = city.E[ev.e];
      g.lineCap = 'butt'; g.lineJoin = 'round'; g.globalAlpha = 0.7;
      for (const [col, dash] of [['#e8892a', 0], ['#ffffff', 1]]) {
        g.strokeStyle = col; g.lineWidth = Math.max(4 * v.dpr, e.width * 0.55 * k);
        g.setLineDash(dash ? [6 * v.dpr, 6 * v.dpr] : []);
        g.beginPath(); e.pts.forEach((p, i) => { const [X0, Y0] = v.toScreen(p[0], p[1]); if (i) g.lineTo(X0, Y0); else g.moveTo(X0, Y0); }); g.stroke();
      }
      g.setLineDash([]); g.globalAlpha = 1;
    }
  }
  /** The cat: a small ginger shape trotting behind the bicycle. */
  function drawCat(c) {
    const v = S.view; const g = v.canvas.getContext('2d'); const k = Math.max(v.cam.z * v.dpr, 2.5 * v.dpr);
    const [X0, Y0] = v.toScreen(c.x, c.y);
    g.setTransform(1, 0, 0, 1, 0, 0); g.save(); g.translate(X0, Y0); g.rotate(Math.atan2(-c.hy, c.hx));
    const s = k * 0.9; const wag = Math.sin(performance.now() / 120) * 0.4;
    g.fillStyle = 'rgba(0,0,0,0.2)'; g.beginPath(); g.ellipse(0.1 * s, 0.15 * s, 0.75 * s, 0.32 * s, 0, 0, 7); g.fill();
    g.strokeStyle = '#d9822b'; g.lineWidth = 0.18 * s; g.lineCap = 'round'; g.beginPath(); g.moveTo(-0.6 * s, 0); g.quadraticCurveTo(-1.0 * s, wag * s, -1.2 * s, (wag + 0.3) * s); g.stroke();
    g.fillStyle = '#e8923a'; g.beginPath(); g.ellipse(0, 0, 0.65 * s, 0.3 * s, 0, 0, 7); g.fill();
    g.beginPath(); g.arc(0.62 * s, 0, 0.27 * s, 0, 7); g.fill();
    g.beginPath(); g.moveTo(0.62 * s, -0.12 * s); g.lineTo(0.78 * s, -0.36 * s); g.lineTo(0.5 * s, -0.22 * s); g.fill();
    g.beginPath(); g.moveTo(0.62 * s, 0.12 * s); g.lineTo(0.78 * s, 0.36 * s); g.lineTo(0.5 * s, 0.22 * s); g.fill();
    g.restore();
  }
  return X;
}

/** An objective in words. */
export function objectiveText(t, o) {
  return t(`obj.${o.kind}`, { n: o.n, of: o.of ? t(`kindpl.${o.of}`) : '' });
}

function hash(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h; }
