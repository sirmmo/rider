// Traffic around the rider: cars, vans, taxis and buses on the streets cars may use, trams on
// their tracks, people walking in the pedestrian streets, under the porticoes and along the
// pavements. Cheap and readable, and only where the camera is: a few dozen of each, born out of
// sight and gone when far. Cars keep right (on two-way streets; one-way streets they take in the
// middle), follow the one-ways, stop at red lights, queue behind each other and behind a rider
// in their lane, and brake (and honk) for a rider coming the wrong way; a rider who runs into a
// car falls. People step aside, and a rider going fast among them gets a warning.
//
// It is each browser's own (not shared, not deterministic): opts.random draws.
import { F } from './city.js';
import { pointOn } from './bundle.js';

const CAR_SPEED = [11, 10, 9, 7, 4, 4];   // m/s on the map, by street class
const CAR_WEIGHT = [5, 4, 3, 1.2, 0.4, 0.3];

/** Signal phases: a cycle of `period` real seconds per signal, offset by its place (green, amber, red). */
export function signalState(e, d, dir, now, period = 22) {
  const k = ((e.id * 7919 + Math.round(d) * 31 + (dir > 0 ? 0 : 11)) % 97) / 97;
  const ph = ((now / period + k) % 1 + 1) % 1;
  return ph < 0.48 ? 'green' : ph < 0.56 ? 'amber' : 'red';
}

export function createTraffic(city, opts = {}) {
  const random = opts.random || Math.random;
  const carEdges = city.E.filter((e) => e.cls <= 5 && !(e.flags & (F.NOCAR | F.WALK)));
  const cw = []; let cs = 0;
  for (const e of carEdges) { cs += CAR_WEIGHT[e.cls] * e.len; cw.push(cs); }
  const walkEdges = city.E.filter((e) => e.flags & (F.WALK | F.COVERED) || e.cls === 6 || e.cls === 4);
  const tramLines = (city.b.trams || []).map((f) => { const pts = []; for (let i = 0; i + 1 < f.length; i += 2) pts.push([f[i] / 10, f[i + 1] / 10]); return pts; }).filter((p) => p.length > 1);
  const T = { cars: [], peds: [], trams: [], maxCars: opts.cars ?? 34, maxPeds: opts.peds ?? 60, palette: opts.carColours || ['#c8c4bc', '#2d3440', '#8b1e22', '#e8e6e0', '#405a74', '#6b6f73', '#1f4f3f', '#b4a27a', '#5a2f4f'], taxi: opts.taxi || null, bus: opts.bus || '#d2691e' };
  const near = (x, y, f, r) => Math.hypot(x - f.x, y - f.y) < r;

  function pickCarEdge(focus, rmin, rmax) {
    for (let tries = 0; tries < 30; tries++) {
      const r = random() * cs; let lo = 0; let hi = cw.length - 1;
      while (lo < hi) { const m = (lo + hi) >> 1; if (cw[m] < r) lo = m + 1; else hi = m; }
      const e = carEdges[lo];
      const mid = e.pts[Math.floor(e.pts.length / 2)];
      const d = Math.hypot(mid[0] - focus.x, mid[1] - focus.y);
      if (d >= rmin && d <= rmax) return e;
    }
    return null;
  }
  function spawnCar(focus, rmin) {
    const e = pickCarEdge(focus, rmin, 420);
    if (!e) return;
    const dir = e.flags & F.ONEWAY ? 1 : random() < 0.5 ? 1 : -1;
    const bus = e.cls <= 1 && random() < 0.16;
    const van = !bus && random() < 0.12;
    const taxi = !bus && !van && T.taxi && random() < 0.22;
    T.cars.push({ e: e.id, dir, s: random() * e.len, v: CAR_SPEED[e.cls] * 0.8, len: bus ? 12 : van ? 5.4 : 4.3, w: bus ? 2.5 : van ? 2 : 1.8, kind: bus ? 'bus' : van ? 'van' : taxi ? 'taxi' : 'car',
      color: bus ? T.bus : taxi ? T.taxi : T.palette[Math.floor(random() * T.palette.length)], lat: 0, x: 0, y: 0, hx: 1, hy: 0, wait: 0, honk: 0, stopFor: 0 });
  }
  function spawnPed(focus) {
    if (!walkEdges.length && !carEdges.length) return;
    for (let tries = 0; tries < 20; tries++) {
      const pool = walkEdges.length && random() < 0.65 ? walkEdges : carEdges;
      const e = pool[Math.floor(random() * pool.length)];
      const mid = e.pts[Math.floor(e.pts.length / 2)];
      const d = Math.hypot(mid[0] - focus.x, mid[1] - focus.y);
      if (d > 280) continue;
      const side = pool === carEdges ? (random() < 0.5 ? -1 : 1) * (e.width / 2 + 1.3) : (random() - 0.5) * Math.max(1, e.width - 1.5);
      T.peds.push({ e: e.id, dir: random() < 0.5 ? 1 : -1, s: random() * e.len, lat: side, v: 0.9 + random() * 0.7, x: 0, y: 0, hx: 1, hy: 0, shirt: PED[Math.floor(random() * PED.length)], dodge: 0, pause: 0, ph: random() * 6 });
      return;
    }
  }
  for (const [i, pts] of tramLines.entries()) {
    let L = 0; for (let k = 1; k < pts.length; k++) L += Math.hypot(pts[k][0] - pts[k - 1][0], pts[k][1] - pts[k - 1][1]);
    if (L < 150) continue;
    T.trams.push({ line: i, s: random() * L, L, dir: random() < 0.5 ? 1 : -1, v: 7, stop: 0, len: 28, x: 0, y: 0, hx: 1, hy: 0, pts });
  }

  /** Moves everything by dt real seconds around `focus` {x, y}; `rider` (rider.js) may be hit. Returns events. */
  T.update = (dt, focus, rider, world = {}) => {
    const ev = [];
    const now = world.now || 0;
    // Cars.
    T.cars = T.cars.filter((c) => near(c.x, c.y, focus, 480) || c.x === 0);
    let guard = 0;
    while (T.cars.length < T.maxCars && guard++ < 6) spawnCar(focus, T.cars.length < T.maxCars / 2 ? 60 : 200);
    const byEdge = new Map();
    for (const c of T.cars) { const k = c.e * 2 + (c.dir > 0 ? 1 : 0); let l = byEdge.get(k); if (!l) byEdge.set(k, l = []); l.push(c); }
    for (const c of T.cars) {
      const e = city.E[c.e];
      let target = CAR_SPEED[e.cls] * (e.flags & F.ZTL ? 0.7 : 1) * (world.rain > 0.3 ? 0.85 : 1);
      const ahead = (d) => (c.dir > 0 ? d - c.s : c.s - d);
      // Red lights ahead on this street.
      for (const d of e.sig) { const a = ahead(d); if (a > 0 && a < 10 && signalState(e, d, c.dir, now) !== 'green') target = Math.min(target, Math.max(0, (a - 2) * 0.8)); }
      // The car in front.
      for (const o of byEdge.get(c.e * 2 + (c.dir > 0 ? 1 : 0)) || []) {
        if (o === c) continue;
        const a = ahead(o.s);
        if (a > 0 && a < c.len / 2 + o.len / 2 + 7) target = Math.min(target, Math.max(0, o.v - 0.5 + (a - (c.len / 2 + o.len / 2 + 2)) * 0.6));
      }
      // The rider: in front of us in our lane, or coming the wrong way.
      if (rider && rider.e === c.e) {
        const a = ahead(rider.s);
        const sameDir = rider.dir === c.dir;
        const latR = sameDir ? rider.lat : -rider.lat;
        if (a > 0 && a < 16 && Math.abs(latR - c.lat) < c.w / 2 + 1.1) {
          target = Math.min(target, sameDir ? Math.max(0, rider.v - 0.3) : 0);
          if (!sameDir && c.honk <= 0) { c.honk = 3; ev.push({ type: 'honk', x: c.x, y: c.y }); }
        }
      }
      c.honk -= dt;
      if (c.hit > now) target = 0;
      c.v += Math.max(-7 * dt, Math.min(2.5 * dt, target - c.v));
      if (c.v < 0) c.v = 0;
      c.s += c.dir * c.v * dt;
      if (c.s < 0 || c.s > e.len) {
        const v = c.s > e.len ? e.b : e.a;
        const over = c.s > e.len ? c.s - e.len : -c.s;
        const outs = city.adj[v].filter(([eid, dir]) => {
          const ne = city.E[eid];
          return eid !== c.e && ne.cls <= 5 && !(ne.flags & (F.NOCAR | F.WALK)) && !(ne.flags & F.ONEWAY && dir < 0);
        });
        if (!outs.length) { c.dir = -c.dir; c.s = Math.max(0, Math.min(e.len, c.s)); }
        else {
          let pick = outs[Math.floor(random() * outs.length)];
          if (city.E[pick[0]].flags & F.ZTL && random() < 0.8) pick = outs[Math.floor(random() * outs.length)];
          const ne = city.E[pick[0]];
          c.e = pick[0]; c.dir = pick[1]; c.s = pick[1] > 0 ? Math.min(over, ne.len) : Math.max(0, ne.len - over);
        }
      }
      const ce = city.E[c.e];
      c.lat = ce.flags & F.ONEWAY ? Math.min(ce.width * 0.12, 1) : ce.width * 0.25;
      const p = pointOn(ce, c.s - c.dir * c.len / 2, c.lat, c.dir);
      c.x = p.x; c.y = p.y; c.hx = p.hx; c.hy = p.hy;
      // Contact with the rider.
      if (rider && rider.fallen === 0 && !rider.walking) {
        const dx = rider.x - c.x; const dy = rider.y - c.y;
        const along = dx * c.hx + dy * c.hy; const across = -dx * c.hy + dy * c.hx;
        if (Math.abs(along) < c.len / 2 + 0.8 && Math.abs(across) < c.w / 2 + 0.35 && !(c.hit > now)) {
          // A rider who rides into a car falls; a car that reaches a rider standing still stops
          // (and honks). Either way the car waits a moment and the contact counts once.
          const dot = rider.hx * c.hx + rider.hy * c.hy;
          const closing = dot < -0.3 ? rider.v + c.v : rider.v - c.v * Math.max(0, dot);
          c.hit = now + 4; c.v = 0;
          if (rider.v > 3 && closing > 4.5) ev.push({ type: 'crash', with: c.kind, x: c.x, y: c.y });
          else { rider.v = Math.min(rider.v, 1); ev.push({ type: 'bump', with: c.kind }); if (c.honk <= 0) { c.honk = 3; ev.push({ type: 'honk', x: c.x, y: c.y }); } }
        }
      }
    }
    // People.
    T.peds = T.peds.filter((p) => near(p.x, p.y, focus, 320) || p.x === 0);
    guard = 0;
    while (T.peds.length < T.maxPeds && guard++ < 5) spawnPed(focus);
    for (const p of T.peds) {
      const e = city.E[p.e];
      if (p.pause > 0) p.pause -= dt; else p.s += p.dir * p.v * dt;
      if (random() < dt * 0.02) p.pause = 2 + random() * 6;
      if (p.s < 0 || p.s > e.len) { p.dir = -p.dir; p.s = Math.max(0, Math.min(e.len, p.s)); }
      const q = pointOn(e, p.s, p.lat + p.dodge, p.dir);
      p.x = q.x; p.y = q.y; p.hx = q.hx; p.hy = q.hy;
      p.dodge *= Math.max(0, 1 - dt * 0.5);
      p.ph += dt * p.v * 3;
      if (rider && rider.fallen === 0 && rider.v > 3 && !rider.walking) {
        const d = Math.hypot(rider.x - p.x, rider.y - p.y);
        if (d < 2.2 && !p.dodge) { p.dodge = (random() < 0.5 ? -1 : 1) * 1.4; ev.push({ type: 'ped', x: p.x, y: p.y, close: d < 1 }); }
      }
    }
    // Trams: along their lines, stopping now and then.
    for (const tr of T.trams) {
      if (tr.stop > 0) tr.stop -= dt; else tr.s += tr.dir * tr.v * dt;
      if (random() < dt * 0.02) tr.stop = 8;
      if (tr.s < 0 || tr.s > tr.L) { tr.dir = -tr.dir; tr.s = Math.max(0, Math.min(tr.L, tr.s)); tr.stop = 10; }
      const a = atLine(tr.pts, tr.s); const b = atLine(tr.pts, tr.s - tr.dir * tr.len);
      tr.x = (a[0] + b[0]) / 2; tr.y = (a[1] + b[1]) / 2;
      const l = Math.hypot(a[0] - b[0], a[1] - b[1]) || 1; tr.hx = (a[0] - b[0]) / l; tr.hy = (a[1] - b[1]) / l;
      tr.head = a; tr.tail = b;
      if (rider && rider.fallen === 0 && !rider.walking) {
        const dx = rider.x - tr.x; const dy = rider.y - tr.y;
        if (rider.v > 3 && !(tr.hit > now) && Math.abs(dx * tr.hx + dy * tr.hy) < tr.len / 2 && Math.abs(-dx * tr.hy + dy * tr.hx) < 1.6 && tr.stop <= 0 && (tr.hit = now + 5)) ev.push({ type: 'crash', with: 'tram', x: tr.x, y: tr.y });
      }
    }
    return ev;
  };
  return T;
}

const PED = ['#3b5b7a', '#7a3b3b', '#2f5d48', '#5d4a2f', '#4a4a58', '#8a6d3b', '#6a3b6a', '#2f2f2f', '#9c7a5a', '#456b8a'];

function atLine(pts, s) {
  if (s <= 0) return pts[0];
  for (let i = 1; i < pts.length; i++) {
    const l = Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]);
    if (s <= l) { const t = s / (l || 1); return [pts[i - 1][0] + (pts[i][0] - pts[i - 1][0]) * t, pts[i - 1][1] + (pts[i][1] - pts[i - 1][1]) * t]; }
    s -= l;
  }
  return pts[pts.length - 1];
}
