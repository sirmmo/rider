// The timeline: how a shift's shared state follows a clock and a stream of ordered events, the
// same in every browser.
//
// Online, the events come from a realtime room (Lilienstern's /rt rooms: every event has the
// room's sequence number `seq` and the server's time `ts`); solo, from a local clock that numbers
// them the same way. The shift starts at the host's `start` event (its ts is T0). Time is cut in
// slots of one step (G.time.step game seconds = stepMs of real time). The canonical order is:
//
//   for each slot k: the events whose ts falls in it (ts - T0 in [k, k+1) steps), in seq order;
//                    then step()
//
// so the state depends only on the events and their times, never on when a browser heard them.
// A slot is played once its time (plus `lag`, for the network) has passed. An event that arrives
// for a slot already played (a slow line) rolls the shift back to the last checkpoint before it
// and plays it again. view() shows the state with the open slot's events applied too, so a rider
// sees an order taken or a delivery paid at once.
//
// The game speed: the start event's `speed` (1 when it has none) multiplies G.time.scale for the
// whole shift: at 2, a real second is twice the game seconds and a step half the real time. The
// shift itself (orders, pay, promises, the computer riders' ride per step) lives in game time and
// never sees it, so a run whose events fall at the same game times ends in the same state at any
// speed. It is fixed at the start: the mapping from the room's clock to game time hangs on it.
//
// Events the shift understands (type: data):
//   start {seed, day, bots, date, city, speed}   the host starts the shift (riders join with `rider`)
//   rider {name, color, rating, stima}    a person's rider enters the shift (or comes back)
//   claim {res: "order:<id>"}            the room's first-come-wins claim: this rider accepts the order
//   pickup {order}  deliver {order, q}  drop {order}  leftover {order, how, to}  spend {item}
//   leave                                 the person has gone: a computer rider takes over
//   join {back: true}                     the person is back
// In an arcade round (the start's `rules`, see arcade.js) also:
//   here {x, y}                           where my rider is now (orders pop up near it)
//   style {drift, hop, slip, shortcut, amber, pts}   what my riding earned since the last one
//   claim {res: "steal:<id>:<n>"}         I rode through a rival: the order is mine (the n-th steal)
//   relay {order, to}                     I hand the order I carry to a teammate
//   deliver {order, q, perfect, hand}     a perfect stop at the door; delivered on foot
// (a realistic shift ignores them, so its state never changes because of them).
// Anything else (chat, emotes, fingerprints) is left to the game.
import { newShift, step, apply, fingerprint } from './shift.js';

const clone = (x) => JSON.parse(JSON.stringify(x));

/** The most a shift may be sped up. */
export const MAX_SPEED = 8;
/** A game speed: a positive number up to MAX_SPEED; anything else (none, a typo, an old save) is 1. */
export function gameSpeed(x) {
  const n = Number(x);
  return x !== null && x !== '' && Number.isFinite(n) && n > 0 && n <= MAX_SPEED ? n : 1;
}

/**
 * A timeline for a world W. opts: { stepMs (real ms a step at speed 1), lag (ms), every (slots
 * between checkpoints), day(id) -> day, speed (when the start event names none; 1) }.
 */
export function createTimeline(W, opts = {}) {
  // stepMs is a step's real time at speed 1. Room time since T0 is first turned into its speed-1
  // equivalent (times the speed), so at speed 1 the arithmetic is exactly what it always was, and
  // the same game time gives the same slot and the same `at` at any speed.
  const stepMs = opts.stepMs || (W.G.time.step / W.G.time.scale) * 1000;
  const tl = {
    W, stepMs, speed: gameSpeed(opts.speed), lag: opts.lag ?? 400, every: opts.every || 15,
    events: [], seen: new Set(), start: null, t0: null, settings: null,
    st: null, done: -1, applied: new Set(), checkpoints: [], rollbacks: 0, pending: [], viewCache: null,
  };
  /** Real ms a step, at this shift's speed. */
  tl.stepMs = stepMs / tl.speed;
  /** Game seconds a real second, at this shift's speed. */
  tl.scale = W.G.time.scale * tl.speed;
  const since = (ms) => (ms - tl.t0) * tl.speed;

  const slotOf = (e) => Math.max(0, Math.floor(since(e.ts) / stepMs));
  const atOf = (e) => since(e.ts) / 1000 * W.G.time.scale;

  const arcade = () => !!tl.st?.arcade;
  function commandOf(e) {
    const d = e.data || {};
    const at = atOf(e);
    switch (e.type) {
      case 'rider': return { op: 'rider', faction: e.from, name: d.name, color: d.color, rating: d.rating, stima: d.stima, team: d.team, at };
      case 'claim': {
        const m = /^order:(\d+)$/.exec(d.res || '');
        if (m) return { op: 'accept', faction: e.from, order: Number(m[1]), at };
        const s = arcade() && /^steal:(\d+):(\d+)$/.exec(d.res || '');
        return s ? { op: 'steal', faction: e.from, order: Number(s[1]), gen: Number(s[2]), at } : null;
      }
      case 'pickup': case 'drop': return { op: e.type, faction: e.from, order: d.order, q: d.q, at };
      case 'deliver': return arcade() ? { op: 'deliver', faction: e.from, order: d.order, q: d.q, perfect: d.perfect === true, hand: d.hand === true, at } : { op: e.type, faction: e.from, order: d.order, q: d.q, at };
      case 'here': return arcade() ? { op: 'here', faction: e.from, x: d.x, y: d.y, at } : null;
      case 'style': return arcade() ? { op: 'style', faction: e.from, drift: d.drift, hop: d.hop, slip: d.slip, shortcut: d.shortcut, amber: d.amber, pts: d.pts, at } : null;
      case 'relay': return arcade() ? { op: 'relay', faction: e.from, order: d.order, to: d.to, at } : null;
      case 'leftover': return { op: 'leftover', faction: e.from, order: d.order, how: d.how, to: d.to, at };
      case 'spend': return { op: 'spend', faction: e.from, item: d.item, at };
      case 'leave': return { op: 'release', faction: e.from, at };
      case 'join': return d.back ? { op: 'claim', faction: e.from, at } : null;
      default: return null;
    }
  }

  function begin(e) {
    tl.start = e; tl.t0 = e.ts; tl.settings = e.data;
    tl.speed = gameSpeed(e.data.speed ?? opts.speed);
    tl.stepMs = stepMs / tl.speed; tl.scale = W.G.time.scale * tl.speed;
    const day = opts.day ? opts.day(e.data.day) : e.data.day;
    tl.st = newShift(W, { seed: e.data.seed, day: e.data.rules?.mode === 'arcade' && e.data.end !== undefined && day ? { ...day, start: e.data.start ?? day.start, end: e.data.end } : day, bots: e.data.bots ?? 0, date: e.data.date, riders: [], rules: e.data.rules });
    tl.done = -1; tl.checkpoints = [{ k: -1, st: clone(tl.st) }];
  }

  /** The events of slot k, in seq order. */
  const slotEvents = (k) => tl.events.filter((e) => e.seq > tl.start.seq && slotOf(e) === k);

  function playSlot(k) {
    for (const e of slotEvents(k)) { const c = commandOf(e); if (c) apply(W, tl.st, c); }
    step(W, tl.st);
    tl.done = k;
    if ((k + 1) % tl.every === 0) { tl.checkpoints.push({ k, st: clone(tl.st) }); if (tl.checkpoints.length > 40) tl.checkpoints.splice(1, 1); }
  }

  function rollback(k) {
    // Back to the last checkpoint before slot k, then play again what was played.
    const upto = tl.done;
    let cp = tl.checkpoints[0];
    for (const c of tl.checkpoints) if (c.k < k && c.k >= cp.k) cp = c;
    tl.checkpoints = tl.checkpoints.filter((c) => c.k <= cp.k);
    tl.st = clone(cp.st); tl.done = cp.k;
    tl.rollbacks++;
    while (tl.done < upto && !tl.st.over) playSlot(tl.done + 1);
  }

  /** Adds an event (any order, duplicates ignored). */
  tl.add = (e) => {
    if (tl.seen.has(e.seq)) return;
    tl.seen.add(e.seq);
    let i = tl.events.length;
    while (i > 0 && tl.events[i - 1].seq > e.seq) i--;
    tl.events.splice(i, 0, e);
    tl.viewCache = null;
    if (e.type === 'start' && !tl.start) { begin(e); return; }
    if (!tl.start || e.seq < tl.start.seq) return;
    if (slotOf(e) <= tl.done) rollback(slotOf(e));
  };

  /** Plays the slots whose time has passed by server time `now` (ms). Returns how many. */
  tl.advance = (now) => {
    if (!tl.start || tl.st.over) return 0;
    const K = Math.floor((since(now) - tl.lag * tl.speed) / stepMs) - 1;
    let n = 0;
    while (tl.done < K && !tl.st.over && n < 2000) { playSlot(tl.done + 1); n++; }
    if (n) tl.viewCache = null;
    return n;
  };

  /** The state to show: the played slots plus the open slot's events. */
  tl.view = () => {
    if (!tl.st) return null;
    if (tl.viewCache) return tl.viewCache;
    const open = tl.events.filter((e) => tl.start && e.seq > tl.start.seq && slotOf(e) > tl.done);
    if (!open.length) { tl.viewCache = tl.st; return tl.st; }
    const v = clone(tl.st);
    for (const e of open) { const c = commandOf(e); if (c) apply(W, v, c); }
    tl.viewCache = v;
    return v;
  };

  /** The game time (seconds since the shift began) at server time `now`, for drawing between steps. */
  tl.time = (now) => (tl.t0 === null ? 0 : Math.max(0, since(now) / 1000 * W.G.time.scale));
  /** The share of the current step gone at `now` (0..1), for gliding the computer riders. */
  tl.frac = (now) => (tl.t0 === null ? 0 : Math.max(0, Math.min(1, ((since(now) - tl.lag * tl.speed) / stepMs) - (tl.done + 1))));
  tl.fingerprint = () => (tl.st ? fingerprint(tl.st) : null);
  return tl;
}

/**
 * A local room for solo play: numbers events and gives them times from a clock that can stop,
 * exactly as the realtime server would. send(type, data) -> the event; claim(res) first-come-wins.
 */
export function localRoom(opts = {}) {
  let seq = 0; let paused = false; let base = 0; let since = null;
  const realNow = opts.now || (() => Date.now());
  const claims = new Map();
  const listeners = [];
  const room = {
    you: opts.you ?? 1,
    now() { return paused || since === null ? base : base + (realNow() - since); },
    start() { since = realNow(); paused = false; },
    pause(p) { if (p && !paused) { base = room.now(); paused = true; } else if (!p && paused) { since = realNow(); paused = false; } },
    get paused() { return paused; },
    on(fn) { listeners.push(fn); },
    send(type, data = {}, from = room.you) { const e = { seq: ++seq, ts: Math.round(room.now()), from, type, data }; for (const f of listeners) f(e); return e; },
    claim(res, from = room.you) {
      if (claims.has(res)) return { ok: false, owner: claims.get(res) };
      claims.set(res, from); room.send('claim', { res }, from);
      return { ok: true, owner: from };
    },
  };
  return room;
}
