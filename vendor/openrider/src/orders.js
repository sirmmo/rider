// The order generator. Every step of the shift, each kind of order (game.toml's [[kind]]: hot
// meals, pizza, sushi, soup, drinks, frozen, pharmacy, groceries, bakery, flowers, party...) is
// drawn from a Poisson law whose rate follows
//
//   riders x board.perRider   orders an hour for each rider in the city (at least board.minRiders)
//   x share                   the kind's weight times the square root of how many places of it the
//                             city has, over all kinds' (a pizza town orders pizza)
//   x curve(hour)             the kind's demand by hour of day ([curve]: lunch and dinner peaks...)
//   x demand                  the scripts' factor (a dinner rush, a football match)
//   x rain                    board.rainDemand when it rains: people stay in
//
// An order comes from a real place of its kind (OSM amenity or shop) and goes to a real door
// (addr:street + addr:housenumber), chosen where the GlassBox map Appetite is high, at a
// distance between board.minKm and board.maxKm as the crow flies. Its pay, its time to prepare,
// its promised time and whether anyone will open the door (the no-show) are fixed when it
// appears. Everything is drawn from the shift's own generator: the same seed, the same orders.
import { rand, randInt } from './rng.js';
import { rideLength } from './route.js';

/** The world a shift runs in: the game, the city, and what is derived from both (not state). */
export function makeWorld(G, city) {
  const kinds = G.kinds.map((k) => {
    const pois = city.pois.filter((p) => k.from.includes(p.kind)).map((p) => p.i);
    return { ...k, pois };
  }).filter((k) => k.pois.length > 0);
  const total = kinds.reduce((s, k) => s + k.weight * Math.sqrt(k.pois.length), 0) || 1;
  for (const k of kinds) k.share = k.weight * Math.sqrt(k.pois.length) / total;
  // GlassBox places: a grid of districts, 250 m across.
  const [x0, y0, x1, y1] = city.bounds;
  const size = G.board.district || 250;
  const nx = Math.max(1, Math.ceil((x1 - x0) / size)); const ny = Math.max(1, Math.ceil((y1 - y0) / size));
  const cellOf = (x, y) => Math.max(0, Math.min(nx - 1, Math.floor((x - x0) / size))) + nx * Math.max(0, Math.min(ny - 1, Math.floor((y - y0) / size)));
  const graph = [];
  for (let j = 0; j < ny; j++) for (let i = 0; i < nx; i++) {
    const nb = [];
    if (i > 0) nb.push(i - 1 + nx * j); if (i < nx - 1) nb.push(i + 1 + nx * j);
    if (j > 0) nb.push(i + nx * (j - 1)); if (j < ny - 1) nb.push(i + nx * (j + 1));
    graph.push(nb);
  }
  const doorsIn = new Array(nx * ny).fill(0); const kitchensIn = new Array(nx * ny).fill(0);
  for (const d of city.doors) doorsIn[cellOf(d.x, d.y)]++;
  for (const p of city.pois) kitchensIn[cellOf(p.x, p.y)]++;
  const avgDoors = city.doors.length / Math.max(1, doorsIn.filter((x) => x > 0).length);
  return { G, city, kinds, byId: new Map(kinds.map((k) => [k.id, k])), grid: { x0, y0, size, nx, ny, graph, cellOf, doorsIn, kitchensIn, avgDoors } };
}

/** A Poisson draw with mean m (Knuth; m is small). */
export function poisson(st, m) {
  if (m <= 0) return 0;
  const L = Math.exp(-m); let k = 0; let p = 1;
  do { k++; p *= rand(st); } while (p > L && k < 50);
  return k - 1;
}

/** The demand curve's value at a time of day (seconds), interpolated between hours. */
export function curveAt(curve, secs) {
  const h = ((secs / 3600) % 24 + 24) % 24;
  const i = Math.floor(h); const f = h - i;
  return curve[i] * (1 - f) + curve[(i + 1) % 24] * f;
}

/** Orders expected this step of each kind: [{ kind, mean }]. */
export function rates(W, st) {
  const G = W.G;
  const riders = Math.max(st.riders.length, G.board.minRiders);
  const clock = st.start + st.t;
  const rain = st.rain.now > 0.3 ? G.board.rainDemand : 1;
  return W.kinds.map((k) => ({ kind: k, mean: riders * G.board.perRider * k.share * curveAt(G.curves[k.curve], clock) * st.demand * rain * G.time.step / 3600 }));
}

/** Draws this step's new orders onto the board. Returns the new orders. */
export function generate(W, st, opts = {}) {
  const out = [];
  const open = st.orders.filter((o) => o.status === 'open').length;
  for (const { kind, mean } of rates(W, st)) {
    const n = opts.force?.kind === kind.id ? opts.force.n : poisson(st, mean);
    for (let i = 0; i < n; i++) {
      if (!opts.force && open + out.length >= W.G.board.max) break;
      const o = makeOrder(W, st, kind);
      if (o) out.push(o);
    }
  }
  return out;
}

/** One order of a kind, or null when no door fits. */
export function makeOrder(W, st, kind) {
  const { G, city } = W;
  const poi = city.pois[kind.pois[randInt(st, kind.pois.length)]];
  const B = G.board;
  const appetite = W.G.gb.map('Appetite');
  let best = null; let bw = -1;
  for (let tries = 0; tries < 24; tries++) {
    const d = city.doors[randInt(st, city.doors.length)];
    if (!d) break;
    const km = Math.hypot(d.x - poi.x, d.y - poi.y) / 1000;
    if (km < B.minKm || km > B.maxKm) continue;
    const a = appetite !== null ? st.gb.maps[appetite][W.grid.cellOf(d.x, d.y)] : 1;
    const w = (a + 0.5) * rand(st);
    if (w > bw) { bw = w; best = d; }
  }
  if (!best) return null;
  const km = Math.round(rideLength(city, poi.at, best.at, 'bike') / 10) / 100;
  const prep = (kind.prep[0] + rand(st) * (kind.prep[1] - kind.prep[0])) * 60;
  const t = st.t;
  const ready = Math.round(t + prep);
  // Promised: the kind's slack, plus the ride at a bicycle's pace on the game's clock.
  const perKm = B.minPerKm ?? 1000 / ((B.refSpeed ?? 8) / G.time.scale) / 60;
  const due = Math.round(ready + 60 * (kind.due + km * perKm));
  const P = G.pay;
  const peak = curveAt(G.curves[kind.curve], st.start + t) >= 1.6 ? P.peak : 0;
  const offer = round2((P.base + P.perKm * km + kind.extra + st.surge + peak + (st.rain.now > 0.3 ? P.rain : 0)) * (city.b.pay ?? 1));
  const hour = Math.floor(((st.start + t) / 3600) % 24);
  const ns = hour >= 21 || hour < 6 ? B.nightNoshow : st.noshow;
  const o = {
    id: st.nextId++, kind: kind.id, from: poi.i, to: best.i, created: t, ready, offerUntil: t + B.offer, due, km, offer,
    size: kind.size, name: randInt(st, 1000), noShow: rand(st) < ns, status: 'open', rider: -1,
  };
  st.orders.push(o);
  return o;
}

export const round2 = (x) => Math.round(x * 100) / 100;
