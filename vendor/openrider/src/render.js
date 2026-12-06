// The city view: a living, bird's-eye picture of the city the rider rides, drawn from its real
// geometry (OpenStreetMap, the bundle: city.js) in the style of OpenSignalbox's station view,
// with no third-party tiles: the ground, parks and water; the squares; the streets with their
// pavements, their markings, cycle lanes in terracotta, one-way arrows, cobbles you can see,
// tram rails; the buildings' roofs in the city's colours with their shadows from the real sun;
// Bologna's porticoes along the streets; zebra crossings; trees; fountains. On it, every frame:
// the app's navigation line, the places that matter now (the kitchen, the door, a fountain, a
// bicycle shop, a café), people walking, cars, buses and trams, the traffic lights near the
// rider, the riders themselves with their helmets and their bags; rain; day and night (the sky's
// colour, street lamps, shop windows, the bicycle's light).
//
//   const view = createCityView(canvas, city, { palette, font, credit })
//   view.setSun({ az, alt })         the shadows (once a shift)
//   view.draw(frame)                 frame: { cam: {x, y, z}, riders, cars, peds, trams, markers,
//                                      route, light, rain, now, signals, me, markersOnTop (the
//                                      markers drawn over the night, always bright) }; a rider: { x, y, hx, hy,
//                                      color, label, me, fallen, lights, cargo, bag, bubble, afoot
//                                      (walking, the bicycle parked), parked (a locked bicycle alone) }
//   view.toWorld(cssX, cssY), view.toScreen(x, y), view.resize()
//
// The static picture is cut in square tiles at a few zoom levels, each drawn once into an
// offscreen canvas (a few per frame at most, a coarser one shown meanwhile) and kept in a small
// cache: panning costs nothing, and a phone keeps up.
import { F } from './city.js';
import { WIDTHS } from './bundle.js';
import { signalState } from './traffic.js';

export const PALETTE = {
  ground: '#e6dfcf', park: '#b9cf98', park2: '#a9c487', wood: '#93b07a', pitch: '#a8cc8c', cemetery: '#bcc9a8', play: '#c9d6a4',
  water: '#8fb7cf', waterEdge: '#77a2bd', square: '#e9e0cc', squareEdge: '#d2c5aa',
  pavement: '#d9d2c4', kerb: '#bdb5a6',
  road: ['#8e8d89', '#949390', '#9c9b97', '#a6a5a0', '#bdb3a2', '#b0aea8', '#e2d6bf', '#dbcfb8', '#c98266', '#cfc3ad', '#c4b38e'],
  marking: 'rgba(255,255,255,0.85)', cycle: '#c97a5d', sett: 'rgba(90,80,70,0.22)',
  roofs: ['#c98f6b', '#d19c76', '#bf8463', '#d6a882', '#c4906e', '#b97b5c'], roofEdge: '#8f5f45', church: '#b46e50', historic: '#c9a27a', canopy: 'rgba(170,160,150,0.55)',
  shadow: 'rgba(55,45,35,0.24)', portico: 'rgba(92,70,52,0.55)', porticoCol: 'rgba(248,236,214,0.9)',
  tree: '#6f9a55', treeDark: '#557d41', treeHi: 'rgba(200,230,150,0.35)', rail: '#5d5853', tram: '#5b5752', fountain: '#7fb6d6',
  app: '#18a999', appDark: '#0f6f65', tramBody: '#e8a33a',
};

const SKY = [[1, [255, 255, 255]], [0.62, [250, 222, 190]], [0.3, [168, 150, 178]], [0, [70, 82, 135]]];
/** The multiply colour of the light level (1 day .. 0 night), as OpenSignalbox's station view has it. */
export function sky(light) {
  for (let i = 1; i < SKY.length; i++) {
    const [l0, c0] = SKY[i - 1]; const [l1, c1] = SKY[i];
    if (light >= l1) { const t = (light - l1) / (l0 - l1); return c0.map((v, k) => Math.round(c1[k] + (v - c1[k]) * t)); }
  }
  return SKY[SKY.length - 1][1];
}

const LADDER = [0.3, 0.6, 1.2, 2.4, 4.8, 9.6];
const TILE = 512;
const G = 64;
const hash = (a, b = 0) => { let h = Math.imul(a | 0, 2654435761) ^ Math.imul(b | 0, 1597334677); h ^= h >>> 15; return (h >>> 0); };

export function createCityView(canvas, city, opts = {}) {
  const P = { ...PALETTE, ...(opts.palette || {}) };
  const b = city.b;
  const v = { canvas, city, dpr: 1, W: 0, H: 0, cam: { x: city.hub.x || 0, y: city.hub.y || 0, z: 2.4 }, sun: { az: 200, alt: 40 }, stats: { tiles: 0, ms: 0 } };
  const off = (w, h) => { if (typeof OffscreenCanvas !== 'undefined') return new OffscreenCanvas(w, h); const c = document.createElement('canvas'); c.width = w; c.height = h; return c; };
  const font = opts.font || 'ui-sans-serif, system-ui, sans-serif';

  // ---- The static features, binned for the tiles ---------------------------------------------------
  const m = (f) => { const out = new Float64Array(f.length); for (let i = 0; i < f.length; i++) out[i] = f[i] / 10; return out; };
  const bbox = (f) => { let x0 = Infinity; let y0 = Infinity; let x1 = -Infinity; let y1 = -Infinity; for (let i = 0; i + 1 < f.length; i += 2) { if (f[i] < x0) x0 = f[i]; if (f[i] > x1) x1 = f[i]; if (f[i + 1] < y0) y0 = f[i + 1]; if (f[i + 1] > y1) y1 = f[i + 1]; } return [x0, y0, x1, y1]; };
  const ringsOf = (item) => item.map((r) => (r[0] === 'h' ? m(r.slice(1)) : m(r)));
  const layers = { ground: [], squares: [], roads: [], buildings: [], trees: [], crossings: [], rails: [], fountains: [], shops: [] };
  for (const [kind, item] of b.parks || []) { const rings = ringsOf(item); layers.ground.push({ kind, rings, bb: bbox(rings[0]) }); }
  for (const item of b.water || []) { const rings = ringsOf(item); layers.ground.push({ kind: 'water', rings, bb: bbox(rings[0]) }); }
  for (const [w, f] of b.waterLines || []) { const pts = m(f); layers.ground.push({ kind: 'river', w, line: pts, bb: bbox(pts) }); }
  for (const item of b.squares || []) { const rings = ringsOf(item); layers.squares.push({ rings, bb: bbox(rings[0]) }); }
  for (const e of city.E) { const f = []; for (const p of e.pts) f.push(p[0], p[1]); layers.roads.push({ e, f, bb: bbox(f) }); }
  for (const [h, kind, f] of b.buildings || []) { const pts = m(f); layers.buildings.push({ h, kind, f: pts, bb: bbox(pts), c: hash(f[0], f[1]) }); }
  for (let i = 0; i + 1 < (b.trees || []).length; i += 2) { const x = b.trees[i] / 10; const y = b.trees[i + 1] / 10; layers.trees.push({ x, y, bb: [x - 4, y - 4, x + 4, y + 4], r: 2.2 + (hash(b.trees[i], b.trees[i + 1]) % 100) / 60 }); }
  for (let i = 0; i + 3 < (b.crossings || []).length; i += 4) { const x = b.crossings[i] / 10; const y = b.crossings[i + 1] / 10; layers.crossings.push({ x, y, a: b.crossings[i + 2] * Math.PI / 180, w: b.crossings[i + 3] === 2 ? 11 : 7, bb: [x - 6, y - 6, x + 6, y + 6] }); }
  for (const f of b.trams || []) { const pts = m(f); layers.rails.push({ tram: true, f: pts, bb: bbox(pts) }); }
  for (const f of b.rails || []) { const pts = m(f); layers.rails.push({ tram: false, f: pts, bb: bbox(pts) }); }
  for (let i = 0; i + 1 < (b.decoFountains || []).length; i += 2) { const x = b.decoFountains[i] / 10; const y = b.decoFountains[i + 1] / 10; layers.fountains.push({ x, y, bb: [x - 5, y - 5, x + 5, y + 5] }); }
  for (const p of city.pois) layers.shops.push({ x: p.x, y: p.y, kind: p.kind, bb: [p.x - 2, p.y - 2, p.x + 2, p.y + 2] });
  const bins = {};
  for (const [name, items] of Object.entries(layers)) {
    const g = new Map();
    items.forEach((it, i) => {
      const [x0, y0, x1, y1] = it.bb;
      for (let cx = Math.floor(x0 / G); cx <= Math.floor(x1 / G); cx++) for (let cy = Math.floor(y0 / G); cy <= Math.floor(y1 / G); cy++) { const k = cx * 65536 + cy; let l = g.get(k); if (!l) g.set(k, l = []); l.push(i); }
    });
    bins[name] = g;
  }
  const query = (name, x0, y0, x1, y1) => {
    const seen = new Set(); const g = bins[name];
    for (let cx = Math.floor(x0 / G); cx <= Math.floor(x1 / G); cx++) for (let cy = Math.floor(y0 / G); cy <= Math.floor(y1 / G); cy++) for (const i of g.get(cx * 65536 + cy) || []) seen.add(i);
    return [...seen].sort((a, c) => a - c).map((i) => layers[name][i]);
  };

  // ---- Patterns ---------------------------------------------------------------------------------
  const settPattern = (() => {
    const c = off(8, 8); const x = c.getContext('2d');
    x.fillStyle = 'rgba(0,0,0,0)'; x.fillRect(0, 0, 8, 8);
    x.strokeStyle = P.sett; x.lineWidth = 1;
    x.beginPath(); x.moveTo(0, 0.5); x.lineTo(8, 0.5); x.moveTo(0, 4.5); x.lineTo(8, 4.5); x.moveTo(0.5, 0); x.lineTo(0.5, 4); x.moveTo(4.5, 4); x.lineTo(4.5, 8); x.stroke();
    return c;
  })();

  // ---- Tiles ------------------------------------------------------------------------------------
  const cache = new Map(); const CACHE_MAX = 64;
  v.clearTiles = () => cache.clear();
  v.setSun = (sun) => { v.sun = sun; cache.clear(); };
  const flatPath = (ctx, f, tf, close) => {
    ctx.moveTo(tf.X(f[0]), tf.Y(f[1]));
    for (let i = 2; i + 1 < f.length; i += 2) ctx.lineTo(tf.X(f[i]), tf.Y(f[i + 1]));
    if (close) ctx.closePath();
  };
  function renderTile(kind, li, tx, ty) {
    const ks = LADDER[li] * v.tileDpr;   // device px per metre in the tile
    const TW = TILE / ks;
    const x0 = tx * TW; const y0 = ty * TW; const x1 = x0 + TW; const y1 = y0 + TW;
    const c = off(TILE, TILE); const ctx = c.getContext('2d');
    const tf = { X: (x) => (x - x0) * ks, Y: (y) => (y1 - y) * ks, k: ks };
    if (kind === 'L') drawLamps(ctx, tf, x0, y0, x1, y1, li); else drawGround(ctx, tf, x0, y0, x1, y1, li);
    v.stats.tiles++;
    return c;
  }
  function tile(kind, li, tx, ty, make) {
    const key = `${kind}${li}:${tx}:${ty}`;
    let t = cache.get(key);
    if (t) { cache.delete(key); cache.set(key, t); return t; }
    if (!make) return null;
    t = renderTile(kind, li, tx, ty);
    cache.set(key, t);
    while (cache.size > CACHE_MAX) cache.delete(cache.keys().next().value);
    return t;
  }

  function drawGround(ctx, tf, x0, y0, x1, y1, li) {
    const k = tf.k; const zc = LADDER[li];
    ctx.fillStyle = P.ground; ctx.fillRect(0, 0, TILE, TILE);
    ctx.lineJoin = 'round'; ctx.lineCap = 'round';
    // Parks, water, rivers.
    for (const g of query('ground', x0 - 5, y0 - 5, x1 + 5, y1 + 5)) {
      if (g.kind === 'river') { ctx.strokeStyle = P.water; ctx.lineWidth = g.w * k; ctx.beginPath(); flatPath(ctx, g.line, tf, false); ctx.stroke(); continue; }
      ctx.fillStyle = g.kind === 'water' ? P.water : P[g.kind] || P.park;
      ctx.beginPath(); for (const r of g.rings) flatPath(ctx, r, tf, true); ctx.fill('evenodd');
      if (g.kind === 'water') { ctx.strokeStyle = P.waterEdge; ctx.lineWidth = Math.max(1, 0.8 * k); ctx.stroke(); }
    }
    // Squares.
    ctx.fillStyle = P.square; ctx.strokeStyle = P.squareEdge; ctx.lineWidth = Math.max(0.5, 0.4 * k);
    for (const s of query('squares', x0, y0, x1, y1)) { ctx.beginPath(); for (const r of s.rings) flatPath(ctx, r, tf, true); ctx.fill('evenodd'); ctx.stroke(); }
    // Streets: pavements, then the carriageways from the small to the big.
    const roads = query('roads', x0 - 20, y0 - 20, x1 + 20, y1 + 20).filter((r) => !(r.e.flags & F.TUNNEL));
    const order = (r) => [6, 5, 4, 3, 2, 1, 0, 7, 8, 9, 10].indexOf(r.e.cls);
    roads.sort((a, c) => order(c) - order(a) || a.e.id - c.e.id);
    for (const r of roads) {
      const e = r.e; if (e.cls >= 6) continue;
      ctx.strokeStyle = e.flags & F.BRIDGE ? '#8f8574' : P.pavement; ctx.lineWidth = (e.width + (e.cls <= 3 ? 4.5 : 2)) * k;
      ctx.beginPath(); flatPath(ctx, r.f, tf, false); ctx.stroke();
    }
    for (const r of roads) {
      const e = r.e; if (e.cls >= 6) continue;
      ctx.strokeStyle = P.kerb; ctx.lineWidth = (e.width + 0.5) * k; ctx.beginPath(); flatPath(ctx, r.f, tf, false); ctx.stroke();
    }
    for (const r of roads) {
      const e = r.e;
      ctx.strokeStyle = e.flags & F.WALK && e.cls < 6 ? P.road[6] : P.road[e.cls] || P.road[3];
      if (e.cls === 8 || (e.cls === 7 && e.flags & F.CYCLE)) ctx.strokeStyle = P.cycle;
      ctx.lineWidth = Math.max(e.cls >= 6 ? 1.4 : 1, e.width * k);
      if (e.flags & F.COVERED && e.cls >= 6) continue;   // porticoes: drawn over the buildings
      ctx.beginPath(); flatPath(ctx, r.f, tf, false); ctx.stroke();
      if (e.rough && zc >= 1.2) {
        ctx.save(); ctx.strokeStyle = ctx.createPattern(settPattern, 'repeat'); ctx.lineWidth = e.width * k * 0.96; ctx.beginPath(); flatPath(ctx, r.f, tf, false); ctx.stroke(); ctx.restore();
      }
    }
    if (zc >= 1.2) {
      // Markings: centre lines, cycle lanes, one-way arrows.
      for (const r of roads) {
        const e = r.e; if (e.cls > 5) continue;
        if (e.flags & F.CYCLE) {
          for (const side of e.flags & F.ONEWAY && !(e.flags & F.CONTRAFLOW) ? [1] : [1, -1]) {
            ctx.strokeStyle = P.cycle; ctx.lineWidth = 1.3 * k; ctx.beginPath(); offsetPath(ctx, e, tf, side * (e.width / 2 - 0.8)); ctx.stroke();
          }
        }
        if (!(e.flags & F.ONEWAY) && e.cls <= 3 && e.width >= 7) {
          ctx.strokeStyle = P.marking; ctx.lineWidth = Math.max(1, 0.15 * k); ctx.setLineDash([3 * k, 4 * k]); ctx.beginPath(); flatPath(ctx, r.f, tf, false); ctx.stroke(); ctx.setLineDash([]);
        }
        if (e.flags & F.ONEWAY && zc >= 2.4 && e.len > 18) arrows(ctx, e, tf, e.flags & F.CONTRAFLOW);
      }
    }
    // Tram and railway tracks.
    for (const rl of query('rails', x0 - 5, y0 - 5, x1 + 5, y1 + 5)) {
      if (!rl.tram) { ctx.strokeStyle = '#a89f90'; ctx.lineWidth = 3.4 * k; ctx.beginPath(); flatPath(ctx, rl.f, tf, false); ctx.stroke(); }
      ctx.strokeStyle = rl.tram ? P.tram : P.rail; ctx.lineWidth = Math.max(0.8, 0.14 * k);
      for (const s of [-0.72, 0.72]) { ctx.beginPath(); offsetFlat(ctx, rl.f, tf, s); ctx.stroke(); }
      if (!rl.tram && zc >= 2.4) { ctx.setLineDash([0.25 * k, 0.45 * k]); ctx.lineWidth = 2 * k; ctx.strokeStyle = 'rgba(80,70,60,0.45)'; ctx.beginPath(); flatPath(ctx, rl.f, tf, false); ctx.stroke(); ctx.setLineDash([]); }
    }
    // Zebra crossings.
    if (zc >= 1.2) {
      ctx.strokeStyle = 'rgba(250,250,245,0.9)';
      for (const c of query('crossings', x0, y0, x1, y1)) {
        const ux = Math.cos(c.a); const uy = Math.sin(c.a); const nx = -uy; const ny = ux;
        ctx.lineWidth = 0.5 * k;
        ctx.beginPath();
        for (let s = -c.w / 2 + 0.5; s <= c.w / 2 - 0.5; s += 0.9) {
          const px = c.x + nx * s; const py = c.y + ny * s;
          ctx.moveTo(tf.X(px - ux * 1.5), tf.Y(py - uy * 1.5)); ctx.lineTo(tf.X(px + ux * 1.5), tf.Y(py + uy * 1.5));
        }
        ctx.stroke();
      }
    }
    // Shadows, then the buildings' roofs.
    const blds = query('buildings', x0 - 60, y0 - 60, x1 + 60, y1 + 60);
    const az = v.sun.az * Math.PI / 180; const alt = Math.max(8, v.sun.alt) * Math.PI / 180;
    const sx = -Math.sin(az); const sy = -Math.cos(az); const sl = Math.min(3, 1 / Math.tan(alt));
    ctx.fillStyle = P.shadow;
    for (const bd of blds) {
      if (bd.kind === 1) continue;
      const L = Math.min(45, bd.h * sl);
      ctx.beginPath();
      for (const t of [0.5, 1]) { const dx = sx * L * t; const dy = sy * L * t; ctx.moveTo(tf.X(bd.f[0] + dx), tf.Y(bd.f[1] + dy)); for (let i = 2; i + 1 < bd.f.length; i += 2) ctx.lineTo(tf.X(bd.f[i] + dx), tf.Y(bd.f[i + 1] + dy)); ctx.closePath(); }
      ctx.fill();
    }
    for (const bd of blds) {
      if (bd.bb[2] < x0 - 1 || bd.bb[0] > x1 + 1 || bd.bb[3] < y0 - 1 || bd.bb[1] > y1 + 1) continue;
      ctx.fillStyle = bd.kind === 1 ? P.canopy : bd.kind === 2 ? P.church : bd.kind === 3 ? P.historic : P.roofs[bd.c % P.roofs.length];
      ctx.beginPath(); flatPath(ctx, bd.f, tf, true); ctx.fill();
      if (bd.kind !== 1) { ctx.strokeStyle = P.roofEdge; ctx.lineWidth = Math.max(0.6, 0.35 * k); ctx.stroke(); }
      // A lit edge towards the sun, at close range: the roofs read as volumes.
      if (zc >= 2.4 && bd.kind !== 1) { ctx.save(); ctx.clip(); ctx.strokeStyle = 'rgba(255,245,225,0.28)'; ctx.lineWidth = 1.6 * k; ctx.beginPath(); flatPath(ctx, bd.f.map((q, i) => q - (i % 2 ? sy : sx) * 0.9), tf, true); ctx.stroke(); ctx.restore(); }
    }
    // Porticoes: the covered walks, seen through the buildings above them.
    for (const r of roads) {
      const e = r.e; if (!(e.flags & F.COVERED)) continue;
      ctx.strokeStyle = P.portico; ctx.lineWidth = Math.max(2, (e.cls >= 6 ? 3.6 : e.width) * k); ctx.lineCap = 'butt';
      ctx.beginPath(); flatPath(ctx, r.f, tf, false); ctx.stroke();
      if (zc >= 1.2) { ctx.strokeStyle = P.porticoCol; ctx.lineWidth = Math.max(1, 0.5 * k); ctx.setLineDash([0.6 * k, 3.4 * k]); ctx.beginPath(); offsetPath(ctx, e, tf, 1.7); ctx.stroke(); ctx.beginPath(); offsetPath(ctx, e, tf, -1.7); ctx.stroke(); ctx.setLineDash([]); }
      ctx.lineCap = 'round';
    }
    // Trees and fountains.
    for (const t of query('trees', x0 - 5, y0 - 5, x1 + 5, y1 + 5)) {
      const X = tf.X(t.x); const Y = tf.Y(t.y); const R = t.r * k;
      ctx.fillStyle = 'rgba(40,50,30,0.22)'; ctx.beginPath(); ctx.arc(X + sx * R * 0.7, Y - sy * R * 0.7, R, 0, 7); ctx.fill();
      ctx.fillStyle = P.treeDark; ctx.beginPath(); ctx.arc(X, Y, R, 0, 7); ctx.fill();
      ctx.fillStyle = P.tree; ctx.beginPath(); ctx.arc(X - R * 0.15, Y - R * 0.15, R * 0.78, 0, 7); ctx.fill();
      if (zc >= 2.4) { ctx.fillStyle = P.treeHi; ctx.beginPath(); ctx.arc(X - R * 0.35, Y - R * 0.35, R * 0.35, 0, 7); ctx.fill(); }
    }
    for (const f of query('fountains', x0 - 5, y0 - 5, x1 + 5, y1 + 5)) {
      ctx.fillStyle = '#c9c1b0'; ctx.beginPath(); ctx.arc(tf.X(f.x), tf.Y(f.y), 3.2 * k, 0, 7); ctx.fill();
      ctx.fillStyle = P.fountain; ctx.beginPath(); ctx.arc(tf.X(f.x), tf.Y(f.y), 2.6 * k, 0, 7); ctx.fill();
    }
    // Shop fronts: a dot by each kitchen and shop, at close range.
    if (zc >= 2.4) for (const s of query('shops', x0, y0, x1, y1)) { ctx.fillStyle = kindColour(s.kind); ctx.beginPath(); ctx.arc(tf.X(s.x), tf.Y(s.y), 0.9 * k, 0, 7); ctx.fill(); }
  }

  function drawLamps(ctx, tf, x0, y0, x1, y1) {
    const k = tf.k;
    ctx.clearRect(0, 0, TILE, TILE);
    const glow = glowSprite();
    ctx.globalAlpha = 0.55;
    for (const r of query('roads', x0 - 30, y0 - 30, x1 + 30, y1 + 30)) {
      const e = r.e; if (e.cls > 5 && !(e.flags & F.COVERED)) continue;
      const gap = e.cls <= 1 ? 24 : 32;
      for (let d = gap / 2; d < e.len; d += gap) {
        const p = city.pointOn(e.id, d, (e.width / 2 + 0.6) * ((Math.floor(d / gap) % 2) ? 1 : -1));
        const R = (e.flags & F.COVERED ? 5 : 9) * k;
        ctx.drawImage(glow, tf.X(p.x) - R, tf.Y(p.y) - R, 2 * R, 2 * R);
      }
    }
    ctx.globalAlpha = 0.8;
    ctx.fillStyle = 'rgba(255,205,120,0.9)';
    for (const s of query('shops', x0, y0, x1, y1)) { const R = 5 * k; ctx.drawImage(glow, tf.X(s.x) - R, tf.Y(s.y) - R, 2 * R, 2 * R); }
    ctx.globalAlpha = 1;
  }
  let glowC = null;
  function glowSprite() {
    if (glowC) return glowC;
    glowC = off(64, 64); const x = glowC.getContext('2d');
    const gr = x.createRadialGradient(32, 32, 0, 32, 32, 32);
    gr.addColorStop(0, 'rgba(255,236,190,1)'); gr.addColorStop(0.15, 'rgba(255,220,160,0.65)'); gr.addColorStop(0.45, 'rgba(255,200,130,0.16)'); gr.addColorStop(1, 'rgba(255,200,120,0)');
    x.fillStyle = gr; x.fillRect(0, 0, 64, 64);
    return glowC;
  }
  v.glow = glowSprite;

  function offsetPath(ctx, e, tf, off) {
    for (let i = 0; i < e.pts.length; i++) {
      const p = e.pts[i]; const q = e.pts[Math.min(i + 1, e.pts.length - 1)]; const o = e.pts[Math.max(i - 1, 0)];
      const dx = q[0] - o[0]; const dy = q[1] - o[1]; const l = Math.hypot(dx, dy) || 1;
      const X = tf.X(p[0] + dy / l * off); const Y = tf.Y(p[1] - dx / l * off);
      if (i === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
    }
  }
  function offsetFlat(ctx, f, tf, off) {
    const n = f.length / 2;
    for (let i = 0; i < n; i++) {
      const j = Math.min(i + 1, n - 1); const h = Math.max(i - 1, 0);
      const dx = f[2 * j] - f[2 * h]; const dy = f[2 * j + 1] - f[2 * h + 1]; const l = Math.hypot(dx, dy) || 1;
      const X = tf.X(f[2 * i] + dy / l * off); const Y = tf.Y(f[2 * i + 1] - dx / l * off);
      if (i === 0) ctx.moveTo(X, Y); else ctx.lineTo(X, Y);
    }
  }
  function arrows(ctx, e, tf, contra) {
    ctx.fillStyle = 'rgba(255,255,255,0.75)';
    for (let d = 9; d < e.len - 6; d += 26) {
      const p = city.pointOn(e.id, d, 0); const k = tf.k;
      const X = tf.X(p.x); const Y = tf.Y(p.y); const ux = p.hx; const uy = -p.hy;
      ctx.beginPath(); ctx.moveTo(X + ux * 2.2 * k, Y + uy * 2.2 * k); ctx.lineTo(X - ux * 1.2 * k - uy * 1.1 * k, Y - uy * 1.2 * k + ux * 1.1 * k); ctx.lineTo(X - ux * 1.2 * k + uy * 1.1 * k, Y - uy * 1.2 * k - ux * 1.1 * k); ctx.fill();
      if (contra) { const q = city.pointOn(e.id, d + 4, -(e.width / 2 - 0.9)); ctx.fillStyle = P.cycle; ctx.beginPath(); ctx.arc(tf.X(q.x), tf.Y(q.y), 0.55 * k, 0, 7); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.75)'; }
    }
  }

  // ---- Camera -------------------------------------------------------------------------------------
  v.resize = () => {
    // Above twice the CSS pixels a phone shows little more and fills three times the pixels: capped.
    const dpr = Math.min((typeof window !== 'undefined' && window.devicePixelRatio) || 1, opts.maxDpr || 2);
    const W = Math.round(canvas.clientWidth * dpr); const H = Math.round(canvas.clientHeight * dpr);
    if (canvas.width !== W || canvas.height !== H) { canvas.width = W; canvas.height = H; }
    v.dpr = dpr; v.W = W; v.H = H;
    const td = Math.min(dpr, opts.maxTileDpr || 2);
    if (td !== v.tileDpr) { v.tileDpr = td; cache.clear(); }
  };
  v.toScreen = (x, y) => [(x - v.cam.x) * v.cam.z * v.dpr + v.W / 2, (v.cam.y - y) * v.cam.z * v.dpr + v.H / 2];
  v.toWorld = (cssX, cssY) => [v.cam.x + (cssX * v.dpr - v.W / 2) / (v.cam.z * v.dpr), v.cam.y - (cssY * v.dpr - v.H / 2) / (v.cam.z * v.dpr)];

  // ---- A frame ------------------------------------------------------------------------------------
  v.draw = (fr) => {
    const t0 = (typeof performance !== 'undefined' ? performance : Date).now();
    v.resize();
    if (fr.cam) v.cam = { ...fr.cam };
    const ctx = canvas.getContext('2d');
    const W = v.W; const H = v.H; const k = v.cam.z * v.dpr;
    ctx.setTransform(1, 0, 0, 1, 0, 0);
    ctx.fillStyle = P.ground; ctx.fillRect(0, 0, W, H);
    const [wx0, wy1] = v.toWorld(0, 0); const [wx1, wy0] = v.toWorld(W / v.dpr, H / v.dpr);
    // The tiles: the level just above the zoom; missing ones drawn a few a frame, a coarser one meanwhile.
    let li = LADDER.findIndex((z) => z >= v.cam.z * 0.85); if (li < 0) li = LADDER.length - 1;
    let budget = fr.tileBudget ?? 1; let coarse = 4;
    const placeTiles = (kind, alpha) => {
      const TW = TILE / (LADDER[li] * v.tileDpr);
      for (let ty = Math.floor(wy0 / TW); ty <= Math.floor(wy1 / TW); ty++) for (let tx = Math.floor(wx0 / TW); tx <= Math.floor(wx1 / TW); tx++) {
        const key = `${kind}${li}:${tx}:${ty}`;
        let t = cache.has(key) ? tile(kind, li, tx, ty, false) : budget > 0 ? (budget--, tile(kind, li, tx, ty, true)) : null;
        let TWd = TW; let ox = tx; let oy = ty;
        if (!t) {
          // A coarser tile covering this one; if none, one two levels down is drawn now (it is
          // cheap: few details), so the view is never blank while the fine tiles come.
          for (let lj = li - 1; lj >= 0 && !t; lj--) { const TW2 = TILE / (LADDER[lj] * v.tileDpr); const qx = Math.floor(tx * TW / TW2); const qy = Math.floor(ty * TW / TW2); t = tile(kind, lj, qx, qy, false); if (t) { TWd = TW2; ox = qx; oy = qy; } }
          if (!t && kind === 'G' && coarse > 0) { const lj = Math.max(0, li - 2); const TW2 = TILE / (LADDER[lj] * v.tileDpr); ox = Math.floor(tx * TW / TW2); oy = Math.floor(ty * TW / TW2); TWd = TW2; t = tile(kind, lj, ox, oy, true); coarse--; }
          if (!t) continue;
        }
        const [X, Y] = v.toScreen(ox * TWd, (oy + 1) * TWd);
        ctx.globalAlpha = alpha; ctx.drawImage(t, X, Y, TWd * k + 0.5, TWd * k + 0.5); ctx.globalAlpha = 1;
      }
    };
    placeTiles('G', 1);
    const S = (x, y) => [(x - v.cam.x) * k + W / 2, (v.cam.y - y) * k + H / 2];
    const inView = (x, y, m = 40) => { const [X, Y] = S(x, y); return X > -m && Y > -m && X < W + m && Y < H + m; };
    const px = Math.max(1, k);   // device px per metre, at least one
    // Wet streets: darker, with a sheen.
    const rain = fr.rain || 0;
    if (rain > 0.05) { ctx.fillStyle = `rgba(40,55,75,${0.16 * rain})`; ctx.fillRect(0, 0, W, H); }
    // The route.
    if (fr.route && fr.route.length > 1) {
      ctx.lineJoin = 'round'; ctx.lineCap = 'round';
      for (const [col, w] of [['rgba(255,255,255,0.9)', 7], [P.app, 4.2]]) {
        ctx.strokeStyle = col; ctx.lineWidth = Math.max(w * v.dpr, w * 0.35 * k);
        ctx.beginPath(); fr.route.forEach(([x, y], i) => { const [X, Y] = S(x, y); if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); }); ctx.stroke();
      }
      ctx.strokeStyle = 'rgba(255,255,255,0.85)'; ctx.lineWidth = 1.6 * v.dpr; ctx.setLineDash([2 * v.dpr, 14 * v.dpr]); ctx.lineDashOffset = -((fr.now || 0) * 30 * v.dpr) % (16 * v.dpr);
      ctx.beginPath(); fr.route.forEach(([x, y], i) => { const [X, Y] = S(x, y); if (i) ctx.lineTo(X, Y); else ctx.moveTo(X, Y); }); ctx.stroke(); ctx.setLineDash([]);
    }
    // People.
    for (const p of fr.peds || []) {
      if (!inView(p.x, p.y)) continue;
      const [X, Y] = S(p.x, p.y); const r = Math.max(2.2 * v.dpr, 0.32 * k);
      const bob = Math.sin(p.ph || 0) * r * 0.25;
      ctx.fillStyle = p.shirt; ctx.beginPath(); ctx.ellipse(X, Y, r * 1.25, r * 0.85, Math.atan2(-p.hy, p.hx) + Math.PI / 2, 0, 7); ctx.fill();
      ctx.fillStyle = '#3a2c22'; ctx.beginPath(); ctx.arc(X + p.hx * bob, Y - p.hy * bob, r * 0.62, 0, 7); ctx.fill();
    }
    // Places that matter now (or after the night, when they must stay readable: fr.markersOnTop).
    const markers = () => { for (const mk of fr.markers || []) { if (inView(mk.x, mk.y, 60)) drawMarker(ctx, mk, S(mk.x, mk.y), fr.now || 0); } };
    if (!fr.markersOnTop) markers();
    // Trams, cars, buses.
    for (const tr of fr.trams || []) {
      if (!tr.head || !inView(tr.x, tr.y, 200)) continue;
      drawBox(ctx, S, tr.x, tr.y, tr.hx, tr.hy, tr.len, 2.5, opts.tramColour || P.tramBody, k, 'tram');
    }
    for (const c of fr.cars || []) {
      if (!inView(c.x, c.y, 60)) continue;
      drawBox(ctx, S, c.x, c.y, c.hx, c.hy, c.len, c.w, c.color, k, c.kind);
    }
    // Traffic lights near the rider.
    if (fr.signals && k > 1.5) {
      for (const sg of fr.signals) {
        if (!inView(sg.x, sg.y)) continue;
        const [X, Y] = S(sg.x, sg.y); const r = Math.max(2.5 * v.dpr, 0.45 * k);
        ctx.fillStyle = '#222'; ctx.beginPath(); ctx.arc(X, Y, r * 1.5, 0, 7); ctx.fill();
        ctx.fillStyle = sg.state === 'red' ? '#ff3b2f' : sg.state === 'amber' ? '#ffb22e' : '#3fdc73'; ctx.beginPath(); ctx.arc(X, Y, r, 0, 7); ctx.fill();
      }
    }
    // Riders.
    const riders = [...(fr.riders || [])].sort((a, c) => (a.me ? 2 : a.parked ? 0 : 1) - (c.me ? 2 : c.parked ? 0 : 1));
    for (const r of riders) { if (inView(r.x, r.y, 80)) drawRider(ctx, r, S(r.x, r.y), k, fr); }
    // Night: the sky's colour, then the lamps, windows and lights.
    const light = fr.light ?? 1;
    if (light < 0.98) {
      ctx.globalCompositeOperation = 'multiply';
      const [R, Gc, B] = sky(light); ctx.fillStyle = `rgb(${R},${Gc},${B})`; ctx.fillRect(0, 0, W, H);
      ctx.globalCompositeOperation = 'lighter';
      const lampA = Math.max(0, Math.min(1, (0.6 - light) * 2.4));
      if (lampA > 0) {
        // The lamp tiles at the same level (made at most one a frame).
        budget = Math.max(budget, 1);
        placeTiles('L', lampA * 0.85);
        const glow = glowSprite();
        ctx.globalAlpha = lampA;
        for (const c of fr.cars || []) { if (!inView(c.x, c.y)) continue; const [X, Y] = S(c.x + c.hx * (c.len / 2 + 4), c.y + c.hy * (c.len / 2 + 4)); const R2 = 7 * k; ctx.drawImage(glow, X - R2, Y - R2, 2 * R2, 2 * R2); }
        for (const r of fr.riders || []) { if (!r.lights || !inView(r.x, r.y)) continue; const [X, Y] = S(r.x + r.hx * 6, r.y + r.hy * 6); const R2 = (r.me ? 11 : 8) * k; ctx.drawImage(glow, X - R2, Y - R2, 2 * R2, 2 * R2); }
        ctx.globalAlpha = 1;
      }
      ctx.globalCompositeOperation = 'source-over';
    }
    if (fr.markersOnTop) markers();
    // Rain: streaks falling across the view.
    if (rain > 0.05) {
      const n = Math.round(220 * rain * (W * H) / (1200 * 800));
      ctx.strokeStyle = `rgba(210,225,240,${0.35 + 0.25 * rain})`; ctx.lineWidth = Math.max(1, v.dpr * 0.9);
      ctx.beginPath();
      const tt = (fr.now || 0);
      for (let i = 0; i < n; i++) {
        const sx = hash(i, 17) / 4294967296; const sy = hash(i, 91) / 4294967296; const sp = 0.8 + (hash(i, 7) % 100) / 200;
        const X = ((sx * W + tt * 60 * v.dpr * sp) % (W + 40)) - 20; const Y = ((sy * H + tt * 900 * v.dpr * sp) % (H + 40)) - 20;
        ctx.moveTo(X, Y); ctx.lineTo(X - 4 * v.dpr, Y - 16 * v.dpr);
      }
      ctx.stroke();
    }
    // The credit, always.
    const credit = opts.credit || '© OpenStreetMap contributors';
    ctx.font = `${11 * v.dpr}px ${font}`;
    const tw = ctx.measureText(credit).width;
    ctx.fillStyle = 'rgba(255,255,255,0.75)'; ctx.fillRect(W - tw - 12 * v.dpr, H - 18 * v.dpr, tw + 12 * v.dpr, 18 * v.dpr);
    ctx.fillStyle = '#333'; ctx.textAlign = 'right'; ctx.textBaseline = 'middle'; ctx.fillText(credit, W - 6 * v.dpr, H - 9 * v.dpr);
    v.stats.ms = (typeof performance !== 'undefined' ? performance : Date).now() - t0;
  };

  function drawBox(ctx, S, x, y, hx, hy, len, w, col, k, kind) {
    const [X, Y] = S(x, y);
    const a = Math.atan2(-hy, hx);
    ctx.save(); ctx.translate(X, Y); ctx.rotate(a);
    const L = len * k; const Wd = w * k;
    ctx.fillStyle = 'rgba(30,25,20,0.25)'; rr(ctx, -L / 2 + 0.6 * k, -Wd / 2 + 0.6 * k, L, Wd, Math.min(Wd / 3, 0.6 * k)); ctx.fill();
    ctx.fillStyle = col; rr(ctx, -L / 2, -Wd / 2, L, Wd, Math.min(Wd / 3, 0.6 * k)); ctx.fill();
    if (kind === 'bus' || kind === 'tram') {
      ctx.fillStyle = 'rgba(255,255,255,0.28)'; ctx.fillRect(-L / 2 + 0.5 * k, -Wd / 2 + 0.35 * k, L - 1 * k, Wd - 0.7 * k);
      ctx.fillStyle = 'rgba(0,0,0,0.18)'; for (let s = -L / 2 + 2 * k; s < L / 2 - 1 * k; s += (kind === 'tram' ? 7 : 3.2) * k) ctx.fillRect(s, -Wd / 2, 0.25 * k, Wd);
      ctx.fillStyle = 'rgba(30,40,50,0.75)'; ctx.fillRect(L / 2 - 1.2 * k, -Wd / 2 + 0.3 * k, 0.8 * k, Wd - 0.6 * k);
    } else {
      ctx.fillStyle = 'rgba(30,40,50,0.72)'; ctx.fillRect(L * 0.12, -Wd / 2 + 0.25 * k, L * 0.16, Wd - 0.5 * k); ctx.fillRect(-L * 0.36, -Wd / 2 + 0.3 * k, L * 0.1, Wd - 0.6 * k);
      ctx.fillStyle = 'rgba(255,255,255,0.18)'; ctx.fillRect(-L * 0.24, -Wd / 2 + 0.3 * k, L * 0.34, Wd - 0.6 * k);
      if (kind === 'taxi' && k > 2) { ctx.fillStyle = '#222'; ctx.fillRect(-0.3 * k, -0.35 * k, 0.6 * k, 0.7 * k); }
    }
    ctx.restore();
  }

  function drawRider(ctx, r, [X, Y], k, fr) {
    // Drawn larger than life when far out, so a rider always reads.
    const s = Math.max(k * 1.7, 12 * v.dpr);
    const a = Math.atan2(-r.hy, r.hx);
    ctx.save(); ctx.translate(X, Y); ctx.rotate(a);
    if (r.fallen) ctx.rotate(1.2);
    if (r.afoot) {
      // On foot (the bicycle parked): shoulders, the bag held at the side, the helmet; legs a-stride.
      // Drawn larger than a person is, as the bicycle is, so it reads at any zoom.
      ctx.scale(2.4, 2.4);
      const st2 = Math.sin((fr.now || 0) * 9 + X * 0.01) * 0.22 * s * Math.min(1, (r.v ?? 1.5) / 1.5);
      ctx.fillStyle = 'rgba(20,20,20,0.22)'; ctx.beginPath(); ctx.ellipse(0.05 * s, 0.12 * s, 0.42 * s, 0.4 * s, 0, 0, 7); ctx.fill();
      ctx.fillStyle = '#2a2a2a'; rr(ctx, st2 - 0.12 * s, -0.24 * s, 0.24 * s, 0.13 * s, 0.06 * s); ctx.fill(); rr(ctx, -st2 - 0.12 * s, 0.11 * s, 0.24 * s, 0.13 * s, 0.06 * s); ctx.fill();
      ctx.fillStyle = r.jacket || '#2f3a44'; ctx.beginPath(); ctx.ellipse(0, 0, 0.24 * s, 0.4 * s, 0, 0, 7); ctx.fill();
      if (r.bag !== false) { ctx.fillStyle = r.bagColour || P.app; rr(ctx, -0.22 * s, 0.38 * s, 0.44 * s, 0.34 * s, 0.06 * s); ctx.fill(); }
      ctx.fillStyle = r.color || '#e05a3a'; ctx.beginPath(); ctx.arc(0.06 * s, 0, 0.22 * s, 0, 7); ctx.fill();
      ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.beginPath(); ctx.arc(0.12 * s, -0.08 * s, 0.07 * s, 0, 7); ctx.fill();
      ctx.restore();
      riderTags(ctx, r, X, Y, s);
      return;
    }
    ctx.fillStyle = 'rgba(20,20,20,0.25)'; ctx.beginPath(); ctx.ellipse(0.2 * s, 0.25 * s, 1.1 * s, 0.38 * s, 0, 0, 7); ctx.fill();
    // Wheels and frame.
    ctx.fillStyle = '#1e1e1e';
    rr(ctx, 0.45 * s, -0.09 * s, 0.62 * s, 0.18 * s, 0.09 * s); ctx.fill();
    rr(ctx, -1.07 * s, -0.09 * s, 0.62 * s, 0.18 * s, 0.09 * s); ctx.fill();
    ctx.strokeStyle = r.frame || '#555'; ctx.lineWidth = 0.12 * s; ctx.beginPath(); ctx.moveTo(-0.76 * s, 0); ctx.lineTo(0.76 * s, 0); ctx.stroke();
    if (r.cargo) { ctx.fillStyle = '#6b5a45'; rr(ctx, 0.5 * s, -0.42 * s, 0.75 * s, 0.84 * s, 0.1 * s); ctx.fill(); }
    // Handlebar, the rider's shoulders and the bag.
    ctx.strokeStyle = '#333'; ctx.lineWidth = 0.1 * s; ctx.beginPath(); ctx.moveTo(0.48 * s, -0.36 * s); ctx.lineTo(0.48 * s, 0.36 * s); ctx.stroke();
    if (r.parked) {
      // A bicycle locked, nobody on it: the saddle and a lock on the back wheel.
      ctx.fillStyle = '#2b2b2b'; rr(ctx, -0.32 * s, -0.12 * s, 0.34 * s, 0.24 * s, 0.1 * s); ctx.fill();
      ctx.strokeStyle = '#f2b632'; ctx.lineWidth = 0.09 * s; ctx.beginPath(); ctx.arc(-0.76 * s, 0, 0.2 * s, 0, 7); ctx.stroke();
      ctx.restore();
      riderTags(ctx, r, X, Y, s);
      return;
    }
    ctx.fillStyle = r.jacket || '#2f3a44'; ctx.beginPath(); ctx.ellipse(0, 0, 0.3 * s, 0.45 * s, 0, 0, 7); ctx.fill();
    if (r.bag !== false) { ctx.fillStyle = r.bagColour || P.app; rr(ctx, -0.62 * s, -0.36 * s, 0.5 * s, 0.72 * s, 0.07 * s); ctx.fill(); ctx.fillStyle = 'rgba(255,255,255,0.8)'; ctx.fillRect(-0.45 * s, -0.08 * s, 0.16 * s, 0.16 * s); }
    ctx.fillStyle = r.color || '#e05a3a'; ctx.beginPath(); ctx.arc(0.16 * s, 0, 0.24 * s, 0, 7); ctx.fill();
    ctx.fillStyle = 'rgba(255,255,255,0.45)'; ctx.beginPath(); ctx.arc(0.22 * s, -0.08 * s, 0.08 * s, 0, 7); ctx.fill();
    ctx.restore();
    riderTags(ctx, r, X, Y, s);
  }

  /** The ring round me, the name, the speech bubble. */
  function riderTags(ctx, r, X, Y, s) {
    if (r.me) { ctx.strokeStyle = 'rgba(255,255,255,0.9)'; ctx.lineWidth = 2 * v.dpr; ctx.beginPath(); ctx.arc(X, Y, s * 1.35, 0, 7); ctx.stroke(); }
    if (r.label) {
      ctx.font = `700 ${11 * v.dpr}px ${font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      const tw = ctx.measureText(r.label).width + 8 * v.dpr;
      ctx.fillStyle = 'rgba(25,30,35,0.72)'; rr(ctx, X - tw / 2, Y - s * 1.5 - 16 * v.dpr, tw, 15 * v.dpr, 4 * v.dpr); ctx.fill();
      ctx.fillStyle = r.color || '#fff'; ctx.fillRect(X - tw / 2, Y - s * 1.5 - 16 * v.dpr, 3 * v.dpr, 15 * v.dpr);
      ctx.fillStyle = '#fff'; ctx.fillText(r.label, X + 1 * v.dpr, Y - s * 1.5 - 2.5 * v.dpr);
    }
    if (r.bubble) {
      ctx.font = `600 ${12 * v.dpr}px ${font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'bottom';
      const tw = ctx.measureText(r.bubble).width + 12 * v.dpr; const by = Y - s * 1.5 - (r.label ? 22 : 4) * v.dpr;
      ctx.fillStyle = 'rgba(255,255,255,0.95)'; rr(ctx, X - tw / 2, by - 20 * v.dpr, tw, 19 * v.dpr, 9 * v.dpr); ctx.fill();
      ctx.fillStyle = '#222'; ctx.fillText(r.bubble, X, by - 4 * v.dpr);
    }
  }

  function drawMarker(ctx, mk, [X, Y], now) {
    const d = v.dpr; const r = (mk.big ? 13 : 9) * d;
    if (mk.pulse) {
      const ph = (now * 0.9) % 1;
      ctx.strokeStyle = mk.color; ctx.globalAlpha = 1 - ph; ctx.lineWidth = 3 * d;
      ctx.beginPath(); ctx.arc(X, Y, r + ph * 22 * d, 0, 7); ctx.stroke(); ctx.globalAlpha = 1;
    }
    if (mk.pin) {
      ctx.fillStyle = 'rgba(0,0,0,0.25)'; ctx.beginPath(); ctx.ellipse(X, Y, r * 0.6, r * 0.25, 0, 0, 7); ctx.fill();
      ctx.fillStyle = mk.color; ctx.beginPath(); ctx.moveTo(X, Y); ctx.arc(X, Y - r * 1.9, r, Math.PI * 0.75, Math.PI * 2.25); ctx.closePath(); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 2 * d; ctx.stroke();
      glyph(ctx, mk.glyph, X, Y - r * 1.9, r * 0.62, '#fff');
    } else {
      ctx.fillStyle = mk.color; ctx.beginPath(); ctx.arc(X, Y, r * 0.8, 0, 7); ctx.fill();
      ctx.strokeStyle = '#fff'; ctx.lineWidth = 1.6 * d; ctx.stroke();
      glyph(ctx, mk.glyph, X, Y, r * 0.5, '#fff');
    }
    if (mk.label) {
      ctx.font = `600 ${11 * d}px ${font}`; ctx.textAlign = 'center'; ctx.textBaseline = 'top';
      const ly = Y + (mk.pin ? 3 : r) * d;
      const tw = ctx.measureText(mk.label).width + 8 * d;
      ctx.fillStyle = 'rgba(255,255,255,0.88)'; rr(ctx, X - tw / 2, ly, tw, 15 * d, 4 * d); ctx.fill();
      ctx.fillStyle = '#222'; ctx.fillText(mk.label, X, ly + 2 * d);
    }
  }

  /** A small overview of the whole city (roads, water, parks) for a minimap, drawn once. */
  v.overview = (size = 220) => {
    const [x0, y0, x1, y1] = city.bounds;
    const sc = size / Math.max(x1 - x0, y1 - y0);
    const c = off(Math.round((x1 - x0) * sc), Math.round((y1 - y0) * sc)); const ctx = c.getContext('2d');
    const tf = { X: (x) => (x - x0) * sc, Y: (y) => (y1 - y) * sc, k: sc };
    ctx.fillStyle = P.ground; ctx.fillRect(0, 0, c.width, c.height);
    for (const g of layers.ground) { if (g.line) continue; ctx.fillStyle = g.kind === 'water' ? P.water : P.park; ctx.beginPath(); for (const r of g.rings) flatPath(ctx, r, tf, true); ctx.fill('evenodd'); }
    for (const g of layers.ground) if (g.line) { ctx.strokeStyle = P.water; ctx.lineWidth = g.w * sc; ctx.beginPath(); flatPath(ctx, g.line, tf, false); ctx.stroke(); }
    ctx.lineCap = 'round';
    for (const r of layers.roads) { const e = r.e; ctx.strokeStyle = e.cls <= 2 ? '#8d8a84' : e.cls >= 6 ? '#cbbfa7' : '#a9a59d'; ctx.lineWidth = Math.max(0.6, e.width * sc * 0.8); ctx.beginPath(); flatPath(ctx, r.f, tf, false); ctx.stroke(); }
    return { canvas: c, x0, y0, x1, y1, sc };
  };
  return v;
}

function rr(ctx, x, y, w, h, r) { ctx.beginPath(); ctx.moveTo(x + r, y); ctx.arcTo(x + w, y, x + w, y + h, r); ctx.arcTo(x + w, y + h, x, y + h, r); ctx.arcTo(x, y + h, x, y, r); ctx.arcTo(x, y, x + w, y, r); ctx.closePath(); }

/** The colour of a kind of place. */
export function kindColour(kind) {
  return {
    pizzeria: '#d9542b', restaurant: '#c0392b', sushi: '#e26a8d', asian: '#c94f2c', indian: '#d17a22', kebab: '#b5651d', burger: '#a8481f', fast_food: '#b8562a',
    sandwich: '#a07a3a', mexican: '#c1632f', soup: '#d08b2c', cafe: '#7a4f30', drinks: '#9b59b6', bar: '#8e44ad', ice_cream: '#4fb3d9', pharmacy: '#2e9e5b',
    chemist: '#3aa66b', bakery: '#c9953f', pastry: '#d88fa8', supermarket: '#2f7fc1', convenience: '#3b8fd0', greengrocer: '#5aa33e', deli: '#a3553a',
    florist: '#d6609f', drinks_shop: '#7d3c98',
  }[kind] || '#777';
}

/** Small vector glyphs for the markers (no emoji: they differ on every device). */
export function glyph(ctx, name, x, y, r, col) {
  ctx.save(); ctx.translate(x, y); ctx.fillStyle = col; ctx.strokeStyle = col; ctx.lineWidth = r * 0.28; ctx.lineCap = 'round'; ctx.lineJoin = 'round';
  switch (name) {
    case 'bag': ctx.fillRect(-r * 0.7, -r * 0.35, r * 1.4, r * 1.1); ctx.beginPath(); ctx.arc(0, -r * 0.35, r * 0.45, Math.PI, 0); ctx.stroke(); break;
    case 'house': ctx.beginPath(); ctx.moveTo(-r * 0.8, 0); ctx.lineTo(0, -r * 0.8); ctx.lineTo(r * 0.8, 0); ctx.lineTo(r * 0.55, 0); ctx.lineTo(r * 0.55, r * 0.75); ctx.lineTo(-r * 0.55, r * 0.75); ctx.lineTo(-r * 0.55, 0); ctx.closePath(); ctx.fill(); break;
    case 'drop': ctx.beginPath(); ctx.moveTo(0, -r * 0.9); ctx.quadraticCurveTo(r * 0.8, r * 0.1, 0, r * 0.75); ctx.quadraticCurveTo(-r * 0.8, r * 0.1, 0, -r * 0.9); ctx.fill(); break;
    case 'cup': ctx.fillRect(-r * 0.6, -r * 0.4, r * 0.95, r * 0.95); ctx.beginPath(); ctx.arc(r * 0.45, r * 0.05, r * 0.3, -1.4, 1.4); ctx.stroke(); break;
    case 'wrench': ctx.beginPath(); ctx.moveTo(-r * 0.6, r * 0.6); ctx.lineTo(r * 0.3, -r * 0.3); ctx.stroke(); ctx.beginPath(); ctx.arc(r * 0.42, -r * 0.42, r * 0.36, 0, 7); ctx.stroke(); break;
    case 'cross': ctx.fillRect(-r * 0.25, -r * 0.75, r * 0.5, r * 1.5); ctx.fillRect(-r * 0.75, -r * 0.25, r * 1.5, r * 0.5); break;
    case 'snow': for (let i = 0; i < 3; i++) { ctx.beginPath(); const a = i * Math.PI / 3; ctx.moveTo(Math.cos(a) * r * 0.8, Math.sin(a) * r * 0.8); ctx.lineTo(-Math.cos(a) * r * 0.8, -Math.sin(a) * r * 0.8); ctx.stroke(); } break;
    case 'flower': for (let i = 0; i < 5; i++) { const a = i * Math.PI * 2 / 5; ctx.beginPath(); ctx.arc(Math.cos(a) * r * 0.45, Math.sin(a) * r * 0.45, r * 0.32, 0, 7); ctx.fill(); } break;
    case 'slice': ctx.beginPath(); ctx.moveTo(0, r * 0.8); ctx.lineTo(-r * 0.7, -r * 0.6); ctx.quadraticCurveTo(0, -r * 0.95, r * 0.7, -r * 0.6); ctx.closePath(); ctx.fill(); break;
    case 'bowl': ctx.beginPath(); ctx.arc(0, -r * 0.1, r * 0.75, 0, Math.PI); ctx.closePath(); ctx.fill(); ctx.beginPath(); ctx.moveTo(-r * 0.2, -r * 0.3); ctx.lineTo(-r * 0.1, -r * 0.85); ctx.moveTo(r * 0.2, -r * 0.3); ctx.lineTo(r * 0.3, -r * 0.85); ctx.stroke(); break;
    case 'bike': ctx.beginPath(); ctx.arc(-r * 0.45, r * 0.25, r * 0.38, 0, 7); ctx.arc(r * 0.45, r * 0.25, r * 0.38, 0, 7); ctx.stroke(); break;
    case 'star': ctx.beginPath(); for (let i = 0; i < 10; i++) { const a = -Math.PI / 2 + i * Math.PI / 5; const rr2 = i % 2 ? r * 0.4 : r * 0.9; ctx.lineTo(Math.cos(a) * rr2, Math.sin(a) * rr2); } ctx.closePath(); ctx.fill(); break;
    case 'heart': ctx.beginPath(); ctx.moveTo(0, r * 0.8); ctx.bezierCurveTo(-r * 1.2, -r * 0.1, -r * 0.5, -r * 1, 0, -r * 0.35); ctx.bezierCurveTo(r * 0.5, -r * 1, r * 1.2, -r * 0.1, 0, r * 0.8); ctx.fill(); break;
    default: ctx.beginPath(); ctx.arc(0, 0, r * 0.45, 0, 7); ctx.fill();
  }
  ctx.restore();
}
