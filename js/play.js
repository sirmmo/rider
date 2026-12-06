// A shift being played: the shared state (OpenRider's timeline, fed by js/net.js), this person's
// rider on the street graph (rider.js), the traffic around it, the city view, the controls (keys,
// the touch stick, tap-to-go), the phone with the platform's app (the board, my orders, the food
// nobody fetched, the riders), the buttons that come up where something can be done (pick up,
// deliver, drink at a fountain, a coffee while the phone charges, a puncture mended...), the
// notifications and their chimes, the end. By hand: when OpenRider's byHand() says a kitchen or a
// door is sooner on foot (steps, passages, one-ways), the app suggests it; the bicycle is locked
// where it stands (drawn there), the rider walks with the bag by the walking route, and walks
// back to unlock it.
import { createTimeline } from '../vendor/openrider/src/timeline.js';
import { createRider, ride, crash, park, unpark } from '../vendor/openrider/src/rider.js';
import { createTraffic, signalState } from '../vendor/openrider/src/traffic.js';
import { createCityView, kindColour } from '../vendor/openrider/src/render.js';
import { route, routeLine, byHand, HAND, PROFILES } from '../vendor/openrider/src/route.js';
import { pointOn } from '../vendor/openrider/src/bundle.js';
import { onPath } from '../vendor/openrider/src/bots.js';
import { riderOf, visible, results } from '../vendor/openrider/src/shift.js';
import { money, kitOf, servicePrice } from '../vendor/openrider/src/economy.js';
import { sunAt } from '../vendor/openrider/src/sun.js';
import { F } from '../vendor/openrider/src/city.js';
import { play, setRain } from './sound.js';
import { botCount, botName as botNameOf } from './names.js';
import { fmtSpeed, lookOf, keepExplored } from './career.js';
import { createFeatures } from './arcade.js';
import { effective, freshSettings } from './settings.js';

const $ = (s) => document.querySelector(s);
const near = (a, b, r) => Math.hypot(a.x - b.x, a.y - b.y) <= r;

/**
 * Starts a shift. ctx: { G, W, city, day, net, career, t (texts), lang, palette, bots, title (no
 * rider: the title screen's city), free, onEnd(res, extra), ach (id), rules (the round's, from
 * settings.js rulesOf: an arcade round, or a realistic shift's riding), settings (this browser's),
 * objectives (an arcade round's) }.
 */
export function startShift(ctx) {
  const { G, W, city, net, t } = ctx;
  const title = !!ctx.title;
  const canvas = title ? ctx.canvas : $('#city');
  const me = net.you;
  const career = ctx.career;
  const kit = kitOf(G, career.kit);
  kit.gear = new Set((career.owned || []).filter((id) => G.items.find((i) => i.id === id)?.slot === 'gear'));
  const scooter = kit.profile === 'scooter';
  const profile = kit.profile === 'scooter' ? 'scooter' : kit.profile === 'cargo' ? 'cargo' : kit.profile === 'ebike' ? 'ebike' : 'bike';
  const dayOf = (id) => (id === ctx.day.id ? ctx.day : G.days.find((d) => d.id === id) || ctx.day);
  // The game speed: the start event's (the host's choice online, ctx.speed solo), tl.speed once
  // the shift has begun. Everything that moves (my rider, the traffic, the lights, waits at a
  // counter) runs by dt × speed, so the shift keeps to game time at any speed.
  const tl = createTimeline(W, { day: dayOf, lag: net.online ? 350 : 0, speed: ctx.speed });
  // The features switched on (js/settings.js): the round's rules for the shared ones, this browser's for the rest.
  const feat = title ? null : effective(ctx.settings || freshSettings(), ctx.rules || { mode: 'realistic', ride: {} });
  const arcade = !title && ctx.rules?.mode === 'arcade';
  const look = lookOf(career);
  const S = {
    ctx, tl, me, kit, alive: true, paused: false, msgsSeen: new Set(), lastBoard: new Set(), nav: null, auto: null, routeCache: null,
    toasts: 0, keys: new Set(), stick: null, lastPub: 0, lastSub: 0, lastHud: 0, lastAct: 0, lastNewOrder: 0, acted: null, busy: null,
    shared: 0, ach: ctx.ach || (() => {}), seenEdgeWarn: new Map(), carryKind: new Map(), readyTold: new Set(), fpSent: -1, fpOthers: new Map(), mismatch: 0,
    coveredRainM: 0, climbM: 0, powerbankUsed: false, fined: { ztl: false }, readyAt: performance.now(),
  };
  /** When a wait of `ms` (at 1×) at a counter, a fountain, a door ends: shorter at a higher speed. */
  S.until = (ms) => performance.now() + ms / tl.speed;
  // The rider, at the hub, with the career's body and kit.
  const startAt = city.hub;
  const rnd = mulberry(Number(String(ctx.day.id).length * 7919 + me));
  // The simple body: no punctures nor chains, a phone always charged, breath (energy) that power-ups refill.
  const body = feat?.simpleBody ? { ...G.body, puncture: 0, chain: 0, energyKm: (G.body.energyKm ?? 3.2) * (arcade ? 3 : 1), energyMin: (G.body.energyMin ?? 0.18) * (arcade ? 3 : 1) } : G.body;
  const r = title ? null : createRider(city, kit, { e: startAt.e, d: startAt.d, dir: 1 }, {
    body, cond: feat?.simpleBody ? 100 : career.cond ?? 85, battery: feat?.simpleBody ? 100 : kit.gear.has('phone') ? 96 : 62 + Math.round(rnd() * 26), water: feat?.simpleBody ? 100 : 92, energy: 100,
  });
  S.rider = r;
  const traffic = createTraffic(city, { cars: title ? 26 : 34, peds: title ? 50 : 64, taxi: city.b.country === 'US' ? '#f4c20d' : city.b.country === 'DE' ? '#efe6c8' : null, bus: ctx.palette?.bus || '#d2691e' });
  // ?lowres: a canvas of one device pixel per CSS pixel, for weak phones.
  const view = createCityView(canvas, city, { palette: ctx.palette, font: '"Barlow Condensed", ui-sans-serif, sans-serif', tramColour: ctx.palette?.tramBody, maxDpr: new URLSearchParams(location.search).has('lowres') ? 1 : 2 });
  S.view = view; S.traffic = traffic;
  const midday = ctx.day.start + (ctx.day.end - ctx.day.start) / 2;
  const sunMid = sunAt(city.b.center[0], city.b.center[1], ctx.day.date || '20260615', midday);
  view.setSun({ az: sunMid.az, alt: Math.max(12, sunMid.alt) });
  view.cam = { x: startAt.x, y: startAt.y, z: title ? 1.6 : (innerWidth < 760 ? 2.5 : 2.9) };
  const overview = title ? null : view.overview(240);
  S.arcade = arcade; S.look = look;
  S.price = (id) => price(S, id); S.address = address; S.localAch = localAch(ctx);
  const X = title ? null : createFeatures(S, feat);
  S.period = X ? X.period : 16;
  // Signals, for the view: every signal's place.
  const signals = [];
  for (const e of city.E) for (const d of e.sig) { const p = pointOn(e, d, e.width / 2 + 0.8); signals.push({ e, d, x: p.x, y: p.y }); }

  net.onEvent((e) => {
    tl.add(e);
    if (title) return;
    onEvent(S, e);
  });
  // Start: the solo host starts the shift; everyone's rider joins.
  if (!net.online || ctx.host) {
    net.start();
    if (!ctx.joined) net.send('start', { seed: ctx.seed, day: ctx.day.id, bots: ctx.bots ?? 4, date: ctx.day.date, city: city.id, start: ctx.day.start, end: ctx.day.end, speed: ctx.speed ?? 1, ...(ctx.rules ? { rules: ctx.rules } : {}) });
  }
  if (!title && !ctx.joined) net.send('rider', { name: career.name || t('ui.you'), color: look.helmet, rating: career.rating, stima: career.stima, ...(ctx.team !== undefined ? { team: ctx.team } : {}) });

  // ---- Controls ------------------------------------------------------------------------------
  const keyMap = { ArrowUp: 'up', KeyW: 'up', ArrowDown: 'down', KeyS: 'down', ArrowLeft: 'left', KeyA: 'left', ArrowRight: 'right', KeyD: 'right' };
  const onKey = (ev) => {
    if (!S.alive || title) return;
    if (ev.target && /INPUT|SELECT|TEXTAREA/.test(ev.target.tagName)) return;
    const k = keyMap[ev.code];
    if (ev.type === 'keydown') {
      if (k) { S.keys.add(k); S.auto = null; S.autoStop = false; ev.preventDefault(); }
      if (ev.code === 'Space' || ev.code === 'Enter') { const b = $('#actions button'); if (b && !ev.repeat) b.click(); ev.preventDefault(); }
      if (ev.code === 'KeyB') { play(look.bell); ctx.bell?.(); }
      if ((ev.code === 'ShiftLeft' || ev.code === 'ShiftRight' || ev.code === 'KeyJ') && !ev.repeat) X?.hop();
      if (ev.code === 'Escape' || ev.code === 'KeyP') togglePause();
      if (ev.code === 'Equal' || ev.code === 'NumpadAdd') zoom(1.25);
      if (ev.code === 'Minus' || ev.code === 'NumpadSubtract') zoom(0.8);
      if (/^Digit[1-4]$/.test(ev.code)) tab(['board', 'mine', 'food', 'riders'][Number(ev.code.slice(5)) - 1]);
      if (ev.code === 'KeyQ') { const o = boardOrders()[0]; if (o) accept(o); }
      if (ev.code === 'KeyN') cycleNav();
    } else if (k) S.keys.delete(k);
  };
  if (!title) { addEventListener('keydown', onKey); addEventListener('keyup', onKey); }
  const zoom = (f) => { view.cam.z = Math.max(0.5, Math.min(9, view.cam.z * f)); S.userZoom = view.cam.z; };
  if (!title) {
    $('#z-in').onclick = () => zoom(1.25); $('#z-out').onclick = () => zoom(0.8);
    canvas.onwheel = (ev) => { ev.preventDefault(); zoom(ev.deltaY < 0 ? 1.12 : 0.89); };
    // Tap-to-go: a tap on the map rides there by the app's route; the stick or a key takes over.
    let down = null; const pinch = new Map(); let pinch0 = null;
    canvas.onpointerdown = (ev) => { pinch.set(ev.pointerId, [ev.clientX, ev.clientY]); if (pinch.size === 2) { const [a, b] = [...pinch.values()]; pinch0 = { d: Math.hypot(a[0] - b[0], a[1] - b[1]), z: view.cam.z }; down = null; } else down = { x: ev.clientX, y: ev.clientY, t: performance.now() }; };
    canvas.onpointermove = (ev) => { if (!pinch.has(ev.pointerId)) return; pinch.set(ev.pointerId, [ev.clientX, ev.clientY]); if (pinch.size === 2 && pinch0) { const [a, b] = [...pinch.values()]; view.cam.z = Math.max(0.5, Math.min(9, pinch0.z * Math.hypot(a[0] - b[0], a[1] - b[1]) / pinch0.d)); S.userZoom = view.cam.z; } };
    canvas.onpointerup = canvas.onpointercancel = (ev) => {
      pinch.delete(ev.pointerId); if (pinch.size < 2) pinch0 = null;
      if (!down || Math.hypot(ev.clientX - down.x, ev.clientY - down.y) > 12 || performance.now() - down.t > 600) { down = null; return; }
      const rect = canvas.getBoundingClientRect();
      const [wx, wy] = view.toWorld(ev.clientX - rect.left, ev.clientY - rect.top);
      const at = city.nearest(wx, wy, (e) => !(e.flags & F.NOBIKE), 120);
      if (at) { S.auto = { e: at.e, d: at.d, x: at.x, y: at.y }; S.routeCache = null; play('accept'); }
      down = null;
    };
    // The stick, on touch screens.
    const stick = $('#stick'); const knob = stick.querySelector('.stick-knob');
    if (matchMedia('(pointer: coarse)').matches || ctx.forceStick) stick.hidden = false;
    // A round on a phone: the map is the board (pins with points, the arrow to the hot pick); the app opens with a tap.
    $('#phone').classList.toggle('closed', !!arcade && innerWidth < 760);
    $('#ph-toggle').textContent = $('#phone').classList.contains('closed') ? '▴' : '▾';
    let sid = null;
    const setStick = (ev) => {
      const b = stick.getBoundingClientRect(); const cx = b.left + b.width / 2; const cy = b.top + b.height / 2;
      let dx = (ev.clientX - cx) / (b.width / 2); let dy = (ev.clientY - cy) / (b.height / 2);
      const m = Math.hypot(dx, dy); if (m > 1) { dx /= m; dy /= m; }
      knob.style.transform = `translate(${dx * b.width / 2.6}px, ${dy * b.height / 2.6}px)`;
      S.stick = { x: dx, y: -dy }; S.auto = null; S.autoStop = false;
    };
    stick.onpointerdown = (ev) => { sid = ev.pointerId; stick.setPointerCapture(sid); setStick(ev); };
    stick.onpointermove = (ev) => { if (ev.pointerId === sid) setStick(ev); };
    stick.onpointerup = stick.onpointercancel = () => { sid = null; S.stick = null; knob.style.transform = ''; };
    $('#btn-menu').onclick = togglePause;
    $('#btn-resume').onclick = togglePause;
    const phArrow = () => { $('#ph-toggle').textContent = $('#phone').classList.contains('closed') ? '▴' : '▾'; };
    $('#ph-toggle').onclick = () => { $('#phone').classList.toggle('closed'); phArrow(); };
    $('#phone .phone-head').onclick = (ev) => { if (ev.target.id !== 'ph-toggle' && $('#phone').classList.contains('closed')) { $('#phone').classList.remove('closed'); phArrow(); } };
    for (const b of document.querySelectorAll('.ph-tabs button')) b.onclick = () => tab(b.dataset.tab);
    $('#minimap').onclick = () => { $('.hud-top .meters')?.classList.toggle('show'); };
    const hopBtn = $('#btn-hop');
    if (hopBtn) { hopBtn.hidden = !(feat.hop && kit.bike?.hop !== false && (matchMedia('(pointer: coarse)').matches || ctx.forceStick)); hopBtn.onpointerdown = (ev) => { ev.preventDefault(); X.hop(); }; }
  }
  function togglePause() {
    S.paused = !S.paused;
    $('#pause').hidden = !S.paused;
    if (!net.online) net.pause(S.paused);
  }
  S.tab = 'board';
  function tab(name) { S.tab = name; for (const b of document.querySelectorAll('.ph-tabs button')) b.classList.toggle('on', b.dataset.tab === name); S.lastHud = 0; $('#phone').classList.remove('closed'); }
  S.togglePause = togglePause;

  // ---- What the board and my orders look like now -----------------------------------------------
  const view0 = () => tl.view();
  const mine = () => { const st = view0(); const R = st && riderOf(st, me); return R ? R.active.map((id) => st.orders.find((o) => o.id === id)).filter(Boolean) : []; };
  const used = () => mine().reduce((s, o) => s + o.size, 0);
  function boardOrders() {
    const st = view0(); if (!st || !r) return [];
    // In a round, the hot pick and the special ones first (they are worth it), then the nearest.
    const room = kit.capacity - used();
    const w = (o) => (arcade ? (o.size > room ? 5000 : o.special ? -2000 : o.hot ? -1000 : 0) : 0);
    return st.orders.filter((o) => o.status === 'open').map((o) => ({ o, d: Math.hypot(city.pois[o.from].x - r.x, city.pois[o.from].y - r.y) + w(o) })).sort((a, b) => a.d - b.d).map((x) => x.o);
  }
  S.boardOrders = boardOrders; S.mine = mine;

  async function accept(o) {
    const st = view0(); const R = riderOf(st, me);
    if (!R) return;
    if (r.battery <= 0) return note(t('note.phone_dead'), 'warn');
    if (!visible(W, st, R, o, tl.time(net.now()))) return note(t('note.not_yet', { rating: R.rating.toFixed(2).replace('.', ',') }), 'warn');
    if (o.size > kit.capacity) return note(t('note.too_big'), 'warn');
    if (used() + o.size > kit.capacity) return note(t('note.bag_full', { cap: kit.capacity }), 'warn');
    if (!kit.gear.has('mount') && r.v > 1.5 && !arcade) return note(t('note.stop_to_accept'), 'warn');
    const res = await net.claim(`order:${o.id}`);
    if (!res.ok) { note(t('note.taken_by', { who: nameOf(res.owner) }), 'warn'); return; }
    S.nav = o.id; S.routeCache = null;
  }
  S.accept = accept;
  const nameOf = (seat) => { const st = view0(); const R = st && riderOf(st, seat); return R ? (R.bot && !R.human ? botName(R) : R.name) : t('ui.someone'); };
  const nBots = botCount(t);
  const botName = (R) => botNameOf(t, R.seat, nBots);
  S.nameOf = nameOf;
  function cycleNav() { const m = mine(); if (!m.length) return; const i = m.findIndex((o) => o.id === S.nav); S.nav = m[(i + 1) % m.length].id; S.routeCache = null; S.footGoal = 'order'; }
  S.cycleNav = cycleNav;
  S.setNav = (id) => { S.nav = id; S.auto = null; S.routeCache = null; S.footGoal = 'order'; };

  // ---- Notifications -------------------------------------------------------------------------
  function note(text, kind = '', head = null) {
    if (title) return;
    const box = $('#notes');
    const d = document.createElement('div'); d.className = `note-push ${kind}`;
    if (head) { const b = document.createElement('b'); b.textContent = head; d.append(b); }
    d.append(text);
    box.prepend(d);
    // A round keeps the screen clear: fewer notes, shorter (one on a phone).
    const max = S.arcade ? (innerWidth < 760 ? 1 : 2) : 3; const life = S.arcade ? 3000 : 4200;
    while (box.children.length > max) box.lastChild.remove();
    setTimeout(() => d.classList.add('out'), life); setTimeout(() => d.remove(), life + 600);
    if (kind === 'warn') play('warn');
  }
  S.note = note;

  // ---- The frame -------------------------------------------------------------------------------
  let last = performance.now();
  let raf = 0;
  function frame(nowMs) {
    if (!S.alive) return;
    raf = requestAnimationFrame(frame);
    const dt = Math.min(0.1, (nowMs - last) / 1000); last = nowMs;
    const now = net.now();
    tl.advance(now);
    const st = tl.view();
    if (!st) { view.draw({ cam: view.cam, light: 1 }); return; }
    const gameT = Math.min(tl.time(now), st.end - st.start);
    const clock = st.start + gameT;
    const sun = sunAt(city.b.center[0], city.b.center[1], st.date, clock);
    const rain = st.rain.now;
    const real = nowMs / 1000;
    // The world's own time at this shift's speed: the rider, the traffic and the lights.
    const sp = tl.speed; const dtg = dt * sp; const sim = real * sp;
    let ev = [];
    const extra = X ? X.world(st) : {};
    if (r && !S.paused && !st.over) {
      const input = X ? X.input(inputNow(S, r, st)) : inputNow(S, r, st);
      // In steps of a tenth of a second at most (a slow frame at 3× would be a long jump); a
      // turn round only once.
      const n = Math.max(1, Math.ceil(dtg / 0.1 - 1e-9));
      for (let i = 0; i < n; i++) {
        ev.push(...ride(r, dtg / n, i ? { ...input, uturn: false, hop: false } : input, { scale: G.time.scale, rain, dark: sun.light < 0.35, signal: (e, d, dir) => signalState(e, d, dir, sim, S.period), insulated: kit.insulated, heat: ctx.day.heat || 1, phone: kit.gear.has('phone') ? 0.6 : 1, ...extra }));
      }
      for (const c of r.carry.values()) c.q = Math.min(c.q, 100);
    }
    if (!S.paused) {
      const focus = r || { x: view.cam.x, y: view.cam.y };
      const tev = traffic.update(dtg, focus, r && !st.over ? r : null, { now: sim, rain, period: S.period });
      if (r) for (const x of tev) {
        if (x.type === 'crash' && r.fallen === 0) { crash(r, x.with); ev.push({ type: 'fall', why: x.with }); }
        else if (x.type === 'honk' && near(x, r, 40)) play('honk');
        else if (x.type === 'ped' && x.close && r.v > 5) { if (!S.pedWarn || real - S.pedWarn > 6) { S.pedWarn = real; note(t('note.ped'), ''); } }
      }
    }
    if (r) handleRide(S, ev, st, sun, rain);
    if (X && !S.paused) X.frame(dt, st, real);
    // The others: online people (interpolated), computer riders (along their routes).
    const riders = [];
    const frac = tl.frac(now);
    for (const R of st.riders) {
      if (!R.bot || R.human || !R.bot.path) {
        if (R.bot && !R.human) { const p = pointOn(city.E[R.bot.e], R.bot.d, 1.2, R.bot.dir); riders.push({ x: p.x, y: p.y, hx: p.hx, hy: p.hy, color: R.color, label: ctx.labels !== false && !title ? botName(R) : null, bagColour: '#8aa' }); }
        continue;
      }
      const pos = R.bot.p0 + (R.bot.pos - R.bot.p0) * frac;
      const a = onPath(R.bot, Math.min(pos, R.bot.len));
      const p = pointOn(city.E[a.e], a.d, 1.2, a.dir);
      riders.push({ x: p.x, y: p.y, hx: p.hx, hy: p.hy, color: R.color, label: !title ? botName(R) : null, bagColour: '#8aa', lights: sun.light < 0.4 });
    }
    for (const o of net.others()) {
      const R = riderOf(st, o.id);
      riders.push({ x: o.x, y: o.y, hx: Math.cos(o.h || 0), hy: Math.sin(o.h || 0), color: o.color || R?.color, label: R?.name || o.name, afoot: !!(o.f & 64), v: o.v, fallen: o.f & 8, lights: !!(o.f & 4), cargo: !!(o.f & 32), bubble: S.bubbles?.get(o.id)?.until > real ? S.bubbles.get(o.id).text : null });
    }
    if (r?.parked) riders.push({ x: r.parked.x, y: r.parked.y, hx: r.parked.hx, hy: r.parked.hy, parked: true, cargo: kit.profile === 'cargo', bag: false });
    if (r) riders.push({ x: r.x, y: r.y, hx: r.hx, hy: r.hy, color: look.helmet, bagColour: look.bag, me: true, afoot: !!r.parked, v: r.v, fallen: r.fallen > 0, lights: sun.light < 0.4 && kit.gear.has('lights'), cargo: kit.profile === 'cargo', bag: true, bubble: S.myBubble?.until > real ? S.myBubble.text : null });
    // The route.
    let line = null;
    if (r && r.battery > 0) line = navLine(S, st);
    // The camera: ahead of the rider; the title's slowly drifting.
    if (r) {
      // Ahead of the rider, further the faster; in a round a little further out, and quicker to follow.
      const ahead = Math.min(arcade ? 42 : 30, r.v * (arcade ? 2.4 : 1.6));
      const tx = r.x + r.hx * ahead; const ty = r.y + r.hy * ahead;
      const k = Math.min(1, dt * (arcade ? 4 : 3) * sp);
      view.cam.x += (tx - view.cam.x) * k; view.cam.y += (ty - view.cam.y) * k;
      if (!S.userZoom) { const zt = (innerWidth < 760 ? 2.6 : 3) * (1 - Math.min(arcade ? 0.42 : 0.35, r.v / (arcade ? 32 : 40))); view.cam.z += (zt - view.cam.z) * Math.min(1, dt * (arcade ? 1.6 : 1)); }
    } else {
      const ang = real * 0.02;
      view.cam.x = city.hub.x + Math.cos(ang) * 220; view.cam.y = city.hub.y + Math.sin(ang * 1.3) * 160;
    }
    const markers = r ? markersNow(S, st, real) : [];
    const nearSig = r ? signals.filter((s) => Math.abs(s.x - r.x) < 160 && Math.abs(s.y - r.y) < 160).map((s) => ({ x: s.x, y: s.y, state: signalState(s.e, s.d, r.e === s.e.id ? r.dir : 1, sim, S.period) })) : [];
    // A shake of the screen (the juice) moves this frame's camera only.
    const cam = view.cam; const [sx, sy] = X ? X.fx.offset() : [0, 0];
    view.draw({ cam: sx || sy ? { ...cam, x: cam.x + sx / cam.z, y: cam.y + sy / cam.z } : cam, riders, cars: traffic.cars, peds: traffic.peds, trams: traffic.trams, markers, route: line, light: sun.light, rain, now: real, signals: nearSig, markersOnTop: arcade });
    if (X) { const tg = r && r.battery > 0 ? target(S, st) : null; X.draw(dt, tg ? { x: tg.at.x, y: tg.at.y, color: tg.kind === 'drop' ? '#2a7de1' : tg.kind === 'open' ? '#ff5a1f' : '#18a999' } : null); }
    view.cam = cam;
    setRain(title ? 0 : rain);
    if (!title) {
      if (net.online) publish(S, st, real, sun);
      if (nowMs - S.lastHud > 250) { S.lastHud = nowMs; hud(S, st, clock, sun, rain, overview); }
      if (nowMs - S.lastAct > (arcade ? 100 : 200)) { S.lastAct = nowMs; actions(S, st); }
      messages(S, st);
      newOrders(S, st, real);
      fingerprints(S);
    }
    if (tl.st.over && !S.ended && !title) {
      S.ended = true;
      setTimeout(() => end(), 600);
    }
  }
  raf = requestAnimationFrame(frame);

  function end() {
    if (!S.alive) return;
    const st = tl.st;
    const res = results(W, st, me, ctx.day);
    const all = st.riders.map((R) => ({ ...results(W, st, R.seat, ctx.day), name: R.bot && !R.human ? botName(R) : R.name, color: R.color, me: R.seat === me, bot: !!(R.bot && !R.human) }));
    stop();
    keepExplored(career);
    ctx.onEnd?.(res, { all, rider: r, st, S });
  }
  function stop() {
    S.alive = false; cancelAnimationFrame(raf);
    removeEventListener('keydown', onKey); removeEventListener('keyup', onKey);
    setRain(0);
  }
  S.stop = stop; S.end = end;
  // For tests and the store's screenshots.
  S.debug = { tl, view, traffic, rider: r, city, W, X };
  return S;
}

// ---- Input ---------------------------------------------------------------------------------------

function inputNow(S, r, st) {
  const k = S.keys;
  if (S.busy) return { throttle: 0, brake: true };
  // Tap-to-go has arrived: brake to a stop there.
  if (S.autoStop && !S.stick && !k.size) { if (r.v < 0.3) S.autoStop = false; return { brake: true }; }
  // Tap-to-go: follow the app's route to the tapped place.
  if (S.auto && !S.stick && !k.size) {
    const rt = S.autoRoute && S.autoRoute.at > performance.now() - 700 ? S.autoRoute : null;
    let follow = null;
    const routed = rt || (S.autoRoute = { at: performance.now(), r: route(S.ctx.city, { e: r.e, d: r.s }, S.auto, r.parked ? 'walk' : profileOf(S, false), { dir: r.dir }) });
    if (routed.r) {
      const steps = routed.r.steps;
      const i = steps.findIndex((s) => s.e === r.e);
      if (i >= 0 && steps[i].dir !== r.dir && r.v < 0.5) return { brake: true, uturn: true };
      // The way goes back along this very street (the route turns at its end): turn round here.
      if (i >= 0 && steps[i + 1] && steps[i + 1].e === r.e && steps[i + 1].dir !== r.dir) return { brake: true, uturn: r.v < 0.5 };
      if (i >= 0 && i + 1 < steps.length) follow = [steps[i + 1].e, steps[i + 1].dir];
      // Arrive: brake when the stopping distance (and a little) is all that is left.
      const decel = (S.kit.bike?.brake || 6) * (S.feat?.arcade ? S.feat.A.feelBrake : 1);
      if (Math.hypot(S.auto.x - r.x, S.auto.y - r.y) < 3 + r.v * r.v / (2 * decel) + r.v * 0.1) { S.auto = null; S.autoStop = true; return { brake: true }; }
    }
    // The app's way stops at red lights (a rider steering by hand decides for themselves).
    const e = S.ctx.city.E[r.e];
    const look = 3 + r.v * r.v / 9;
    for (const d of e.sig) {
      const ahead = r.dir > 0 ? d - r.s : r.s - d;
      const light = signalState(e, d, r.dir, performance.now() / 1000 * S.tl.speed, S.period);
      if (ahead > 0 && ahead < look && (S.arcade ? light === 'red' : light !== 'green')) return { brake: true, follow };
    }
    return { throttle: 1, follow };
  }
  const turn = k.has('left') ? -1 : k.has('right') ? 1 : 0;
  return {
    throttle: k.has('up') ? 1 : 0,
    brake: k.has('down'), uturn: k.has('down'),
    turn, lateral: turn,
    stick: S.stick,
  };
}

/** The app's routing profile: the vehicle's; in an arcade round a bicycle may be sent against a one-way (slower, the cars honk). */
const ARCADE_PROFILES = new Map();
function profileOf(S, cargo) {
  // As the realistic shift always had it: tap-to-go by bicycle or scooter, the line with the cargo bike's too.
  const p = S.kit.profile === 'scooter' ? 'scooter' : cargo && S.kit.profile === 'cargo' ? 'cargo' : 'bike';
  if (!S.arcade || p === 'scooter') return p;
  if (!ARCADE_PROFILES.has(p)) ARCADE_PROFILES.set(p, { ...PROFILES[p], wrongWay: 0.55 });
  return ARCADE_PROFILES.get(p);
}

// ---- Riding's consequences -----------------------------------------------------------------------

function handleRide(S, ev, st, sun, rain) {
  const { ctx, rider: r } = S; const { t, net, city } = ctx;
  const real = performance.now() / 1000;
  const once = (key, gap = 30) => { const l = S.seenEdgeWarn.get(key) || 0; if (real - l < gap) return false; S.seenEdgeWarn.set(key, real); return true; };
  for (const e of ev) {
    if (S.feat?.rideEvent(e)) continue;
    switch (e.type) {
      case 'red': {
        const p = sun.light < 0.35 ? 0.1 : 0.2;
        if (Math.random() < p) { net.send('spend', { item: 'fine-red' }); play('fine'); S.note(t('note.fine_red', { amount: price(S, 'fine-red') }), 'warn', t('note.fine_head')); }
        else if (once('red', 8)) S.note(t('note.red'), 'warn');
        break;
      }
      case 'nolights':
        if (Math.random() < 0.08) { net.send('spend', { item: 'fine-lights' }); play('fine'); S.note(t('note.fine_lights', { amount: price(S, 'fine-lights') }), 'warn', t('note.fine_head')); }
        else if (once('lights', 60)) S.note(t('note.no_lights'), 'warn');
        break;
      case 'ztl':
        if (!S.fined.ztl) { S.fined.ztl = true; net.send('spend', { item: 'fine-ztl' }); play('fine'); S.note(t('note.fine_ztl', { amount: price(S, 'fine-ztl') }), 'warn', t('note.fine_head')); }
        break;
      case 'wrongway': if (once('wrong', 25)) S.note(t('note.wrong_way'), 'warn'); break;
      case 'walk': if (r.parked) break; if (e.covered && rain > 0.3) { if (once('portico', 40)) S.note(t('note.portico_rain'), 'city'); } else if (once('walk', 40)) S.note(e.covered ? t('note.portico') : t('note.walk'), ''); break;
      case 'rough': if (once('rough', 60) && r.carry.size) S.note(t('note.cobbles'), ''); break;
      case 'puncture': play('fall'); S.note(t('note.puncture'), 'warn'); break;
      case 'chain': S.note(t('note.chain'), 'warn'); break;
      case 'fall': play('fall'); S.note(t(`note.fall_${['tram', 'car', 'bus', 'van', 'taxi'].includes(e.why) ? (e.why === 'tram' ? 'tram' : 'car') : 'other'}`), 'warn'); break;
      default: break;
    }
  }
  // Achievements of the street: porticoes in the rain (Bologna), the climb (Monterotondo).
  const edge = city.E[r.e];
  const moved = r.v * 0.016 * S.tl.speed;
  if (rain > 0.3 && edge.flags & F.COVERED) { S.coveredRainM += moved; if (S.coveredRainM > 300) S.ach('PORTICI'); }
  if (edge.grade * r.dir > 0.05 && r.v > 2 && !r.parked) { S.climbM += moved; if (S.climbM > 250) S.ach('SALITA'); }
  if (r.battery <= 0 && !S.deadTold) { S.deadTold = true; S.note(t('note.phone_dead'), 'warn'); }
  if (r.battery > 0) S.deadTold = false;
  if (r.energy < 15 && !S.hungry) { S.hungry = true; S.note(t('note.hungry'), 'warn'); } else if (r.energy > 30) S.hungry = false;
  if (r.water < 15 && !S.thirsty) { S.thirsty = true; S.note(t('note.thirsty', { fountain: city.b.fountainWord }), 'warn'); } else if (r.water > 30) S.thirsty = false;
}

const price = (S, id) => fmtMoney(S.ctx, servicePrice(S.ctx.W, id));
export function fmtMoney(ctx, x) {
  const cur = ctx.city.currency || '€';
  const s = (Math.round((x || 0) * 100) / 100).toFixed(2);
  return cur === '$' ? `$${s}` : `€${s.replace('.', ',')}`;
}

// ---- Events from the room --------------------------------------------------------------------------

function onEvent(S, e) {
  const { ctx, me } = S; const { t } = ctx;
  const d = e.data || {};
  if (e.type === 'claim' && e.from === me && /^order:/.test(d.res || '')) { play('accept'); if (!S.arcade) S.note(t('note.accepted'), ''); }
  if (e.type === 'leftover' && d.how === 'share' && d.to === me && e.from !== me) {
    if (S.rider) { S.rider.energy = Math.min(100, S.rider.energy + 30); }
    play('kind'); S.note(t('note.shared_with_you', { who: S.nameOf(e.from) }), 'city');
  }
  if (e.type === 'rider' && e.from !== me) S.note(t('note.rider_joined', { who: d.name || '' }), '');
  if (e.type === 'leave' && e.from !== me) S.note(t('note.rider_left', { who: S.nameOf(e.from) }), '');
  if (e.type === 'emote' && e.from !== me) { S.bubbles = S.bubbles || new Map(); S.bubbles.set(e.from, { text: String(d.text || '').slice(0, 24), until: performance.now() / 1000 + 4 }); }
  if (e.type === 'fp' && e.from !== me) S.fpOthers.set(`${d.k}|${e.from}`, d.fp);
}

// ---- Board news, the engine's messages ------------------------------------------------------------

function newOrders(S, st, real) {
  const { ctx, rider: r, me } = S;
  const R = riderOf(st, me); if (!R || r.battery <= 0) return;
  const open = st.orders.filter((o) => o.status === 'open');
  const fresh = open.filter((o) => !S.lastBoard.has(o.id));
  S.lastBoard = new Set(open.map((o) => o.id));
  const close = fresh.filter((o) => Math.hypot(ctx.city.pois[o.from].x - r.x, ctx.city.pois[o.from].y - r.y) < 1300);
  if (S.arcade) {
    // A round's board changes all the time: a chime for a hot order or a special one, no notes.
    const o = close.find((x) => x.special) || close.find((x) => x.hot);
    if (o && real - S.lastNewOrder > 4) { S.lastNewOrder = real; play(o.special ? 'special' : 'order'); if (o.special) { S.note(ctx.t(`special.${o.special}_note`), 'city', ctx.t(`special.${o.special}`)); S.feat?.fx.banner(ctx.t(`special.${o.special}`), 'special'); } }
  } else if (close.length && real - S.lastNewOrder > 7 && performance.now() - S.readyAt > 1500) {
    S.lastNewOrder = real;
    const o = close[0];
    play('order');
    S.note(`${ctx.t(`kind.${o.kind}`)} · ${fmtMoney(ctx, o.offer)} · ${placeName(ctx, ctx.city.pois[o.from])}`, '', ctx.t('note.new_order'));
  }
  // My orders now ready.
  for (const o of S.mine()) {
    if (o.status === 'taken' && st.t >= o.ready && !S.readyTold.has(o.id)) { S.readyTold.add(o.id); play('ready'); if (!S.arcade) S.note(ctx.t('note.ready', { place: placeName(ctx, ctx.city.pois[o.from]) }), ''); }
  }
}

export function placeName(ctx, poi) {
  const k = ctx.t(`place.${poi.kind}`);
  return poi.name ? `${k} · ${poi.name}` : k;
}

function messages(S, st) {
  const { ctx, me } = S; const { t } = ctx;
  for (const m of st.msgs) {
    const key = `${m.key}|${m.t}|${m.args?.id ?? ''}|${m.seat ?? ''}|${m.args?.n ?? ''}`;
    if (S.msgsSeen.has(key)) continue;
    S.msgsSeen.add(key);
    if (m.seat !== null && m.seat !== me && m.key !== 'msg.shared') continue;
    if (st.t - m.t > 120) continue;
    if (S.feat?.msg(m, st)) continue;
    if (S.arcade && m.key === 'msg.delivered') { S.ach('PRIMA_CONSEGNA'); continue; }
    if (S.arcade && m.key === 'msg.noshow') { play('noshow'); S.note(t('note.noshow'), 'warn', t('note.noshow_head')); S.ach('NO_SHOW'); continue; }
    if (m.key === 'msg.algo' && ctx.rules?.mode === 'arcade') continue;
    switch (m.key) {
      case 'msg.delivered': {
        play('coins');
        const tip = m.args.tip > 0 ? t('note.tip', { tip: fmtMoney(ctx, m.args.tip) }) : '';
        const late = m.args.late > 0 ? t('note.late_by', { min: Math.round(m.args.late) }) : '';
        S.note(`+${fmtMoney(ctx, m.args.pay)} ${tip} ${late}`.trim(), 'money', t('note.delivered'));
        const up = m.args.rating - m.args.was;
        if (Math.abs(up) > 0.004) setTimeout(() => S.note(t(up > 0 ? 'note.rating_up' : 'note.rating_down', { r: m.args.rating.toFixed(2).replace('.', ',') }), ''), 900);
        S.ach('PRIMA_CONSEGNA');
        break;
      }
      case 'msg.noshow': play('noshow'); S.note(t('note.noshow'), 'warn', t('note.noshow_head')); S.ach('NO_SHOW'); break;
      case 'msg.taken_already': S.note(t('note.taken_already'), 'warn'); break;
      case 'msg.shared': if (m.args.from === me) { S.note(t('note.you_shared', { who: S.nameOf(m.args.to) }), 'city'); } break;
      case 'msg.gift': break;
      case 'msg.bonus': play('coins'); S.note(t('note.bonus', { n: fmtMoney(ctx, m.args.n) }), 'money'); break;
      case 'msg.rain_starts': break;
      default:
        if (ctx.t.has(m.key)) S.note(t(m.key, { ...m.args, arg: m.args?.arg }), m.key === 'msg.algo' ? '' : 'city', m.key === 'msg.algo' ? t('note.algo_head') : null);
    }
  }
}

function fingerprints(S) {
  const { tl, ctx } = S;
  if (!ctx.net.online || !tl.st) return;
  const k = tl.done;
  if (k > 0 && k % 30 === 0 && S.fpSent !== k) { S.fpSent = k; S.fpMine = S.fpMine || new Map(); const fp = tl.fingerprint(); S.fpMine.set(k, fp); ctx.net.send('fp', { k, fp }); }
  for (const [key, fp] of S.fpOthers) {
    const k2 = Number(key.split('|')[0]);
    const mineFp = S.fpMine?.get(k2);
    if (mineFp && mineFp !== fp) { S.mismatch++; console.warn('Rider: the shift differs from another browser\'s at slot', k2); }
    if (mineFp) S.fpOthers.delete(key);
  }
}

// ---- The route, the markers ---------------------------------------------------------------------------

function target(S, st) {
  const { ctx } = S;
  if (S.auto) return { at: S.auto, kind: 'auto' };
  // On foot, once the order's errand is done: back to the bicycle.
  const p = S.rider?.parked;
  if (p && S.footGoal === 'bike') return { at: { e: p.e, d: p.s, x: p.x, y: p.y }, kind: 'bike' };
  const m = S.mine();
  if (!m.length) {
    // A round: nothing in hand, the way to the best order on the board (the hot pick, near).
    if (!S.arcade || !S.rider) return null;
    const best = S.boardOrders().find((o) => Math.hypot(ctx.city.pois[o.from].x - S.rider.x, ctx.city.pois[o.from].y - S.rider.y) < 700);
    return best ? { at: ctx.city.pois[best.from].at, kind: 'open', o: best } : null;
  }
  let o = m.find((x) => x.id === S.nav);
  if (!o) { o = m.find((x) => x.status === 'picked') || m[0]; S.nav = o.id; }
  return o.status === 'picked' ? { at: ctx.city.addrs[o.to].at, kind: 'drop', o } : { at: ctx.city.pois[o.from].at, kind: 'pickup', o };
}

function navLine(S, st) {
  const { ctx, rider: r } = S;
  const tg = target(S, st);
  if (!tg) { S.routeCache = null; return null; }
  const now = performance.now();
  const key = `${tg.at.e}|${Math.round(tg.at.d)}|${r.parked ? 'foot' : 'ride'}`;
  const c = S.routeCache;
  if (!c || c.key !== key || now - c.at > 900 || (c.e !== r.e && now - c.at > 250)) {
    const prof = r.parked ? 'walk' : profileOf(S, true);
    const rt = route(ctx.city, { e: r.e, d: r.s }, tg.at, prof, { dir: r.dir }) || route(ctx.city, { e: r.e, d: r.s }, tg.at, 'walk');
    S.routeCache = { key, at: now, e: r.e, line: rt ? routeLine(ctx.city, rt) : null, length: rt ? rt.length : null };
  }
  let line = S.routeCache.line;
  if (!line) return null;
  // Start the line at the rider.
  line = [[r.x, r.y], ...line.slice(1)];
  // Without a phone mount, the app shows only the next stretch (you glance at it).
  if (!S.kit.gear.has('mount')) {
    const out = [line[0]]; let acc = 0;
    for (let i = 1; i < line.length && acc < 160; i++) { acc += Math.hypot(line[i][0] - line[i - 1][0], line[i][1] - line[i - 1][1]); out.push(line[i]); }
    line = out;
  }
  return line;
}

function markersNow(S, st, real) {
  const { ctx, rider: r } = S; const { city, t } = ctx;
  const out = [];
  const R = riderOf(st, S.me);
  for (const o of S.mine()) {
    const poi = city.pois[o.from]; const door = city.addrs[o.to];
    const navOn = o.id === S.nav;
    if (o.status === 'taken') out.push({ x: poi.at.x, y: poi.at.y, pin: true, glyph: ctx.G.kinds.find((k) => k.id === o.kind)?.glyph || 'bag', color: kindColour(poi.kind), label: navOn ? placeName(ctx, poi) : null, pulse: navOn, big: navOn });
    else out.push({ x: door.at.x, y: door.at.y, pin: true, glyph: 'house', color: '#2a7de1', label: navOn ? address(ctx, door) : null, pulse: navOn, big: navOn });
  }
  // A round's board: the features draw it (points, the hot pick); else small dots at the kitchens.
  if (S.feat) S.feat.markers(st, out, real);
  if (r.battery > 0 && !S.arcade) for (const o of st.orders) {
    if (o.status !== 'open') continue;
    const poi = city.pois[o.from];
    if (Math.abs(poi.x - r.x) > 400 || Math.abs(poi.y - r.y) > 400) continue;
    out.push({ x: poi.at.x, y: poi.at.y, glyph: 'star', color: kindColour(poi.kind), label: view0Zoom(S) > 2 ? fmtMoney(ctx, o.offer) : null });
  }
  // What the body and the bicycle may need (the simple body has power-ups instead).
  if (S.feat?.f.simpleBody) return out;
  const thirsty = r.water < 70;
  for (const f of city.fountains) if (Math.abs(f.x - r.x) < (thirsty ? 600 : 160) && Math.abs(f.y - r.y) < (thirsty ? 600 : 160)) out.push({ x: f.x, y: f.y, glyph: 'drop', color: f.local ? '#1f7fb8' : '#49a6d8' });
  const broken = r.flat || r.cond < 40;
  for (const b of city.bikeShops) if (Math.abs(b.x - r.x) < (broken ? 1200 : 200) && Math.abs(b.y - r.y) < (broken ? 1200 : 200)) out.push({ x: b.x, y: b.y, glyph: 'wrench', color: '#6c5a45', label: broken ? t('ui.bike_shop') : null });
  if (r.battery < 35) for (const p of city.pois) if ((p.kind === 'cafe' || p.kind === 'bar') && Math.abs(p.x - r.x) < 300 && Math.abs(p.y - r.y) < 300) out.push({ x: p.x, y: p.y, glyph: 'cup', color: '#7a4f30' });
  if (S.auto) out.push({ x: S.auto.x, y: S.auto.y, glyph: 'star', color: '#18a999', pulse: true });
  if (r.parked) out.push({ x: r.parked.x, y: r.parked.y, pin: true, glyph: 'bike', color: '#f2b632', label: S.footGoal === 'bike' ? t('ui.your_bike') : null, pulse: S.footGoal === 'bike', big: S.footGoal === 'bike' });
  void R;
  return out;
}
const view0Zoom = (S) => S.view.cam.z;

export function address(ctx, door) {
  return door.num ? `${door.street} ${door.num}` : `${door.street} (${ctx.t('ui.no_number')})`;
}

// ---- Publishing my position ---------------------------------------------------------------------------

function publish(S, st, real, sun) {
  const { rider: r, ctx } = S;
  if (real - S.lastPub > 0.12) {
    S.lastPub = real;
    const f = (r.walking ? 1 : 0) | (r.carry.size ? 2 : 0) | (sun.light < 0.4 && S.kit.gear.has('lights') ? 4 : 0) | (r.fallen > 0 ? 8 : 0) | (S.kit.profile === 'scooter' ? 16 : 0) | (S.kit.profile === 'cargo' ? 32 : 0) | (r.parked ? 64 : 0);
    ctx.net.publish({ x: Math.round(r.x * 10) / 10, y: Math.round(r.y * 10) / 10, h: Math.round(Math.atan2(r.hy, r.hx) * 100) / 100, v: Math.round(r.v * 10) / 10, f });
  }
  if (real - S.lastSub > 2) { S.lastSub = real; ctx.net.subscribe({ x: Math.round(r.x), y: Math.round(r.y), r: 650 }); }
}

// ---- The HUD and the phone ------------------------------------------------------------------------------

function hud(S, st, clock, sun, rain, overview) {
  const { ctx, rider: r, me } = S; const { t, city } = ctx;
  const R = riderOf(st, me);
  const hh = Math.floor(clock / 3600) % 24; const mm = Math.floor(clock / 60) % 60;
  $('#h-clock').textContent = `${String(hh).padStart(2, '0')}:${String(mm).padStart(2, '0')}`;
  const sp = $('#h-speed'); sp.hidden = false; sp.textContent = fmtSpeed(S.tl.speed, ctx.lang); sp.title = t('ui.speed');
  const left = Math.max(0, Math.round((st.end - clock) / 60));
  $('#h-weather').textContent = `${rain > 0.3 ? t('ui.rain') : sun.light < 0.35 ? t('ui.night') : t('ui.clear')} · ${t('ui.left', { min: left })}`;
  if (R) {
    const m = money(R);
    $('#h-money').textContent = fmtMoney(ctx, m.net);
    $('#h-rating').textContent = `★ ${R.rating.toFixed(2).replace('.', ',')}${R.stima ? ` · ${t('ui.stima')} ${R.stima}` : ''}`;
  }
  const setM = (id, v) => { const el = $(id); el.textContent = Math.round(v); el.parentElement.parentElement.classList.toggle('low', v < 20); };
  setM('#m-energy', r.energy); setM('#m-water', r.water); setM('#m-battery', r.battery); setM('#m-bike', r.cond);
  $('#ph-battery').textContent = `${Math.round(r.battery)}%${S.kit.profile === 'ebike' ? ` · ⚡${Math.round(r.ebat)}%` : ''}`;
  $('#phone').classList.toggle('dead', r.battery <= 0);
  // The street I am on.
  const e = city.E[r.e];
  const flags = [];
  if (r.wrong) flags.push(`<em>${t('ui.wrong_way')}</em>`);
  if (r.walking) flags.push(t(r.covered ? 'ui.portico' : 'ui.on_foot'));
  if (e.rough) flags.push(t('ui.cobbles'));
  if (e.flags & F.TRAM) flags.push(t('ui.tram'));
  if (r.flat) flags.push(`<em>${t('ui.flat')}</em>`);
  if (S.kit.profile === 'scooter' && e.flags & F.ZTL) flags.push(`<em>ZTL</em>`);
  $('#street').innerHTML = `${esc(e.name || t(`cls.${city.classes[e.cls]}`))}${flags.length ? ` · ${flags.join(' · ')}` : ''}`;
  // The minimap.
  const mc = $('#minimap');
  if (overview && mc) {
    const dpr = devicePixelRatio || 1; const W = mc.clientWidth * dpr; const H = mc.clientHeight * dpr;
    if (mc.width !== W) { mc.width = W; mc.height = H; }
    const g = mc.getContext('2d');
    const { canvas: oc, x0, y1, sc } = overview;
    const k = W / oc.width;
    g.drawImage(oc, 0, 0, W, oc.height * k);
    const P = (x, y) => [(x - x0) * sc * k, (y1 - y) * sc * k];
    for (const o of S.mine()) { const p = o.status === 'picked' ? city.addrs[o.to] : city.pois[o.from]; const [X, Y] = P(p.x, p.y); g.fillStyle = o.status === 'picked' ? '#2a7de1' : '#e05a3a'; g.beginPath(); g.arc(X, Y, 3.5 * dpr, 0, 7); g.fill(); }
    for (const o of ctx.net.others()) { const [X, Y] = P(o.x, o.y); g.fillStyle = o.color || '#fff'; g.beginPath(); g.arc(X, Y, 2.5 * dpr, 0, 7); g.fill(); }
    const [X, Y] = P(r.x, r.y); g.fillStyle = '#fff'; g.beginPath(); g.arc(X, Y, 4 * dpr, 0, 7); g.fill(); g.fillStyle = ctx.career.color; g.beginPath(); g.arc(X, Y, 2.6 * dpr, 0, 7); g.fill();
    // The view's frame.
    const [ax, ay] = P(...S.view.toWorld(0, 0)); const [bx, by] = P(...S.view.toWorld(S.view.W / S.view.dpr, S.view.H / S.view.dpr));
    g.strokeStyle = 'rgba(255,255,255,0.8)'; g.lineWidth = dpr; g.strokeRect(ax, ay, bx - ax, by - ay);
  }
  phone(S, st, R);
  S.feat?.hud(st);
}

const esc = (s) => String(s).replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function phone(S, st, R) {
  const { ctx, rider: r } = S; const { t, city } = ctx;
  const body = $('#ph-body');
  const open = st.orders.filter((o) => o.status === 'open');
  const mine = S.mine();
  $('#n-board').textContent = open.length; $('#n-mine').textContent = mine.length; $('#n-food').textContent = R ? R.leftovers.length : 0;
  const sig = JSON.stringify([S.tab, open.map((o) => [o.id, R && visible(ctx.W, st, R, o, st.t + 1) ? 1 : 0]), mine.map((o) => [o.id, o.status, S.nav]), R?.leftovers, Math.round(r.x / 25), Math.round(r.y / 25), Math.floor(st.t / (S.arcade ? ctx.G.time.scale : 60)), Math.round((r.carry.size ? [...r.carry.values()][0].q : 0) / 5), r.battery <= 0]);
  if (sig === S.phoneSig) return;
  S.phoneSig = sig;
  body.replaceChildren();
  const card = (o, extra) => {
    const poi = city.pois[o.from]; const door = city.addrs[o.to];
    const d = document.createElement('div'); d.className = `order ${extra.cls || ''}`;
    const g = document.createElement('i'); g.className = 'g'; g.style.background = kindColour(poi.kind); d.append(g);
    const tt = document.createElement('div'); tt.className = 't'; tt.textContent = t(`kind.${o.kind}`); d.append(tt);
    const p = document.createElement('div'); p.className = 'p'; p.textContent = S.arcade ? `${o.special ? '★ ' : o.hot ? `${t('arc.hot_tag')} ` : ''}${o.pts} ${t('arc.pts')}` : fmtMoney(ctx, o.offer); d.append(p);
    if (S.arcade && (o.hot || o.special)) d.classList.add('hot');
    const s = document.createElement('div'); s.className = 's'; s.textContent = extra.sub; d.append(s);
    const b = document.createElement('div'); b.className = 'b'; for (const x of extra.buttons || []) b.append(x); d.append(b);
    if (extra.q !== undefined) { const q = document.createElement('div'); q.className = 'q'; const i = document.createElement('i'); i.style.width = `${Math.round(extra.q)}%`; i.style.background = extra.q > 75 ? '#59d48a' : extra.q > 50 ? '#ffc845' : '#ff6b4a'; q.append(i); d.append(q); }
    void door;
    return d;
  };
  const btn = (label, fn, cls = 'primary') => { const b = document.createElement('button'); b.className = cls; b.textContent = label; b.onclick = (ev) => { ev.stopPropagation(); fn(); }; return b; };
  const km = (m) => (m < 1000 ? `${Math.round(m / 10) * 10} m` : `${(m / 1000).toFixed(1).replace('.', ',')} km`);
  const mins = (s) => Math.max(0, Math.ceil(s / 60));
  if (r.battery <= 0) { body.append(Object.assign(document.createElement('p'), { className: 'ph-empty', textContent: t('ui.phone_dead') })); return; }
  if (S.tab === 'board') {
    if (!open.length) body.append(Object.assign(document.createElement('p'), { className: 'ph-empty', textContent: t('ui.board_empty') }));
    for (const o of S.boardOrders().slice(0, 12)) {
      const poi = city.pois[o.from];
      const dist = Math.hypot(poi.x - r.x, poi.y - r.y);
      const vis = R && visible(ctx.W, st, R, o, st.t + 1);
      const sub = S.arcade ? `${placeName(ctx, poi)} · ${km(dist)} · ${t('ui.trip')} ${km(o.km * 1000)} · ${o.special ? t(`special.${o.special}`) : o.ready > st.t ? t('arc.almost') : t('ui.ready_now')}`
        : `${placeName(ctx, poi)} · ${km(dist)} · ${t('ui.trip')} ${String(o.km).replace('.', ',')} km · ${o.ready > st.t ? t('ui.ready_in', { min: mins(o.ready - st.t) }) : t('ui.ready_now')}`;
      const fits = S.mine().reduce((a, x) => a + x.size, 0) + o.size <= S.kit.capacity;
      const buttons = [vis ? btn(fits ? t('ui.accept') : t('ui.full'), () => S.accept(o), fits ? 'primary' : '') : btn(t('ui.soon'), () => S.accept(o), '')];
      body.append(card(o, { sub, buttons }));
    }
  } else if (S.tab === 'mine') {
    if (!mine.length) body.append(Object.assign(document.createElement('p'), { className: 'ph-empty', textContent: t('ui.mine_empty') }));
    for (const o of mine) {
      const poi = city.pois[o.from]; const door = city.addrs[o.to];
      const c = r.carry.get(o.id);
      const secs = (x) => `${Math.max(0, Math.ceil(x / ctx.G.time.scale))} s`;
      const status = S.arcade ? (o.status === 'picked' ? `${t('ui.to')} ${address(ctx, door)} · ${o.special === 'birthday' ? t('arc.at_exact', { s: secs(o.exact - st.t) }) : t('arc.due', { s: secs(o.due - st.t) })}` : `${t('ui.from')} ${placeName(ctx, poi)} · ${o.ready > st.t ? t('arc.ready_in', { s: secs(o.ready - st.t) }) : t('ui.ready_now')}`)
        : o.status === 'picked' ? `${t('ui.to')} ${address(ctx, door)} · ${t('ui.due_in', { min: Math.round((o.due - st.t) / 60) })}` : `${t('ui.from')} ${placeName(ctx, poi)} · ${o.ready > st.t ? t('ui.ready_in', { min: mins(o.ready - st.t) }) : t('ui.ready_now')}`;
      const buttons = [btn(o.id === S.nav ? t('ui.navigating') : t('ui.navigate'), () => S.setNav(o.id), o.id === S.nav ? 'primary' : ''), btn(t('ui.drop'), () => { if (confirm(t('ui.drop_confirm'))) { ctx.net.send('drop', { order: o.id }); r.carry.delete(o.id); } }, 'small')];
      body.append(card(o, { sub: status, buttons, cls: `mine ${o.id === S.nav ? 'nav' : ''}`, q: c ? c.q : undefined }));
    }
  } else if (S.tab === 'food') {
    const left = R ? R.leftovers.map((id) => st.orders.find((o) => o.id === id)).filter(Boolean) : [];
    if (!left.length) body.append(Object.assign(document.createElement('p'), { className: 'ph-empty', textContent: t('ui.food_empty') }));
    for (const o of left) {
      const others = nearbyRiders(S, st, 40);
      const people = S.traffic.peds.some((p) => Math.hypot(p.x - r.x, p.y - r.y) < 14);
      const buttons = [
        btn(t('ui.eat'), () => leftover(S, o, 'eat'), 'primary'),
        ...others.slice(0, 2).map((x) => btn(t('ui.share_with', { who: x.name }), () => leftover(S, o, 'share', x.seat), '')),
        btn(people ? t('ui.give') : t('ui.give_noone'), () => (people ? leftover(S, o, 'gift') : S.note(t('note.nobody_near'), '')), ''),
      ];
      body.append(card(o, { sub: t('ui.leftover_sub', { place: placeName(ctx, city.pois[o.from]) }), buttons }));
    }
  } else {
    const rows = [...st.riders].map((x) => ({ x, m: money(x).net })).sort((a, b) => b.m - a.m);
    for (const { x, m } of rows) {
      const d = document.createElement('div'); d.className = `rider-row ${x.seat === S.me ? 'me' : ''}`;
      const name = x.bot && !x.human ? `${S.nameOf(x.seat)} · ${t('ui.computer')}` : x.name;
      d.innerHTML = `<span><i style="background:${esc(x.color)}"></i>${esc(name)}</span><span>${x.deliveries} · ★${x.rating.toFixed(2).replace('.', ',')} · <b style="color:var(--money)">${fmtMoney(ctx, m)}</b></span>`;
      body.append(d);
    }
  }
}

function nearbyRiders(S, st, R) {
  const { rider: r, ctx } = S;
  const out = [];
  for (const o of ctx.net.others()) if (Math.hypot(o.x - r.x, o.y - r.y) < R) out.push({ seat: o.id, name: S.nameOf(o.id) });
  for (const x of st.riders) {
    if (!x.bot || x.human) continue;
    const p = pointOn(ctx.city.E[x.bot.e], x.bot.d);
    if (Math.hypot(p.x - r.x, p.y - r.y) < R) out.push({ seat: x.seat, name: S.nameOf(x.seat) });
  }
  return out;
}

function leftover(S, o, how, to) {
  const { ctx, rider: r } = S; const { t } = ctx;
  ctx.net.send('leftover', { order: o.id, how, to: to ?? null });
  if (how === 'eat') { r.energy = Math.min(100, r.energy + 35); play('eat'); S.note(t(`eat.${o.kind}`, {}, o.id), '', t('note.eat_head')); S.ach('MANGIATO'); }
  if (how === 'share') { r.energy = Math.min(100, r.energy + 15); play('kind'); S.ach('CONDIVISO'); S.myBubble = { text: t('ui.bubble_share'), until: performance.now() / 1000 + 4 }; }
  if (how === 'gift') { play('kind'); S.note(t(`gift.${o.kind}`, {}, o.id), 'city', t('note.gift_head')); S.ach('GENTILEZZA'); }
}

// ---- What can be done here -----------------------------------------------------------------------------

function actions(S, st) {
  const { ctx, rider: r } = S; const { t, city, net } = ctx;
  const box = $('#actions');
  const list = [];
  const slow = r.v < 2.2 && r.fallen === 0;
  const R = riderOf(st, S.me);
  if (S.busy) {
    const left = Math.max(0, S.busy.until - performance.now());
    if (left <= 0) { const done = S.busy.done; S.busy = null; done(); } else list.push({ progress: `${S.busy.label} ${Math.ceil(left / 1000)}…` });
  } else if (R && slow) {
    if (S.feat) S.feat.actions(st, list);
    S.acted = S.acted || new Set();
    for (const o of S.mine()) {
      const poi = city.pois[o.from]; const door = city.addrs[o.to];
      if (o.status === 'taken' && near(r, poi.at, 24)) {
        const pick = () => { if (S.acted.has(`p${o.id}`)) return; S.acted.add(`p${o.id}`); net.send('pickup', { order: o.id }); r.carry.set(o.id, { kind: ctx.G.kinds.find((k) => k.id === o.kind), q: 100 }); play('accept'); S.routeCache = null; if (r.parked) S.footGoal = 'bike'; };
        if (st.t >= o.ready) list.push({ label: t('act.pickup', { kind: t(`kind.${o.kind}`) }), cls: 'primary', fn: pick, auto: S.feat?.autoAct('pickup') && near(r, poi.at, 16) });
        else if (S.arcade) list.push({ progress: `${t('arc.almost')} ${Math.ceil((o.ready - st.t) / ctx.G.time.scale)}…${o.almost ? ` ${t('arc.fresh_hint')}` : ''}` });
        else list.push({ label: t('act.wait', { min: Math.ceil((o.ready - st.t) / 60) }), fn: () => S.note(t('note.wait_kitchen'), '') });
      }
      if (o.status === 'picked' && near(r, door.at, 24)) {
        const early = S.feat?.tooEarly(o, st) || 0;
        if (early) { list.push({ progress: t('arc.too_early', { s: early }) }); continue; }
        const deliver = () => {
          if (S.acted.has(`d${o.id}`)) return; S.acted.add(`d${o.id}`);
          const q = r.carry.get(o.id)?.q ?? 90;
          const flags = S.feat ? S.feat.deliverFlags(o) : {};
          const send = () => { net.send('deliver', { order: o.id, q: Math.round(q), ...(S.arcade ? flags : {}) }); r.carry.delete(o.id); S.routeCache = null; if (S.nav === o.id) S.nav = null; if (r.parked) handDelivered(S); };
          if (o.noShow) { play('bell'); S.busy = { label: t('act.ringing'), until: S.until(S.arcade ? 1500 : 6000), done: send }; } else send();
        };
        list.push({ label: t('act.deliver', { addr: address(ctx, door) }), cls: 'primary', fn: deliver, auto: S.feat?.autoAct('deliver') && near(r, door.at, 14) });
      }
    }
    for (const f of city.fountains) if (near(r, f, 14) && r.water < 98) list.push({ label: t(f.local ? 'act.drink_local' : 'act.drink', { name: f.local ? localWater(ctx) : city.b.fountainWord }), fn: () => {
      S.busy = { label: t('act.drinking'), until: S.until(2500), done: () => { r.water = 100; r.energy = Math.min(100, r.energy + 3); play('water'); net.send('spend', { item: 'water' }); if (f.local && localAch(ctx)) S.ach(localAch(ctx)); } };
    } });
    const cafe = city.pois.find((p) => (p.kind === 'cafe' || p.kind === 'bar') && near(r, p, 20));
    if (cafe && (r.battery < 70 || r.energy < 60 || (S.kit.profile === 'ebike' && r.ebat < 60))) {
      list.push({ label: t('act.coffee', { amount: price(S, 'coffee') }), fn: () => { S.busy = { label: t('act.charging'), until: S.until(5000), done: () => { r.battery = Math.min(100, r.battery + 35); r.energy = Math.min(100, r.energy + 6); net.send('spend', { item: 'coffee' }); if (S.kit.profile === 'ebike') r.ebat = Math.min(100, r.ebat + 50); } }; } });
    }
    // A bottle of water from a café or a shop, where there is no fountain near.
    const shopW = r.water < 80 && !city.fountains.some((f) => near(r, f, 300)) && city.pois.find((p) => ['cafe', 'bar', 'supermarket', 'convenience'].includes(p.kind) && near(r, p, 20));
    if (shopW) list.push({ label: t('act.bottle', { amount: price(S, 'bottle') }), fn: () => { S.busy = { label: t('act.drinking'), until: S.until(2000), done: () => { r.water = 100; play('water'); net.send('spend', { item: 'bottle' }); } }; } });
    const snack = city.pois.find((p) => ['bakery', 'pastry', 'sandwich', 'fast_food', 'pizzeria', 'kebab'].includes(p.kind) && near(r, p, 18));
    if (snack && r.energy < 70) list.push({ label: t('act.snack', { amount: price(S, 'snack') }), fn: () => { S.busy = { label: t('act.eating'), until: S.until(3500), done: () => { r.energy = Math.min(100, r.energy + 28); play('eat'); net.send('spend', { item: 'snack' }); } }; } });
    const shop = city.bikeShops.find((b) => near(r, b, 22));
    if (shop) {
      if (r.flat) list.push({ label: shop.shop ? t('act.fix_puncture', { amount: price(S, 'puncture') }) : t('act.fix_station'), cls: 'primary', fn: () => { S.busy = { label: t('act.repairing'), until: S.until(5000), done: () => { r.flat = false; if (shop.shop) net.send('spend', { item: 'puncture' }); S.note(t('note.fixed'), ''); } }; } });
      if (shop.shop && r.cond < 80) list.push({ label: t('act.tuneup', { amount: price(S, 'tuneup') }), fn: () => { S.busy = { label: t('act.repairing'), until: S.until(6000), done: () => { r.cond = 100; net.send('spend', { item: 'tuneup' }); } }; } });
    }
  }
  // By hand: the app suggests walking when it is sooner; back by the bicycle, unlock it.
  if (R && !S.busy) {
    const h = handOffer(S, st);
    if (h) {
      const m = (x) => Math.max(1, Math.ceil(x / 60));
      const ride = Number.isFinite(h.res.ride.there) ? t('act.by_hand_ride', { min: m(h.res.ride.there) }) : t('act.by_hand_noway');
      list.push({ label: t(h.tg.kind === 'drop' ? 'act.by_hand' : 'act.by_hand_pickup', { walk: m(h.res.walk.there), ride }), cls: 'primary', fn: () => goOnFoot(S) });
    }
    if (r.parked && slow && near(r, r.parked, 12)) list.push({ label: t('act.unlock'), cls: S.footGoal === 'bike' ? 'primary' : '', fn: () => {
      S.busy = { label: t('act.unlocking'), until: S.until(HAND.unlock / ctx.G.time.scale * 1000), done: () => { if (unpark(r, 15)) { S.footGoal = null; S.routeCache = null; S.autoRoute = null; play('accept'); } } };
    } });
  }
  // No bicycle shop near (small towns): a mechanic comes by, at a price.
  if (r.flat && !S.busy && slow && !city.bikeShops.some((b) => near(r, b, 1500))) list.push({ label: t('act.mechanic', { amount: price(S, 'mechanic') }), fn: () => { S.busy = { label: t('act.mechanic_wait'), until: S.until(12000), done: () => { r.flat = false; net.send('spend', { item: 'mechanic' }); S.note(t('note.fixed'), ''); } }; } });
  if (r.flat && (ctx.career.stock?.patch || 0) > 0 && !S.busy) list.push({ label: t('act.patch', { n: ctx.career.stock.patch }), fn: () => { ctx.career.stock.patch--; S.busy = { label: t('act.repairing'), until: S.until(8000), done: () => { r.flat = false; S.note(t('note.fixed'), ''); } }; } });
  if (S.kit.gear.has('powerbank') && !S.powerbankUsed && r.battery < 35 && !S.busy) list.push({ label: t('act.powerbank'), fn: () => { S.powerbankUsed = true; r.battery = Math.min(100, r.battery + 45); } });
  if (r.deadEnd === 'end' && !S.busy) list.push({ label: t('act.turn_back'), fn: () => { r.dir = -r.dir; r.deadEnd = false; } });
  // A round: picking up and delivering happen by stopping there (the button stays for clarity).
  const auto = list.find((x) => x.auto && x.fn);
  if (auto) { if (auto.key) S.feat?.told.add(auto.key); auto.fn(); }
  const sig = JSON.stringify(list.map((x) => x.label || x.progress));
  if (sig === S.actSig) { S.actFns = list; return; }
  S.actSig = sig; S.actFns = list;
  box.replaceChildren();
  list.slice(0, 4).forEach((x, i) => {
    if (x.progress) { const d = document.createElement('div'); d.className = 'progress'; d.textContent = x.progress; box.append(d); return; }
    const b = document.createElement('button'); b.className = x.cls || ''; b.textContent = x.label;
    b.onclick = () => { const f = S.actFns[i]; if (f && f.fn) f.fn(); S.actSig = null; };
    box.append(b);
  });
}

// ---- By hand -------------------------------------------------------------------------------------

const vehicle = (S) => ({ scooter: 'scooter', cargo: 'cargo', ebike: 'ebike' }[S.kit.profile] || 'bike');

/** The app's suggestion to walk to the current kitchen or door, when OpenRider's byHand() says it is worth it (else null). */
function handOffer(S, st) {
  const { ctx, rider: r } = S;
  if (!r || r.parked || r.battery <= 0 || S.auto || r.fallen > 0) return null;
  const tg = target(S, st);
  if (!tg || (tg.kind !== 'drop' && tg.kind !== 'pickup')) return null;
  const dist = Math.hypot(tg.at.x - r.x, tg.at.y - r.y);
  if (dist < 30 || dist > HAND.reach) return null;
  const key = `${tg.o.id}|${tg.kind}|${r.e}|${r.dir}`;
  const now = performance.now();
  if (!S.hand || S.hand.key !== key || now - S.hand.at > 2500) {
    S.hand = { key, at: now, tg, res: byHand(ctx.city, { e: r.e, d: r.s }, tg.at, vehicle(S), { scale: ctx.G.time.scale, dir: r.dir }) };
    if (S.hand.res?.better && !S.handTold?.has(`${tg.o.id}|${tg.kind}`)) {
      (S.handTold = S.handTold || new Set()).add(`${tg.o.id}|${tg.kind}`);
      S.note(ctx.t('note.by_hand'), '');
    }
  }
  return S.hand.res?.better ? S.hand : null;
}

/** Locks the bicycle here and goes on foot, with the bag, to the kitchen or the door. */
function goOnFoot(S) {
  const { ctx, rider: r } = S;
  S.busy = { label: ctx.t('act.locking'), until: S.until(HAND.lock / ctx.G.time.scale * 1000), done: () => {
    park(r); S.footGoal = 'order'; S.routeCache = null; S.autoRoute = null; S.hand = null; play('accept');
  } };
}

/** A delivery by hand: counted for the career's "last mile on foot". */
function handDelivered(S) {
  const c = S.ctx.career;
  S.footGoal = 'bike';
  S.byHand = (S.byHand || 0) + 1;
  c.byHand = (c.byHand || 0) + 1;
  if (c.byHand >= 10) S.ach('ULTIMO_MIGLIO');
}

function localWater(ctx) { return ctx.t(`water.${ctx.city.id}`, {}, 0) === `water.${ctx.city.id}` ? ctx.city.b.fountainWord : ctx.t(`water.${ctx.city.id}`); }
function localAch(ctx) { return { roma: 'NASONE', milano: 'VEDOVELLA', isola: 'VEDOVELLA', 'quarto-oggiaro': 'VEDOVELLA', rogoredo: 'VEDOVELLA', paris: 'WALLACE' }[ctx.city.id] || null; }

function mulberry(a) { return () => { a = (a + 0x6d2b79f5) >>> 0; let t2 = a; t2 = Math.imul(t2 ^ (t2 >>> 15), t2 | 1); t2 ^= t2 + Math.imul(t2 ^ (t2 >>> 7), t2 | 61); return ((t2 ^ (t2 >>> 14)) >>> 0) / 4294967296; }; }
