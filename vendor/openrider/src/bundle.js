// A city bundle at run time: the street graph in metres with its adjacency, each edge's polyline,
// cumulative lengths, width, slope and rules; a spatial index of the edges for "which street is
// this point on"; the places (pick-ups, doors, fountains, bicycle shops) each snapped to its
// street. Everything here is a pure function of the bundle: two browsers build the same city.
import { F, CLASSES } from './city.js';
import { heightAt } from './dem.js';

/** Street widths (metres, kerb to kerb) by class. */
export const WIDTHS = [15, 12, 9.5, 7.5, 6.5, 5, 8, 3.2, 3, 3, 3.6];
const CELL = 40;

/** Builds the run-time city from a bundle. */
export function loadCity(b) {
  const n = b.nodes.length / 2;
  const vx = new Float64Array(n); const vy = new Float64Array(n);
  for (let i = 0; i < n; i++) { vx[i] = b.nodes[2 * i] / 10; vy[i] = b.nodes[2 * i + 1] / 10; }
  const dem = b.dem || null;
  const E = b.edges.map((r, id) => {
    const [a, bb, cls, flags, nameI, flatPts, sig, lanes] = r;
    const pts = [];
    for (let i = 0; i + 1 < flatPts.length; i += 2) pts.push([flatPts[i] / 10, flatPts[i + 1] / 10]);
    const cum = [0];
    for (let i = 1; i < pts.length; i++) cum.push(cum[i - 1] + Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]));
    const len = cum[cum.length - 1] || 0.01;
    let width = WIDTHS[cls] ?? 6;
    if (lanes >= 3) width = Math.max(width, lanes * 3.3);
    if (flags & F.CYCLE && cls < 6) width += 1.5;
    const z0 = heightAt(dem, pts[0][0], pts[0][1]); const z1 = heightAt(dem, pts[pts.length - 1][0], pts[pts.length - 1][1]);
    return {
      id, a, b: bb, cls, flags, name: nameI >= 0 ? b.names[nameI] : '', pts, cum, len, width,
      sig: sig ? sig.map((d) => d / 10) : [], lanes: lanes || 0,
      z0, z1, grade: Math.max(-0.15, Math.min(0.15, (z1 - z0) / Math.max(len, 15))),
      rough: flags & F.ROUGH2 ? 2 : flags & F.ROUGH1 ? 1 : 0,
    };
  });
  const adj = Array.from({ length: n }, () => []);
  for (const e of E) { adj[e.a].push([e.id, 1]); adj[e.b].push([e.id, -1]); }
  // The spatial index: edge segments by 40 m cell.
  const grid = new Map();
  const key = (cx, cy) => cx * 100003 + cy;
  for (const e of E) {
    for (let i = 1; i < e.pts.length; i++) {
      const p = e.pts[i - 1]; const q = e.pts[i];
      const x0 = Math.floor(Math.min(p[0], q[0]) / CELL); const x1 = Math.floor(Math.max(p[0], q[0]) / CELL);
      const y0 = Math.floor(Math.min(p[1], q[1]) / CELL); const y1 = Math.floor(Math.max(p[1], q[1]) / CELL);
      for (let cx = x0; cx <= x1; cx++) for (let cy = y0; cy <= y1; cy++) { const k = key(cx, cy); let l = grid.get(k); if (!l) grid.set(k, l = []); l.push(e.id * 4096 + i); }
    }
  }
  const city = {
    b, id: b.id, name: b.name, lang: b.lang, currency: b.currency, n, vx, vy, E, adj, dem,
    bounds: b.bounds.map((v) => v / 10), kinds: b.kinds, names: b.names,
  };
  /** The nearest point on a street to (x, y): { e, d (metres from a), dist, x, y }, optionally only edges `ok(e)` allows. */
  city.nearest = (x, y, ok = null, maxR = 400) => {
    let best = null; let bd = Infinity;
    const cx = Math.floor(x / CELL); const cy = Math.floor(y / CELL);
    for (let r = 0; r * CELL <= maxR + CELL; r++) {
      for (let i = -r; i <= r; i++) for (let j = -r; j <= r; j++) {
        if (Math.max(Math.abs(i), Math.abs(j)) !== r) continue;
        for (const code of grid.get(key(cx + i, cy + j)) || []) {
          const e = E[Math.floor(code / 4096)]; const si = code % 4096;
          if (ok && !ok(e)) continue;
          const p = e.pts[si - 1]; const q = e.pts[si];
          const dx = q[0] - p[0]; const dy = q[1] - p[1]; const l2 = dx * dx + dy * dy || 1e-9;
          const t = Math.max(0, Math.min(1, ((x - p[0]) * dx + (y - p[1]) * dy) / l2));
          const px = p[0] + dx * t; const py = p[1] + dy * t;
          const dd = Math.hypot(px - x, py - y);
          if (dd < bd || (dd === bd && best && e.id < best.e)) { bd = dd; best = { e: e.id, d: e.cum[si - 1] + Math.sqrt(l2) * t, dist: dd, x: px, y: py }; }
        }
      }
      if (best && bd < r * CELL) break;
    }
    return best;
  };
  const rideable = (e) => !(e.flags & F.NOBIKE);
  const snap = (x, y) => city.nearest(x, y, rideable) || { e: 0, d: 0, dist: 0, x, y };
  city.pois = b.pois.map(([x, y, k, nm], i) => ({ i, x: x / 10, y: y / 10, kind: b.kinds[k], name: nm >= 0 ? b.names[nm] : '', at: snap(x / 10, y / 10) }));
  city.addrs = b.addrs.map(([x, y, st, num], i) => ({ i, x: x / 10, y: y / 10, street: st >= 0 ? b.names[st] : '', num, at: snap(x / 10, y / 10) }));
  city.fountains = b.fountains.map(([x, y, local, nm], i) => ({ i, x: x / 10, y: y / 10, local: !!local, name: nm >= 0 ? b.names[nm] : '', at: snap(x / 10, y / 10) }));
  city.bikeShops = b.bikeShops.map(([x, y, nm, shop], i) => ({ i, x: x / 10, y: y / 10, shop: !!shop, name: nm >= 0 ? b.names[nm] : '', at: snap(x / 10, y / 10) }));
  // Doors whose street is far away are no use (a building in a courtyard): kept, but not chosen.
  city.doors = city.addrs.filter((a) => a.at.dist < 60);
  /** A point on an edge, `d` metres from its a end, moved `lat` metres to the right of direction `dir`. */
  city.pointOn = (eid, d, lat = 0, dir = 1) => pointOn(E[eid], d, lat, dir);
  city.ztl = b.ztl ? b.ztl.map((v) => v / 10) : null;
  city.hub = hubOf(city);
  city.classes = CLASSES;
  return city;
}

/** A point on edge e, d metres from a, lat metres to the right of the direction of travel dir: { x, y, hx, hy }. */
export function pointOn(e, d, lat = 0, dir = 1) {
  const { pts, cum } = e;
  d = Math.max(0, Math.min(e.len, d));
  let i = 1;
  // Binary search on cum.
  let lo = 1; let hi = cum.length - 1;
  while (lo < hi) { const m = (lo + hi) >> 1; if (cum[m] < d) lo = m + 1; else hi = m; }
  i = lo;
  const seg = (cum[i] - cum[i - 1]) || 1e-9; const t = (d - cum[i - 1]) / seg;
  const p = pts[i - 1]; const q = pts[i];
  let hx = (q[0] - p[0]) / seg; let hy = (q[1] - p[1]) / seg;
  if (dir < 0) { hx = -hx; hy = -hy; }
  // Right of the heading (hx, hy) is (hy, -hx).
  return { x: p[0] + (q[0] - p[0]) * t + hy * lat, y: p[1] + (q[1] - p[1]) * t - hx * lat, hx, hy };
}

/** The hub: the vertex nearest the densest knot of pick-ups, where every rider starts. */
function hubOf(city) {
  if (!city.pois.length) return { e: 0, d: 0 };
  let best = null; let bs = -1;
  for (const p of city.pois) {
    let sc = 0;
    for (const q of city.pois) { const d = Math.hypot(p.x - q.x, p.y - q.y); if (d < 250) sc += 1 - d / 250; }
    if (sc > bs || (sc === bs && p.i < best.i)) { bs = sc; best = p; }
  }
  return { e: best.at.e, d: best.at.d, x: best.at.x, y: best.at.y };
}

export { F };
