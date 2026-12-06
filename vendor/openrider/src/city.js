// A city from OpenStreetMap: an Overpass answer (osm.js) for a box a couple of kilometres across
// becomes a bundle, plain JSON, small enough for a phone:
//
//   the street graph   vertices and edges in decimetres, each edge with its class and its rules for
//                      a bicycle: one-way for cars, one-way for bicycles (contraflow lanes where OSM
//                      says oneway:bicycle=no or cycleway=opposite*), walk the bike (pedestrian
//                      streets, footways, steps), cycleways and cycle lanes, covered ways (Bologna's
//                      porticoes: covered=yes, tunnel=building_passage), tram tracks in the street,
//                      the surface (sett and cobblestones shake the soup), the limited traffic zone,
//                      bridges and tunnels; the traffic signals along it; the street's name.
//   places             where orders come from (amenity and shop, with their kind and OSM name),
//                      the customers' doors (addr:street + addr:housenumber), drinking fountains,
//                      bicycle shops and repair stations
//   the scene          buildings with their heights (for their shadows), water, parks, squares,
//                      trees, decorative fountains, tram and railway tracks, zebra crossings
//   elevation          a small grid of heights (dem.js), when the city has one
//
// Only the largest connected piece of the street graph is kept. Everything is clipped to the box.
// Coordinates: decimetres east and north of the box's centre (geo.js's projection).
import { projection, simplify, inPolygon } from './geo.js';
import { PICKUP_AMENITY, PICKUP_SHOP, GROUND_LANDUSE, GROUND_LEISURE, ATTRIBUTION } from './osm.js';
import { demLocal } from './dem.js';

export const BUNDLE_VERSION = 1;

/** Street classes, in the order of their codes. */
export const CLASSES = ['primary', 'secondary', 'tertiary', 'residential', 'living_street', 'service', 'pedestrian', 'footway', 'cycleway', 'steps', 'track'];
const CLASS_OF = {
  motorway: 0, motorway_link: 0, trunk: 0, trunk_link: 0, primary: 0, primary_link: 0, secondary: 1, secondary_link: 1,
  tertiary: 2, tertiary_link: 2, unclassified: 3, residential: 3, road: 3, living_street: 4, service: 5, pedestrian: 6,
  footway: 7, path: 7, bridleway: 7, cycleway: 8, steps: 9, track: 10,
};
/** Edge flags. */
export const F = {
  ONEWAY: 1,        // cars only a -> b
  BIKE_ONEWAY: 2,   // bicycles only a -> b
  CONTRAFLOW: 4,    // a one-way street bicycles may ride both ways (a contraflow lane)
  WALK: 8,          // walk the bike
  CYCLE: 16,        // a cycleway, or a street with a cycle lane or track
  COVERED: 32,      // covered: a portico, an arcade, a passage under a building
  TRAM: 64,         // tram tracks in the street
  ROUGH1: 128,      // sett, flattened cobbles: some shaking
  ROUGH2: 256,      // cobblestones, gravel, dirt: a lot
  NOCAR: 512,       // no cars (pedestrian streets, paths, cycleways)
  NOBIKE: 1024,     // no bicycles (trunk roads and the like)
  ZTL: 2048,        // in the limited traffic zone
  BRIDGE: 4096,
  TUNNEL: 8192,
};
const yes = (v) => v === 'yes' || v === 'true' || v === '1' || v === 'designated' || v === 'permissive';
const ROUGH1 = new Set(['sett', 'cobblestone:flattened', 'grass_paver', 'paving_stones:lanes', 'bricks']);
const ROUGH2 = new Set(['cobblestone', 'unhewn_cobblestone', 'gravel', 'fine_gravel', 'unpaved', 'dirt', 'ground', 'grass', 'compacted', 'pebblestone', 'earth', 'mud', 'sand', 'rock', 'wood']);

/** The kind of a pick-up place from its tags, or null. */
export function poiKind(t) {
  const c = String(t.cuisine || '').toLowerCase();
  const has = (...k) => k.some((x) => c.split(/[;,]\s*/).includes(x));
  if (t.amenity === 'pharmacy' || t.shop === 'chemist') return t.amenity === 'pharmacy' ? 'pharmacy' : 'chemist';
  if (t.amenity === 'ice_cream' || t.shop === 'ice_cream' || has('ice_cream', 'gelato', 'frozen_yogurt')) return 'ice_cream';
  if (t.amenity === 'restaurant' || t.amenity === 'fast_food') {
    if (has('pizza')) return 'pizzeria';
    if (has('sushi', 'poke')) return 'sushi';
    if (has('ramen', 'noodle', 'chinese', 'thai', 'vietnamese', 'pho', 'asian', 'korean', 'dumpling')) return 'asian';
    if (has('japanese')) return 'sushi';
    if (has('indian', 'nepalese', 'pakistani', 'curry')) return 'indian';
    if (has('kebab', 'turkish', 'falafel', 'lebanese', 'middle_eastern', 'arab', 'shawarma')) return 'kebab';
    if (has('burger', 'american', 'chicken', 'fried_chicken', 'hot_dog')) return 'burger';
    if (has('soup')) return 'soup';
    if (has('sandwich', 'bagel', 'deli', 'piadina', 'panini')) return 'sandwich';
    if (has('mexican', 'tacos', 'burrito', 'tex-mex')) return 'mexican';
    return t.amenity === 'fast_food' ? 'fast_food' : 'restaurant';
  }
  if (t.amenity === 'cafe') return has('bubble_tea', 'juice', 'smoothie') ? 'drinks' : 'cafe';
  if (t.amenity === 'bar' || t.amenity === 'pub') return 'bar';
  if (t.shop === 'bakery' || t.shop === 'pastry' || t.shop === 'confectionery') return t.shop === 'bakery' ? 'bakery' : 'pastry';
  if (t.shop === 'supermarket') return 'supermarket';
  if (t.shop === 'convenience' || t.shop === 'frozen_food' || t.shop === 'farm' || t.shop === 'organic' || t.shop === 'health_food') return 'convenience';
  if (t.shop === 'greengrocer') return 'greengrocer';
  if (['deli', 'butcher', 'cheese', 'seafood'].includes(t.shop)) return 'deli';
  if (t.shop === 'florist') return 'florist';
  if (['alcohol', 'wine', 'beverages'].includes(t.shop)) return 'drinks_shop';
  if (t.shop === 'coffee' || t.shop === 'tea') return 'cafe';
  return null;
}

const dm = (v) => Math.round(v * 10);
const flat = (pts) => { const out = []; for (const [x, y] of pts) out.push(dm(x), dm(y)); return out; };

/**
 * Builds a city bundle. `c`: { id, name, area, country, lang, currency, pay, tips, fountain, water,
 * box: [s, w, n, e], lat, lon, half, ztl: [lat, lon, r], dem: grid from dem.js, note }.
 */
export function buildCity(osm, c) {
  const [s, w, n, e] = c.box;
  const lat0 = (s + n) / 2; const lon0 = (w + e) / 2;
  const proj = projection(lat0, lon0);
  const [bx0, by0] = proj.fwd(s, w); const [bx1, by1] = proj.fwd(n, e);
  const inBox = (x, y, m = 0) => x >= bx0 - m && x <= bx1 + m && y >= by0 - m && y <= by1 + m;
  const P = new Map();   // node id -> [x, y]
  const pos = (id) => {
    let p = P.get(id);
    if (!p) { const nd = osm.nodes.get(id); if (!nd) return null; p = proj.fwd(nd.lat, nd.lon); P.set(id, p); }
    return p;
  };
  const names = []; const nameIdx = new Map();
  const nameOf = (v) => { if (!v) return -1; let i = nameIdx.get(v); if (i === undefined) { i = names.length; names.push(v); nameIdx.set(v, i); } return i; };
  const ztl = c.ztl ? [...proj.fwd(c.ztl[0], c.ztl[1]), c.ztl[2]] : null;

  // ---- The streets -----------------------------------------------------------------------------
  const streetWays = [];
  for (const wy of osm.ways.values()) {
    const t = wy.tags;
    const cls = CLASS_OF[t.highway];
    if (cls === undefined) continue;
    if (['private', 'no'].includes(t.access) && !yes(t.bicycle) && !yes(t.foot)) continue;
    if (t.indoor === 'yes' || t.highway === 'corridor') continue;
    if (t.service === 'driveway' || t.service === 'parking_aisle' || t.service === 'drive-through') continue;
    const covered = ['yes', 'arcade', 'colonnade'].includes(t.covered) || t.tunnel === 'building_passage';
    // Sidewalks and the crossings between them: the riders ride the street itself.
    if ((t.footway === 'sidewalk' || t.footway === 'crossing' || t.footway === 'traffic_island') && !covered) continue;
    if (t.tunnel === 'yes' && cls >= 6 && !covered) continue;   // underpasses for walkers, metro corridors
    if (t.area === 'yes' && cls !== 6 && cls !== 7) continue;
    let nodes = wy.nodes.slice();
    let flags = 0;
    const oneway = t.oneway === 'yes' || t.oneway === '1' || t.oneway === 'true' || t.junction === 'roundabout' || t.junction === 'circular' || t.highway === 'motorway';
    if (t.oneway === '-1' || t.oneway === 'reverse') { nodes.reverse(); flags |= F.ONEWAY; } else if (oneway && cls < 6) flags |= F.ONEWAY;
    const cw = [t.cycleway, t['cycleway:left'], t['cycleway:right'], t['cycleway:both']];
    const contraflow = t['oneway:bicycle'] === 'no' || cw.some((v) => /^opposite/.test(v || ''))
      || ['-1', 'no'].includes(t['cycleway:left:oneway']) || ['-1', 'no'].includes(t['cycleway:right:oneway']) || ['-1', 'no'].includes(t['cycleway:both:oneway']);
    if (flags & F.ONEWAY) { if (contraflow) flags |= F.CONTRAFLOW; else flags |= F.BIKE_ONEWAY; }
    if (t['oneway:bicycle'] === 'yes' || (cls === 8 && oneway)) flags |= F.BIKE_ONEWAY;
    const bikeOk = yes(t.bicycle);
    if ((cls === 6 || cls === 7 || cls === 9) && !bikeOk) flags |= F.WALK;
    if (t.bicycle === 'dismount' || (t.bicycle === 'no' && cls >= 3)) flags |= F.WALK;
    let k = cls;
    if (cls === 7 && (t.bicycle === 'designated' || t.highway === 'cycleway')) { k = 8; flags &= ~F.WALK; }
    if (k === 8 || cw.some((v) => /^(lane|track|share_busway|opposite_lane|opposite_track|separate)$/.test(v || ''))) flags |= F.CYCLE;
    if (covered) flags |= F.COVERED;
    if (ROUGH1.has(t.surface) || t.smoothness === 'bad' || t.smoothness === 'intermediate' && t.surface === 'paving_stones') flags |= F.ROUGH1;
    if (ROUGH2.has(t.surface) || t.smoothness === 'very_bad' || t.smoothness === 'horrible') flags |= F.ROUGH2;
    if (k >= 6 || t.motor_vehicle === 'no' || t.motorcar === 'no' || t.access === 'no') flags |= F.NOCAR;
    if (['motorway', 'motorway_link', 'trunk', 'trunk_link'].includes(t.highway) && !bikeOk) flags |= F.NOBIKE;
    if (t.bicycle === 'no' && k < 3) flags |= F.NOBIKE;
    if (!(flags & F.NOCAR) && (['destination', 'permit', 'delivery', 'private', 'permissive'].includes(t.motor_vehicle) || ['destination', 'permit', 'delivery'].includes(t.motorcar))) flags |= F.ZTL;
    if (t.bridge && t.bridge !== 'no') flags |= F.BRIDGE;
    if (t.tunnel && t.tunnel !== 'no' && t.tunnel !== 'building_passage') flags |= F.TUNNEL;
    if (t.railway === 'tram') flags |= F.TRAM;
    const lanes = Number(t.lanes) || 0;
    streetWays.push({ id: wy.id, nodes, cls: k, flags, name: t.name || t.ref || '', lanes, layer: Number(t.layer) || 0 });
  }
  // How many ways use each node: junctions are where two meet (or a way ends).
  const use = new Map();
  for (const sw of streetWays) sw.nodes.forEach((id, i) => { use.set(id, (use.get(id) || 0) + (i === 0 || i === sw.nodes.length - 1 ? 2 : 1)); });
  const margin = 15;
  const V = new Map();   // osm node id -> vertex index
  const vx = [];
  const vertex = (id) => { let i = V.get(id); if (i === undefined) { i = vx.length; vx.push(pos(id)); V.set(id, i); } return i; };
  let edges = [];
  for (const sw of streetWays) {
    // Runs of nodes inside the box; each run split at junctions.
    let run = [];
    const flush = () => {
      if (run.length >= 2) {
        let start = 0;
        for (let i = 1; i < run.length; i++) {
          if (i === run.length - 1 || (use.get(run[i]) || 0) >= 2) {
            const ids = run.slice(start, i + 1);
            const pts = ids.map(pos);
            let len = 0; for (let j = 1; j < pts.length; j++) len += Math.hypot(pts[j][0] - pts[j - 1][0], pts[j][1] - pts[j - 1][1]);
            if (len > 0.3) edges.push({ a: vertex(ids[0]), b: vertex(ids[ids.length - 1]), ids, pts, len, cls: sw.cls, flags: sw.flags, name: sw.name, way: sw.id, lanes: sw.lanes });
            start = i;
          }
        }
      }
      run = [];
    };
    for (const id of sw.nodes) {
      const p = pos(id);
      if (p && inBox(p[0], p[1], margin)) run.push(id); else flush();
    }
    flush();
  }
  // The largest connected piece (by length), every edge taken both ways.
  const adj = vx.map(() => []);
  edges.forEach((ed, i) => { adj[ed.a].push(i); adj[ed.b].push(i); });
  const comp = new Int32Array(vx.length).fill(-1);
  const compLen = [];
  for (let v0 = 0; v0 < vx.length; v0++) {
    if (comp[v0] >= 0 || !adj[v0].length) continue;
    const k = compLen.length; compLen.push(0);
    const stack = [v0]; comp[v0] = k;
    while (stack.length) {
      const v = stack.pop();
      for (const ei of adj[v]) { const ed = edges[ei]; const o = ed.a === v ? ed.b : ed.a; if (comp[o] < 0) { comp[o] = k; stack.push(o); } }
    }
  }
  edges.forEach((ed) => { compLen[comp[ed.a]] += ed.len; });
  const best = compLen.indexOf(Math.max(...compLen));
  const dropped = edges.filter((ed) => comp[ed.a] !== best).length;
  edges = edges.filter((ed) => comp[ed.a] === best);

  // Tram tracks in the street: an edge whose segments run along a tram line, within 3.5 m.
  const trams = [];
  const rails = [];
  for (const wy of osm.ways.values()) {
    const r = wy.tags.railway;
    if (!r || !['tram', 'rail', 'light_rail', 'subway', 'narrow_gauge'].includes(r)) continue;
    if (wy.tags.tunnel && wy.tags.tunnel !== 'no') continue;
    if (wy.tags.service === 'yard' && r !== 'tram') continue;
    const pts = wy.nodes.map(pos).filter(Boolean);
    const parts = clipLine(pts, [bx0 - margin, by0 - margin, bx1 + margin, by1 + margin]);
    for (const part of parts) { const sp = simplify(part, 0.4); (r === 'tram' ? trams : rails).push(sp); }
  }
  if (trams.length) {
    const grid = new Map(); const G = 25;
    trams.forEach((pts, ti) => { for (let i = 1; i < pts.length; i++) for (const key of cellsOf(pts[i - 1], pts[i], G)) { let l = grid.get(key); if (!l) grid.set(key, l = []); l.push([ti, i]); } });
    for (const ed of edges) {
      if (ed.cls >= 7 && ed.cls !== 8) continue;
      let near = 0; let total = 0;
      for (let i = 1; i < ed.pts.length; i++) {
        const a = ed.pts[i - 1]; const b = ed.pts[i]; const l = Math.hypot(b[0] - a[0], b[1] - a[1]); total += l;
        const mid = [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2];
        const key = `${Math.floor(mid[0] / G)},${Math.floor(mid[1] / G)}`;
        let hit = false;
        for (const [ti, si] of grid.get(key) || []) {
          const p = trams[ti][si - 1]; const q = trams[ti][si];
          if (segDist(mid, p, q) < 3.5 && parallel(a, b, p, q) > 0.9) { hit = true; break; }
        }
        if (hit) near += l;
      }
      if (total > 0 && near / total > 0.5) ed.flags |= F.TRAM;
    }
  }
  // The limited traffic zone.
  if (ztl) for (const ed of edges) {
    if (ed.flags & F.NOCAR) continue;
    const m = ed.pts[Math.floor(ed.pts.length / 2)];
    if (Math.hypot(m[0] - ztl[0], m[1] - ztl[1]) < ztl[2]) ed.flags |= F.ZTL;
  }
  // Traffic signals along the edges (their distance from a, in decimetres), and the crossings.
  const sigNodes = new Set(); const crossNodes = new Map();
  for (const nd of osm.nodes.values()) {
    if (nd.tags.highway === 'traffic_signals') sigNodes.add(nd.id);
    else if (nd.tags.highway === 'crossing' && nd.tags.crossing !== 'no' && nd.tags.crossing !== 'unmarked') crossNodes.set(nd.id, nd.tags.crossing || 'marked');
  }
  const crossings = [];
  for (const ed of edges) {
    ed.sig = [];
    let d = 0;
    for (let i = 0; i < ed.ids.length; i++) {
      if (i > 0) d += Math.hypot(ed.pts[i][0] - ed.pts[i - 1][0], ed.pts[i][1] - ed.pts[i - 1][1]);
      const id = ed.ids[i];
      if (sigNodes.has(id)) ed.sig.push(dm(d));
      if (crossNodes.has(id) && ed.cls <= 5) {
        const p = ed.pts[i]; const q = ed.pts[Math.min(i + 1, ed.pts.length - 1)]; const o = ed.pts[Math.max(i - 1, 0)];
        const ang = Math.round(Math.atan2(q[1] - o[1], q[0] - o[0]) * 180 / Math.PI);
        crossings.push(dm(p[0]), dm(p[1]), ang, ed.cls <= 1 ? 2 : 1);
      }
    }
    // A signal at a junction vertex belongs to the edges that end there.
    if (sigNodes.has(ed.ids[0]) && !ed.sig.includes(0)) ed.sig.unshift(0);
  }
  // Simplify, renumber the vertices in use, write.
  const used = new Map(); const nodesOut = [];
  const vid = (v) => { let i = used.get(v); if (i === undefined) { i = nodesOut.length / 2; nodesOut.push(dm(vx[v][0]), dm(vx[v][1])); used.set(v, i); } return i; };
  const edgesOut = edges.map((ed) => {
    const pts = simplify(ed.pts, 0.35);
    return [vid(ed.a), vid(ed.b), ed.cls, ed.flags, nameOf(ed.name), flat(pts), ed.sig.length ? ed.sig : 0, ed.lanes || 0];
  });

  // ---- Places ----------------------------------------------------------------------------------
  const centroidOf = (el) => {
    if (el.lat !== undefined) return proj.fwd(el.lat, el.lon);
    const pts = (el.nodes || []).map(pos).filter(Boolean);
    if (!pts.length) return null;
    let x = 0; let y = 0; for (const p of pts) { x += p[0]; y += p[1]; }
    return [x / pts.length, y / pts.length];
  };
  const kinds = []; const kindIdx = new Map();
  const kindOf = (k) => { let i = kindIdx.get(k); if (i === undefined) { i = kinds.length; kinds.push(k); kindIdx.set(k, i); } return i; };
  const pois = []; const fountains = []; const bikeShops = []; const decoFountains = [];
  const addrs = new Map();
  const water = (c.water || []).map((x) => x.toLowerCase());
  for (const el of [...osm.nodes.values(), ...osm.ways.values()]) {
    const t = el.tags;
    if (!t || !Object.keys(t).length) continue;
    const isPick = PICKUP_AMENITY.includes(t.amenity) || PICKUP_SHOP.includes(t.shop);
    const isWater = t.amenity === 'drinking_water' || (t.amenity === 'fountain' && t.drinking_water === 'yes');
    const isBike = t.shop === 'bicycle' || t.amenity === 'bicycle_repair_station';
    const hasAddr = t['addr:housenumber'] && (t['addr:street'] || t['addr:place']);
    if (!isPick && !isWater && !isBike && !hasAddr && t.amenity !== 'fountain') continue;
    const p = centroidOf(el);
    if (!p || !inBox(p[0], p[1])) continue;
    if (isPick) {
      const k = poiKind(t);
      if (k && t.access !== 'private' && t.disused !== 'yes') pois.push([dm(p[0]), dm(p[1]), kindOf(k), nameOf(t.name || t.brand || '')]);
    }
    if (isWater && t.access !== 'private' && t.drinking_water !== 'no') {
      const text = [t.fountain, t['drinking_water:design'], t.design, t.name, t.description, t['fountain:type'], t.model, t.operator, t['operator:website']].filter(Boolean).join(' ').toLowerCase();
      const local = water.some((wd) => text.includes(wd)) ? 1 : 0;
      fountains.push([dm(p[0]), dm(p[1]), local, nameOf(t.name || '')]);
    } else if (t.amenity === 'fountain') decoFountains.push(dm(p[0]), dm(p[1]));
    if (isBike) bikeShops.push([dm(p[0]), dm(p[1]), nameOf(t.name || ''), t.shop === 'bicycle' ? 1 : 0]);
    if (hasAddr) {
      const street = t['addr:street'] || t['addr:place'];
      const key = `${street}|${t['addr:housenumber']}`;
      if (!addrs.has(key)) addrs.set(key, [dm(p[0]), dm(p[1]), nameOf(street), String(t['addr:housenumber']).slice(0, 12)]);
    }
  }
  // At most 3,000 doors (a stable sample), and doors from the buildings when OSM has few.
  let addrList = [...addrs.values()];
  if (addrList.length > 3000) addrList = addrList.filter((a) => (hashStr(`${a[2]}|${a[3]}|${a[0]}`) % 1000) < 1000 * 3000 / addrList.length).slice(0, 3000);

  // Where OSM has few house numbers (a small town), doors from the buildings along named streets:
  // the street's name, no number. At most 400 doors in all, a stable sample.
  if (addrList.length < 250) {
    const segs = new Map(); const SG = 50;
    for (const ed of edges) {
      if (!ed.name || ed.cls >= 7) continue;
      for (let i = 1; i < ed.pts.length; i++) { const k = `${Math.floor(ed.pts[i][0] / SG)},${Math.floor(ed.pts[i][1] / SG)}`; let l = segs.get(k); if (!l) segs.set(k, l = []); l.push([ed.pts[i - 1], ed.pts[i], ed.name]); }
    }
    const have = new Set(addrList.map((a) => `${Math.round(a[0] / 100)},${Math.round(a[1] / 100)}`));
    const extra = [];
    for (const wy of osm.ways.values()) {
      const t = wy.tags;
      if (!t.building || ['garage', 'garages', 'shed', 'roof', 'construction', 'church', 'industrial', 'warehouse', 'service', 'transformer_tower', 'kiosk'].includes(t.building) || t['addr:housenumber']) continue;
      const pts = wy.nodes.map(pos).filter(Boolean);
      if (pts.length < 4) continue;
      let x = 0; let y = 0; for (const p of pts) { x += p[0]; y += p[1]; } x /= pts.length; y /= pts.length;
      if (!inBox(x, y) || have.has(`${Math.round(x * 10 / 100)},${Math.round(y * 10 / 100)}`)) continue;
      let best = null; let bd = 45;
      for (let i = -1; i <= 1; i++) for (let j = -1; j <= 1; j++) for (const [a, b2, name] of segs.get(`${Math.floor(x / SG) + i},${Math.floor(y / SG) + j}`) || []) { const d = segDist([x, y], a, b2); if (d < bd) { bd = d; best = name; } }
      if (best) extra.push([dm(x), dm(y), nameOf(best), '']);
    }
    extra.sort((a, b) => hashStr(`${a[0]},${a[1]}`) - hashStr(`${b[0]},${b[1]}`));
    addrList = addrList.concat(extra.slice(0, Math.max(0, 400 - addrList.length)));
  }

  // ---- The scene -------------------------------------------------------------------------------
  const clipBox = [bx0 - margin, by0 - margin, bx1 + margin, by1 + margin];
  const rings = (el) => {
    if (el.nodes) { const pts = el.nodes.map(pos).filter(Boolean); return pts.length >= 3 ? { outer: [pts], inner: [] } : null; }
    const outer = []; const inner = [];
    const parts = { outer: [], inner: [] };
    for (const m of el.members || []) {
      if (m.type !== 'way') continue;
      const wy = osm.ways.get(m.ref); if (!wy) continue;
      (m.role === 'inner' ? parts.inner : parts.outer).push(wy.nodes);
    }
    for (const r of joinRings(parts.outer)) { const pts = r.map(pos).filter(Boolean); if (pts.length >= 3) outer.push(pts); }
    for (const r of joinRings(parts.inner)) { const pts = r.map(pos).filter(Boolean); if (pts.length >= 3) inner.push(pts); }
    return outer.length ? { outer, inner } : null;
  };
  const area = (pts) => { let a = 0; for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) a += (pts[j][0] + pts[i][0]) * (pts[j][1] - pts[i][1]); return Math.abs(a / 2); };
  const buildings = [];
  const parks = []; const waters = []; const squares = [];
  const LEVEL = 3.2;
  for (const el of [...osm.ways.values(), ...osm.relations.values()]) {
    const t = el.tags;
    if (!t) continue;
    const isB = t.building && t.building !== 'no' && !(el.members && t.type !== 'multipolygon');
    let ground = null;
    if (t.natural === 'water' || t.waterway === 'riverbank' || ((t.waterway === 'canal' || t.waterway === 'river') && el.nodes && el.nodes[0] === el.nodes[el.nodes.length - 1])) ground = 'water';
    else if (GROUND_LEISURE.includes(t.leisure) || GROUND_LANDUSE.includes(t.landuse)) ground = t.leisure === 'pitch' ? 'pitch' : t.leisure === 'playground' ? 'play' : t.landuse === 'cemetery' ? 'cemetery' : t.landuse === 'forest' ? 'wood' : 'park';
    else if (t.place === 'square' || (t.highway === 'pedestrian' && t.area === 'yes') || ['pedestrian', 'footway'].includes(t['area:highway'])) ground = 'square';
    if (!isB && !ground) continue;
    if (el.nodes && el.nodes[0] !== el.nodes[el.nodes.length - 1]) continue;   // not an area
    const rg = rings(el);
    if (!rg) continue;
    if (isB) {
      for (const ring of rg.outer) {
        if (!ring.some(([x, y]) => inBox(x, y))) continue;
        if (area(ring) < 10) continue;
        const pts = simplify(closeOpen(ring), 0.5);
        if (pts.length < 3) continue;
        let h = Number(String(t.height || '').replace(/[^\d.]/g, '')) || 0;
        if (!h && t['building:levels']) h = (Number(t['building:levels']) || 0) * LEVEL + 1.5;
        if (!h) h = { house: 7, detached: 7, garage: 3, garages: 3, shed: 3, kiosk: 3, roof: 4, church: 18, cathedral: 30, apartments: 15, residential: 13, commercial: 14, retail: 8, industrial: 9, warehouse: 9, office: 18, hotel: 18, school: 12, train_station: 12 }[t.building] || 12;
        if (c.country === 'US' && !t.height && !t['building:levels']) h = Math.max(h, 16);
        const kind = t.building === 'roof' || t.covered === 'yes' ? 1 : ['church', 'cathedral', 'chapel', 'basilica'].includes(t.building) || t.amenity === 'place_of_worship' ? 2 : t.historic ? 3 : 0;
        buildings.push([Math.round(Math.min(h, 120)), kind, flat(pts)]);
      }
      continue;
    }
    const tol = ground === 'square' ? 0.5 : 1.2;
    const outer = []; const inner = [];
    for (const ring of rg.outer) { const cl = clipPoly(simplify(closeOpen(ring), tol), clipBox); if (cl.length >= 3 && area(cl) > 20) outer.push(flat(cl)); }
    for (const ring of rg.inner) { const cl = clipPoly(simplify(closeOpen(ring), tol), clipBox); if (cl.length >= 3 && area(cl) > 20) inner.push(flat(cl)); }
    if (!outer.length) continue;
    const item = inner.length ? [...outer, ...inner.map((r) => ['h', ...r])] : outer;
    if (ground === 'water') waters.push(item);
    else if (ground === 'square') squares.push(item);
    else parks.push([ground, item]);
  }
  // Rivers and canals as lines (where no area is mapped, they still show).
  const waterLines = [];
  for (const wy of osm.ways.values()) {
    const t = wy.tags;
    if (!['river', 'canal'].includes(t.waterway) || (t.tunnel && t.tunnel !== 'no')) continue;
    const pts = wy.nodes.map(pos).filter(Boolean);
    for (const part of clipLine(pts, clipBox)) waterLines.push([Math.round(Number(t.width) || (t.waterway === 'river' ? 30 : 12)), flat(simplify(part, 1.5))]);
  }
  let trees = [];
  for (const nd of osm.nodes.values()) if (nd.tags.natural === 'tree') { const p = pos(nd.id); if (p && inBox(p[0], p[1])) trees.push([dm(p[0]), dm(p[1])]); }
  if (trees.length > 6000) trees = trees.filter((tr) => hashStr(`${tr[0]},${tr[1]}`) % trees.length < 6000);

  const bundle = {
    v: BUNDLE_VERSION, id: c.id, name: c.name, area: c.area || '', country: c.country || '', lang: c.lang || 'en',
    currency: c.currency || '€', pay: c.pay ?? 1, tips: c.tips ?? 1, fountainWord: c.fountain || 'fountain', waterWords: c.water || [],
    center: [round6(lat0), round6(lon0)], half: c.half || null, box: c.box,
    bounds: [dm(bx0), dm(by0), dm(bx1), dm(by1)],
    osm: { attribution: ATTRIBUTION, timestamp: osm.timestamp || null, droppedEdges: dropped },
    note: c.note || '',
    dem: c.dem ? demLocal(c.dem, proj) : null, demSource: c.dem?.source || null,
    ztl: ztl ? [dm(ztl[0]), dm(ztl[1]), dm(ztl[2])] : null,
    names, kinds,
    nodes: nodesOut, edges: edgesOut,
    pois, addrs: addrList, fountains, bikeShops,
    crossings,
    buildings, parks, water: waters, waterLines, squares, trees: trees.flat(), decoFountains,
    trams: trams.map(flat), rails: rails.map(flat),
  };
  return bundle;
}

/** Numbers about a bundle, for the builder's log and DATA.md. */
export function bundleStats(b) {
  let km = 0; let covered = 0; let rough = 0; let tram = 0; let cycle = 0; let oneway = 0; let contra = 0; let walk = 0; let sig = 0;
  for (const ed of b.edges) {
    const pts = ed[5]; let l = 0;
    for (let i = 2; i + 1 < pts.length; i += 2) l += Math.hypot(pts[i] - pts[i - 2], pts[i + 1] - pts[i - 1]) / 10;
    km += l;
    const f = ed[3];
    if (f & F.COVERED) covered += l; if (f & (F.ROUGH1 | F.ROUGH2)) rough += l; if (f & F.TRAM) tram += l; if (f & F.CYCLE) cycle += l;
    if (f & F.WALK) walk += l; if (f & F.ONEWAY) oneway++; if (f & F.CONTRAFLOW) contra++;
    if (ed[6]) sig += ed[6].length;
  }
  const byKind = {};
  for (const p of b.pois) byKind[b.kinds[p[2]]] = (byKind[b.kinds[p[2]]] || 0) + 1;
  const r = (x) => Math.round(x / 100) / 10;
  return {
    vertices: b.nodes.length / 2, edges: b.edges.length, km: r(km), coveredKm: r(covered), roughKm: r(rough), tramKm: r(tram), cycleKm: r(cycle), walkKm: r(walk),
    oneway, contraflow: contra, signals: sig, pois: b.pois.length, byKind, addrs: b.addrs.length, fountains: b.fountains.length,
    localFountains: b.fountains.filter((f) => f[2]).length, bikeShops: b.bikeShops.length, buildings: b.buildings.length, trees: b.trees.length / 2,
    droppedEdges: b.osm.droppedEdges, dem: b.dem ? [Math.min(...b.dem.z), Math.max(...b.dem.z)] : null,
  };
}

// ---- Helpers ------------------------------------------------------------------------------------

const round6 = (v) => Math.round(v * 1e6) / 1e6;
export function hashStr(s) { let h = 2166136261; for (let i = 0; i < s.length; i++) h = Math.imul(h ^ s.charCodeAt(i), 16777619) >>> 0; return h; }
const closeOpen = (pts) => (pts.length > 1 && pts[0][0] === pts[pts.length - 1][0] && pts[0][1] === pts[pts.length - 1][1] ? pts.slice(0, -1) : pts);
function segDist(p, a, b) {
  const dx = b[0] - a[0]; const dy = b[1] - a[1]; const l2 = dx * dx + dy * dy;
  const t = l2 ? Math.max(0, Math.min(1, ((p[0] - a[0]) * dx + (p[1] - a[1]) * dy) / l2)) : 0;
  return Math.hypot(a[0] + dx * t - p[0], a[1] + dy * t - p[1]);
}
function parallel(a, b, p, q) {
  const ux = b[0] - a[0]; const uy = b[1] - a[1]; const vx = q[0] - p[0]; const vy = q[1] - p[1];
  return Math.abs(ux * vx + uy * vy) / ((Math.hypot(ux, uy) * Math.hypot(vx, vy)) || 1);
}
function cellsOf(a, b, G) {
  const out = new Set();
  const x0 = Math.floor(Math.min(a[0], b[0]) / G) - 1; const x1 = Math.floor(Math.max(a[0], b[0]) / G) + 1;
  const y0 = Math.floor(Math.min(a[1], b[1]) / G) - 1; const y1 = Math.floor(Math.max(a[1], b[1]) / G) + 1;
  for (let x = x0; x <= x1; x++) for (let y = y0; y <= y1; y++) out.add(`${x},${y}`);
  return out;
}

/** Joins ways (lists of node ids) into closed rings, end to end. */
export function joinRings(ways) {
  const open = ways.filter((w) => w.length >= 2).map((w) => w.slice());
  const out = [];
  while (open.length) {
    let ring = open.shift();
    let guard = 0;
    while (ring[0] !== ring[ring.length - 1] && guard++ < 10000) {
      const end = ring[ring.length - 1];
      const i = open.findIndex((w) => w[0] === end || w[w.length - 1] === end);
      if (i < 0) break;
      const nx = open.splice(i, 1)[0];
      ring = ring.concat(nx[0] === end ? nx.slice(1) : nx.slice().reverse().slice(1));
    }
    if (ring.length >= 4 && ring[0] === ring[ring.length - 1]) out.push(ring);
  }
  return out;
}

/** A polyline clipped to a box [x0, y0, x1, y1]: the parts inside (Liang-Barsky on each segment). */
export function clipLine(pts, box) {
  const [x0, y0, x1, y1] = box;
  const out = []; let cur = [];
  for (let i = 1; i < pts.length; i++) {
    const a = pts[i - 1]; const b = pts[i];
    let t0 = 0; let t1 = 1;
    const dx = b[0] - a[0]; const dy = b[1] - a[1];
    let ok = true;
    for (const [p, q] of [[-dx, a[0] - x0], [dx, x1 - a[0]], [-dy, a[1] - y0], [dy, y1 - a[1]]]) {
      if (p === 0) { if (q < 0) { ok = false; break; } continue; }
      const r = q / p;
      if (p < 0) { if (r > t1) { ok = false; break; } if (r > t0) t0 = r; } else { if (r < t0) { ok = false; break; } if (r < t1) t1 = r; }
    }
    if (!ok) { if (cur.length > 1) out.push(cur); cur = []; continue; }
    const A = [a[0] + dx * t0, a[1] + dy * t0]; const B = [a[0] + dx * t1, a[1] + dy * t1];
    if (!cur.length) cur.push(A);
    cur.push(B);
    if (t1 < 1) { if (cur.length > 1) out.push(cur); cur = []; }
  }
  if (cur.length > 1) out.push(cur);
  return out;
}

/** A polygon clipped to a box (Sutherland-Hodgman). */
export function clipPoly(pts, box) {
  const [x0, y0, x1, y1] = box;
  let poly = pts;
  const edgesB = [
    [(p) => p[0] >= x0, (a, b) => [x0, a[1] + (b[1] - a[1]) * (x0 - a[0]) / (b[0] - a[0])]],
    [(p) => p[0] <= x1, (a, b) => [x1, a[1] + (b[1] - a[1]) * (x1 - a[0]) / (b[0] - a[0])]],
    [(p) => p[1] >= y0, (a, b) => [a[0] + (b[0] - a[0]) * (y0 - a[1]) / (b[1] - a[1]), y0]],
    [(p) => p[1] <= y1, (a, b) => [a[0] + (b[0] - a[0]) * (y1 - a[1]) / (b[1] - a[1]), y1]],
  ];
  for (const [inside, cut] of edgesB) {
    if (!poly.length) break;
    const out = [];
    for (let i = 0; i < poly.length; i++) {
      const cur = poly[i]; const prev = poly[(i + poly.length - 1) % poly.length];
      if (inside(cur)) { if (!inside(prev)) out.push(cut(prev, cur)); out.push(cur); } else if (inside(prev)) out.push(cut(prev, cur));
    }
    poly = out;
  }
  return poly;
}

export { inPolygon };
