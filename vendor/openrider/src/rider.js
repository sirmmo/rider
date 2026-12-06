// A person's rider, ridden in their own browser: arcade physics ON the street graph. The bicycle
// is always on a street (an edge, a direction, metres along it) and somewhere across it (a
// lateral offset within the street's width, to keep right, to weave past a car, to hug the kerb
// riding the wrong way down a one-way street). Steering chooses the way at each junction: with
// the keys, left and right pick the next turn (and shift across the street); with the touch stick,
// the branch nearest the stick's direction; tap-to-go follows the app's route to the tapped place.
// Why on the graph and not free in 2D: the city's rules (one-ways and their bicycle exceptions,
// pedestrian streets where you walk, porticoes, cobbles, tram tracks, signals) are rules of the
// streets, and a bicycle on the graph always knows which street it is on; no getting stuck on a
// building's corner on a phone; and the other riders' positions are two numbers on a street.
//
// The rider's speed comes from the bicycle ([[item]] slot "bike": vmax, accel, climb...), the
// street (cycle lanes, cobbles, the climb from the elevation grid, walking where one must), the
// load, the rider's energy and water, a flat tyre, riding the wrong way. Its body and kit change
// as it rides: energy, water, the phone's battery, the e-bike's battery, getting wet in the rain
// (not under a portico, less in rain gear), the bicycle's wear. Things happen: a puncture, a
// dropped chain, a fall on tram rails (worse in the rain), a red light run. The food it carries
// loses quality with time (hot food cools, ice cream melts: an insulated bag helps), with shaking
// (cobbles, potholes, speed; soup and drinks mind it most) and with falls (flowers mind those).
//
// On foot (park(), unpark()): the bicycle locked where it stands (r.parked: where), the rider walks
// with the bag by the walk profile (route.js): steps, pedestrian streets, passages and porticoes,
// either way along one-ways, never a red light to run nor a tram rail to catch; heavy groceries
// slow the walk a little, soups and drinks shake less, the bicycle wears nothing. Back by the
// bicycle, unpark() rides on from its spot.
//
// Arcade riding (all off unless the world names it, so a realistic shift rides as it always has):
// world.feel scales the bicycle's acceleration, braking, moving across the street and the pace on
// foot (feel.walk: a rider jogging with the bicycle through a pedestrian street) and against a
// one-way (feel.wrong, 0.65 otherwise); world.boost
// (an espresso, a slipstream, a drift's kick) multiplies the top speed and the acceleration;
// world.skill.drift lets a committed turn at speed keep its pace (a `drift` event) instead of
// scrubbing it; world.skill.hop and input.hop lift the bicycle for a moment (r.air: over cobbles
// without shaking, over tram rails without catching a wheel, past a car's bumper: a `hop` event);
// world.amber reports amber lights run (`amber`); world.closed (a Set of edge ids: a market, the
// roadworks) is walked, unless hopped.
//
// None of this is in the shared state: it is the rider's own (the commands carry what matters:
// the delivery's quality). Random draws come from opts.random (Math.random by default).
import { F } from './city.js';
import { pointOn } from './bundle.js';
import { edgeSpeed, PROFILES } from './route.js';

export const BODY_DEFAULTS = {
  walk: 3.2, steps: 1.6, coast: 1.2, lateral: 2.6,
  energyMin: 0.18, energyKm: 3.2, waterMin: 0.4, waterKm: 1.4, batteryMin: 0.4, wetRate: 4, dryRate: 0.6, rainGear: 0.25,
  wearKm: 0.5, wearRough: 1.4, puncture: 1 / 4500, chain: 1 / 1800, rest: 0.18,
  shake: [0.03, 0.5, 1.2], heatMin: 0.6, insulation: 0.35, fall: 30, tramSlip: 0.12, tramSlipWet: 0.35,
  footKm: 0.6, footShake: 0.35, footLoad: 0.03,
};

/** A rider at {e, d} on the city's streets with a kit (economy.js kitOf) and a body. */
export function createRider(city, kit, at, opts = {}) {
  const body = { ...BODY_DEFAULTS, ...(opts.body || {}) };
  const r = {
    city, kit, body, random: opts.random || Math.random,
    e: at.e, s: at.d, dir: at.dir || 1, lat: 0, v: 0, x: 0, y: 0, hx: 1, hy: 0,
    energy: opts.energy ?? 100, water: opts.water ?? 100, battery: opts.battery ?? 85, ebat: opts.ebat ?? 100, wet: 0,
    cond: opts.cond ?? 90, flat: false, stop: 0, stopWhy: null, fallen: 0,
    carry: new Map(),             // order id -> { kind (game kind def), q }
    walking: false, wrong: false, covered: false, edgeKm: 0, odo: 0, standing: 0, deadEnd: false,
    lastEdge: -1, preTurn: 0, auto: null, fx: [], parked: null,
  };
  place(r);
  return r;
}

const SCOOTER = (r) => r.kit.bike?.profile === 'scooter';

/** May this rider's vehicle go along edge e in direction dir? (Bicycles may go the wrong way: they pay for it.) */
export function mayRide(r, e, dir) {
  if (r.parked) return edgeSpeed(PROFILES.walk, e, dir) > 0;
  if (SCOOTER(r)) return !(e.flags & (F.NOCAR | F.WALK)) && e.cls < 6 && !(e.flags & F.ONEWAY && dir < 0);
  if (e.flags & F.NOBIKE) return false;
  if (e.cls === 9 && r.kit.bike?.profile === 'cargo') return false;
  return true;
}

/** Leaving vertex v: the possible ways, each { e, dir, ux, uy } (unit vector of its first metres). */
export function exits(r, v, except = -1) {
  const out = [];
  for (const [eid, dir] of r.city.adj[v]) {
    const e = r.city.E[eid];
    if (eid === except && e.a !== e.b) continue;
    if (!mayRide(r, e, dir)) continue;
    const d0 = dir > 0 ? 0 : e.len; const d1 = dir > 0 ? Math.min(8, e.len) : Math.max(0, e.len - 8);
    const p = pointOn(e, d0); const q = pointOn(e, d1);
    const l = Math.hypot(q.x - p.x, q.y - p.y) || 1;
    out.push({ e: eid, dir, ux: (q.x - p.x) / l, uy: (q.y - p.y) / l });
  }
  return out;
}

/** Picks the way on at a junction. input: { stick: {x, y} | null, turn: -1 (left) | 0 | 1 (right), follow: [eid, dir] | null }. */
export function choose(r, outs, input) {
  if (!outs.length) return null;
  if (input.follow) { const f = outs.find((o) => o.e === input.follow[0] && o.dir === input.follow[1]); if (f) return f; }
  const hx = r.hx; const hy = r.hy;
  const ang = (o) => Math.atan2(hx * o.uy - hy * o.ux, hx * o.ux + hy * o.uy);   // + is a left turn
  if (input.stick && Math.hypot(input.stick.x, input.stick.y) > 0.25) {
    const m = Math.hypot(input.stick.x, input.stick.y);
    let best = null; let bc = 0.25;
    for (const o of outs) { const c = (o.ux * input.stick.x + o.uy * input.stick.y) / m; if (c > bc) { bc = c; best = o; } }
    return best;
  }
  const turn = input.turn || 0;
  const usable = outs.filter((o) => Math.abs(ang(o)) < 2.8);
  if (!usable.length) return null;
  if (turn > 0) { const rights = usable.filter((o) => ang(o) < -0.35); if (rights.length) return rights.reduce((a, b) => (ang(b) < ang(a) ? b : a)); }
  if (turn < 0) { const lefts = usable.filter((o) => ang(o) > 0.35); if (lefts.length) return lefts.reduce((a, b) => (ang(b) > ang(a) ? b : a)); }
  return usable.reduce((a, b) => (Math.abs(ang(b)) < Math.abs(ang(a)) ? b : a));
}

function place(r) {
  const e = r.city.E[r.e];
  const p = pointOn(e, r.s, r.lat, r.dir);
  r.x = p.x; r.y = p.y; r.hx = p.hx; r.hy = p.hy;
  r.walking = !!r.parked || (!SCOOTER(r) && !!(e.flags & F.WALK));
  r.covered = !!(e.flags & F.COVERED);
  r.wrong = SCOOTER(r) || r.parked ? false : !!(e.flags & F.BIKE_ONEWAY) && r.dir < 0;
}

/** Locks the bicycle where the rider stands and goes on foot. Returns the parked spot. */
export function park(r) {
  if (r.parked) return r.parked;
  r.parked = { e: r.e, s: r.s, dir: r.dir, lat: r.lat, x: r.x, y: r.y, hx: r.hx, hy: r.hy };
  r.v = 0; r.deadEnd = false; r.preTurn = 0;
  place(r);
  return r.parked;
}

/** Back on the bicycle: the rider at its spot, facing as it was left. False when it is further than `reach` metres. */
export function unpark(r, reach = 15) {
  const p = r.parked;
  if (!p) return true;
  if (Math.hypot(p.x - r.x, p.y - r.y) > reach) return false;
  r.e = p.e; r.s = p.s; r.dir = p.dir; r.lat = p.lat; r.v = 0; r.parked = null; r.lastEdge = -1;
  place(r);
  return true;
}

/** The speed the rider can hold here (m/s on the map). */
export function topSpeed(r, world = {}) {
  const e = r.city.E[r.e];
  const b = r.kit.bike || { vmax: 9, climb: 6 };
  const B = r.body;
  if (r.fallen > 0 || r.stop > 0) return 0;
  if (r.parked) {
    // On foot: the walk profile's pace, heavy bags slowing it a little.
    let heavy = 0; for (const c of r.carry.values()) heavy += (c.kind.heavy ? 1 : 0.15) * (c.kind.size || 1);
    return Math.max(0.5, edgeSpeed(PROFILES.walk, e, r.dir) * Math.max(0.75, 1 - B.footLoad * heavy)) * (world.feel?.walk || 1);
  }
  if (r.walking) return (e.cls === 9 ? B.steps : B.walk) * (world.feel?.walk || 1);
  let v = b.vmax;
  if (e.flags & F.CYCLE && !SCOOTER(r)) v *= 1.08;
  v *= (SCOOTER(r) ? [1, 0.9, 0.75] : [1, 0.85, 0.68])[e.rough];
  const g = e.grade * r.dir;
  const electric = b.profile === 'ebike' && r.ebat > 0;
  const climb = electric ? 1.5 : SCOOTER(r) ? 0.5 : b.climb ?? 6;
  if (g > 0) v *= Math.max(0.35, 1 - climb * g); else v *= Math.min(1.25, 1 - g * 1.5);
  if (b.profile === 'ebike' && r.ebat <= 0) v *= 0.8;   // a heavy bicycle without its motor
  if (r.flat) v *= 0.45;
  if (r.wrong) v *= world.feel?.wrong ?? 0.65;
  if (r.energy < 15) v *= 0.72; else if (r.energy < 30) v *= 0.9;
  if (r.water < 15) v *= 0.85;
  let load = 0; for (const c of r.carry.values()) load += (c.kind.heavy ? 3 : 0.5) * (c.kind.size || 1);
  if (!SCOOTER(r)) v *= Math.max(0.72, 1 - 0.012 * load / (b.profile === 'cargo' ? 3 : 1));
  if (world.rain > 0.3 && !r.covered) v *= 0.94;
  if (world.closed?.has(r.e) && !(r.air > 0)) v = Math.min(v, B.walk * (world.feel?.walk || 1));
  if (world.boost) v *= world.boost;
  return v;
}

/**
 * Moves the rider by dt real seconds. input: { throttle 0..1, brake, stick {x,y}|null, turn,
 * lateral -1..1, follow (the next [eid, dir] of a route) }. world: { scale (game seconds a real
 * second), rain 0..1, dark (bool), signal(e, d, dir) -> 'red'|'green', insulated }. Returns the
 * events of the move: [{ type, ... }].
 */
export function ride(r, dt, input, world = {}) {
  const ev = [];
  const B = r.body; const city = r.city;
  const scale = world.scale || 10;
  if (r.fallen > 0) { r.fallen = Math.max(0, r.fallen - dt); r.v = 0; }
  if (r.stop > 0) { r.stop = Math.max(0, r.stop - dt); r.v = 0; if (!r.stop) { ev.push({ type: 'fixed', what: r.stopWhy }); r.stopWhy = null; } }
  let e = city.E[r.e];
  // A hop: a moment in the air.
  if (r.air > 0) r.air = Math.max(0, r.air - dt);
  if (r.hopCd > 0) r.hopCd = Math.max(0, r.hopCd - dt);
  if (input.hop && world.skill?.hop && !r.parked && !r.walking && r.fallen === 0 && r.v > 2.5 && !(r.hopCd > 0)) { r.air = 0.45; r.hopCd = 0.9; ev.push({ type: 'hop', v: r.v }); }
  const feel = world.feel || null;
  // Throttle and brake, along the street.
  let throttle = input.throttle || 0;
  let brake = !!input.brake;
  if (input.stick) {
    const m = Math.hypot(input.stick.x, input.stick.y);
    const dot = m ? (input.stick.x * r.hx + input.stick.y * r.hy) / m : 0;
    // Clearly backwards: brake, then turn round; sideways: ride on to the next junction to turn there.
    if (m > 0.2 && dot < -0.8 && r.v < 1.5) { r.dir = -r.dir; place(r); ev.push({ type: 'uturn' }); }
    else if (m > 0.2 && dot < -0.6) brake = true;
    else throttle = Math.min(1, m * 1.25);
  }
  if (brake && r.v < 0.4 && input.uturn) { r.dir = -r.dir; place(r); ev.push({ type: 'uturn' }); brake = false; }
  const vmax = topSpeed(r, world) * (throttle > 0 ? Math.max(0.35, throttle) : 1);
  const b = r.kit.bike || { accel: 2.2, brake: 6 };
  if (brake) r.v = Math.max(0, r.v - (b.brake || 6) * (world.rain > 0.3 ? 0.7 : 1) * (feel ? feel.brake : 1) * dt);
  else if (throttle > 0 && r.v < vmax) r.v = Math.min(vmax, r.v + (b.accel || 2.2) * (r.walking ? 2 : 1) * (feel ? feel.accel : 1) * (world.boost || 1) * dt);
  else if (r.v > vmax) r.v = Math.max(vmax, r.v - Math.max(B.coast, 3) * dt);
  else if (throttle === 0) r.v = Math.max(0, r.v - B.coast * dt);
  // Across the street: keep right, or where the keys say.
  const halfW = Math.max(0.6, e.width / 2 - 0.6);
  const keep = r.walking ? 0 : Math.min(halfW, e.width * 0.24);
  const lt = input.lateral ? Math.sign(input.lateral) * halfW : keep;
  const dl = lt - r.lat; const step = B.lateral * dt * (input.lateral ? 1 : 0.5) * (feel ? feel.lateral : 1);
  const before = r.lat;
  r.lat += Math.abs(dl) < step ? dl : Math.sign(dl) * step;
  r.lat = Math.max(-halfW, Math.min(halfW, r.lat));
  if (input.turn) r.preTurn = input.turn;
  // Along the street, through the junctions.
  let move = r.v * dt;
  const s0 = r.s; const e0 = r.e;
  let guard = 0;
  while (move > 0 && guard++ < 8) {
    const end = r.dir > 0 ? e.len : 0;
    const room = Math.abs(end - r.s);
    if (move <= room) { r.s += r.dir * move; move = 0; break; }
    r.s = end; move -= room;
    const v = r.dir > 0 ? e.b : e.a;
    const outs = exits(r, v, r.e);
    const pick = choose(r, outs, { stick: input.stick, turn: r.preTurn || input.turn, follow: input.follow });
    if (!pick) { r.v = 0; r.deadEnd = outs.length === 0 ? 'end' : 'choose'; move = 0; break; }
    r.deadEnd = false;
    const turnAng = Math.abs(Math.atan2(r.hx * pick.uy - r.hy * pick.ux, r.hx * pick.ux + r.hy * pick.uy));
    const ne = city.E[pick.e];
    // Tram rails across a turn: a slip, likelier in the rain and at speed.
    if (!SCOOTER(r) && !r.parked && !(r.air > 0) && (ne.flags & F.TRAM || e.flags & F.TRAM) && turnAng > 0.6 && r.v > 4) {
      const p = (world.rain > 0.3 ? B.tramSlipWet : B.tramSlip) * Math.min(1, (r.v - 3) / 5);
      if (r.random() < p) { fall(r, ev, 'tram'); move = 0; }
    }
    // A drift: a turn chosen before the junction (a key held, the stick pointing), taken at speed,
    // keeps its pace (arcade); otherwise a sharp turn slows you down.
    if (world.skill?.drift && !r.parked && !r.walking && turnAng > 0.7 && r.v > 5.5 && (r.preTurn || input.turn || input.stick)) ev.push({ type: 'drift', ang: turnAng, v: r.v });
    else if (turnAng > 1.2 && r.v > 7) r.v *= 0.8;
    r.e = pick.e; r.dir = pick.dir; r.s = pick.dir > 0 ? 0 : ne.len; e = ne;
    r.lat = Math.max(-(ne.width / 2 - 0.6), Math.min(ne.width / 2 - 0.6, r.lat));
    r.preTurn = 0;
    ev.push({ type: 'junction', v, e: pick.e });
  }
  place(r);
  const moved = r.e === e0 ? Math.abs(r.s - s0) : r.v * dt;
  // Entering a street: its warnings.
  if (r.e !== r.lastEdge) {
    r.lastEdge = r.e;
    if (r.wrong) ev.push({ type: 'wrongway', e: r.e });
    if (r.walking) ev.push({ type: 'walk', e: r.e, covered: r.covered });
    if (SCOOTER(r) && !r.parked && e.flags & F.ZTL) ev.push({ type: 'ztl', e: r.e });
    if (e.rough && !r.walking) ev.push({ type: 'rough', e: r.e, level: e.rough });
  }
  // Tram rails along the street: crossing them at a slant (weaving across) can catch a wheel.
  if (!SCOOTER(r) && !r.parked && !(r.air > 0) && input.lateral && e.flags & F.TRAM && Math.abs(r.lat - before) / Math.max(dt, 1e-3) > 1.8 && r.v > 4 && Math.sign(r.lat) * Math.sign(before) < 0) {
    if (r.random() < (world.rain > 0.3 ? B.tramSlipWet : B.tramSlip) * 0.6) fall(r, ev, 'tram');
  }
  // Signals passed.
  if (world.signal && e.sig.length && moved > 0 && r.e === e0 && !r.walking && !r.parked) {
    const lo = Math.min(s0, r.s); const hi = Math.max(s0, r.s);
    for (const d of e.sig) if (d > lo && d <= hi && world.signal(e, d, r.dir) === 'red' && r.v > 2.5) ev.push({ type: 'red', e: r.e, d });
    if (world.amber) for (const d of e.sig) if (d > lo && d <= hi && world.signal(e, d, r.dir) === 'amber' && r.v > 2.5) ev.push({ type: 'amber', e: r.e, d });
    if (world.dark && !r.kit.gear?.has?.('lights')) for (const d of e.sig) if (d > lo && d <= hi) ev.push({ type: 'nolights', e: r.e, d });
  }
  // The body and the kit.
  const km = moved / 1000;
  const gmin = dt * scale / 60;
  r.odo += moved; r.edgeKm += km;
  const g = Math.max(0, e.grade * r.dir);
  const electric = r.kit.bike?.profile === 'ebike' && r.ebat > 0;
  const motor = r.parked ? B.footKm : SCOOTER(r) ? 0.1 : electric ? 0.45 : 1;
  const thirsty = r.water < 20 ? 1.8 : 1;
  const cold = r.wet > 60 && !r.kit.gear?.has?.('raingear') ? 1.3 : 1;
  r.energy = clamp(r.energy - (gmin * B.energyMin + km * B.energyKm * (1 + g * 10) * motor) * thirsty * cold);
  r.water = clamp(r.water - (gmin * B.waterMin * (world.heat || 1) + km * B.waterKm * motor));
  r.battery = clamp(r.battery - gmin * B.batteryMin * (r.kit.bike?.profile === 'scooter' ? 0.8 : 1) * (world.phone || 1));
  if (electric && !r.parked) r.ebat = clamp(r.ebat - km / (r.kit.bike.range || 25) * 100);
  if (world.rain > 0.3 && !r.covered) r.wet = clamp(r.wet + world.rain * dt * B.wetRate * (r.kit.gear?.has?.('raingear') ? B.rainGear : 1));
  else r.wet = clamp(r.wet - dt * B.dryRate);
  if (!SCOOTER(r) && !r.parked) r.cond = clamp(r.cond - km * (B.wearKm + B.wearRough * e.rough));
  if (r.v < 0.3 && r.fallen === 0) { r.standing += dt; if (r.standing > 3) r.energy = clamp(r.energy + B.rest * dt); } else r.standing = 0;
  // A puncture, a dropped chain.
  if (moved > 0 && !r.flat && !r.walking && !r.parked && !SCOOTER(r)) {
    const pp = B.puncture * [1, 2.5, 5][e.rough] * (r.cond < 40 ? 2 : 1) * (r.kit.gear?.has?.('tyres') ? 0.4 : 1) * moved;
    if (r.random() < pp) { r.flat = true; ev.push({ type: 'puncture' }); }
    if (r.cond < 35 && r.random() < B.chain * moved) { r.stop = 3; r.stopWhy = 'chain'; ev.push({ type: 'chain' }); }
  }
  // The food: heat (or cold) lost with time, shaking with cobbles and speed.
  const shake = (B.shake[e.rough] || 0) * (r.v / 9) ** 2 * dt * (r.parked ? B.footShake : SCOOTER(r) ? 0.6 : 1) * (r.air > 0 ? 0.1 : 1);
  for (const c of r.carry.values()) {
    const heat = (c.kind.heat || 0) * gmin * B.heatMin * (world.insulated ? B.insulation : 1) * (world.rain > 0.3 && !world.insulated ? 1.3 : 1);
    c.q = Math.max(0, c.q - heat - shake * (c.kind.shake || 0) * 3);
  }
  return ev;
}

function fall(r, ev, why) {
  r.fallen = 2.5; r.v = 0;
  r.energy = clamp(r.energy - 5); r.cond = clamp(r.cond - 8);
  for (const c of r.carry.values()) c.q = Math.max(0, c.q - (c.kind.fragile || 0.3) * r.body.fall);
  ev.push({ type: 'fall', why });
}

/** A crash with a car or the like (traffic.js decides). */
export function crash(r, why = 'car', ev = []) { fall(r, ev, why); return ev; }

const clamp = (x) => Math.max(0, Math.min(100, x));
