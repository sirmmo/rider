// OpenStreetMap in, by way of the Overpass API: the query OpenRider makes for a city area (one
// box, a couple of kilometres across), how it makes it politely, and the parse of the answer into
// plain maps of nodes, ways and relations. The overpass() helper and parseOsm() follow
// OpenSignalbox's src/osm.js (sirmmo/opensignalbox, GPL-3.0-or-later).
//
// The tags read (see city.js for what each becomes):
//   highway=* (the streets: every class a bicycle or a pedestrian may use, and the roads around)
//     + oneway, oneway:bicycle, cycleway, cycleway:left|right|both, bicycle, foot, access,
//     motor_vehicle, motorcar, surface, smoothness, covered, tunnel, bridge, layer, lanes, maxspeed,
//     junction=roundabout, area=yes (squares), name
//   highway=traffic_signals, highway=crossing (+ crossing=*) nodes
//   railway=tram (tram tracks in the street), railway=rail|light_rail|subway (drawn)
//   amenity=restaurant|fast_food|cafe|bar|pub|ice_cream|pharmacy (+ cuisine, name): pick-ups
//   shop=supermarket|convenience|bakery|pastry|florist|greengrocer|deli|... (+ name): pick-ups
//   shop=bicycle, amenity=bicycle_repair_station: repairs
//   amenity=drinking_water (+ fountain, drinking_water:*, name): water; amenity=fountain (drawn)
//   addr:housenumber + addr:street (nodes and buildings): the customers' doors
//   building=*, building:levels, height: the city's blocks and their shadows
//   natural=water, waterway=riverbank, leisure=park|garden|playground|pitch, landuse=grass|...,
//   place=square, area:highway=*, natural=tree: the ground
//
// Politeness: one query per city, a generic User-Agent (no personal address), answers cached by
// the caller (the game's builder keeps them on disk), retries with an exponential backoff when
// the server is busy, and never two queries at once.
//
// OSM data is (c) OpenStreetMap contributors, available under the Open Database Licence (ODbL 1.0).

export const ATTRIBUTION = '© OpenStreetMap contributors (ODbL)';
/** The public Overpass instances, tried in turn when one is busy. */
export const ENDPOINTS = [
  'https://overpass-api.de/api/interpreter',
  'https://maps.mail.ru/osm/tools/overpass/api/interpreter',
];
export const USER_AGENT = 'OpenRider/0.1 (city importer)';

/** Pick-up kinds by tag: amenity and shop values OpenRider turns into places orders come from. */
export const PICKUP_AMENITY = ['restaurant', 'fast_food', 'cafe', 'bar', 'pub', 'ice_cream', 'pharmacy'];
export const PICKUP_SHOP = ['supermarket', 'convenience', 'bakery', 'pastry', 'confectionery', 'florist', 'greengrocer', 'deli',
  'butcher', 'cheese', 'seafood', 'alcohol', 'wine', 'beverages', 'chemist', 'frozen_food', 'ice_cream', 'coffee', 'tea',
  'health_food', 'organic', 'farm'];
export const GROUND_LANDUSE = ['grass', 'recreation_ground', 'forest', 'meadow', 'village_green', 'cemetery', 'allotments'];
export const GROUND_LEISURE = ['park', 'garden', 'playground', 'pitch'];

/** A box of `half` metres each side of (lat, lon): [south, west, north, east]. */
export function boxAround(lat, lon, half) {
  const dLat = half / 111320;
  const dLon = half / (111320 * Math.cos(lat * Math.PI / 180));
  const r = (v) => Math.round(v * 1e6) / 1e6;
  return [r(lat - dLat), r(lon - dLon), r(lat + dLat), r(lon + dLon)];
}

/**
 * The query for a city area: the streets and paths, the tram tracks, signals and crossings, the
 * places orders come from, the doors they go to, the fountains and bicycle shops, the buildings
 * and the ground. `box` is [south, west, north, east]. opts.trees: false leaves the trees out.
 */
export function cityQuery(box, opts = {}) {
  const b = `(${box.join(',')})`;
  const trees = opts.trees === false ? '' : `\n  node["natural"="tree"]${b};`;
  return `[out:json][timeout:300][maxsize:1073741824];
(
  way["highway"]${b};
  way["railway"~"^(tram|rail|light_rail|subway|narrow_gauge)$"]${b};
  node["highway"~"^(traffic_signals|crossing)$"]${b};
  nwr["amenity"~"^(${PICKUP_AMENITY.join('|')}|drinking_water|fountain|bicycle_repair_station)$"]${b};
  nwr["shop"~"^(${PICKUP_SHOP.join('|')}|bicycle)$"]${b};
  nwr["addr:housenumber"]${b};
  way["building"]${b};
  relation["building"]["type"="multipolygon"]${b};
  way["natural"="water"]${b};
  relation["natural"="water"]${b};
  way["waterway"~"^(riverbank|canal|river)$"]${b};
  relation["waterway"="riverbank"]${b};
  way["leisure"~"^(${GROUND_LEISURE.join('|')})$"]${b};
  relation["leisure"~"^(park|garden)$"]${b};
  way["landuse"~"^(${GROUND_LANDUSE.join('|')})$"]${b};
  relation["landuse"~"^(grass|forest|cemetery)$"]${b};
  way["place"="square"]${b};
  relation["place"="square"]${b};
  way["area:highway"]${b};${trees}
);
out body;
>;
out skel qt;`;
}

/** The query for places by name (a few results, for a search box): towns, quarters, squares. */
export function placeSearchQuery(name, limit = 20) {
  const esc = String(name).replace(/[\\"]/g, '').replace(/[.*+?^${}()|[\]]/g, '\\$&').trim();
  return `[out:json][timeout:40];
(
  node["place"~"^(city|town|village|suburb|quarter|neighbourhood|square)$"]["name"~"${esc}",i];
);
out ${limit};`;
}

/** Places from a search answer: [{ id, name, lat, lon, kind }], bigger places first. */
export function placesFrom(json) {
  const rank = { city: 0, town: 1, suburb: 2, quarter: 3, village: 4, neighbourhood: 5, square: 6 };
  const seen = new Set();
  const out = [];
  for (const e of json.elements || []) {
    if (e.type !== 'node' || !e.tags?.name) continue;
    const key = `${e.tags.name}|${Math.round(e.lat * 100)}|${Math.round(e.lon * 100)}`;
    if (seen.has(key)) continue;
    seen.add(key);
    out.push({ id: e.id, name: e.tags.name, lat: e.lat, lon: e.lon, kind: e.tags.place, tags: e.tags });
  }
  return out.sort((a, b) => (rank[a.kind] ?? 9) - (rank[b.kind] ?? 9) || a.name.localeCompare(b.name));
}

/**
 * Runs a query: `opts.fetch` (the global fetch by default), `opts.endpoints`, `opts.retries`,
 * `opts.wait` (ms, doubled each retry), `opts.sleep`, `opts.onRetry(i, wait, error)`. Tries the
 * endpoints in turn, one at a time. Returns the parsed JSON. In Node the User-Agent is set; a
 * browser sends its own (it may not be changed there).
 */
export async function overpass(query, opts = {}) {
  const f = opts.fetch || globalThis.fetch;
  const endpoints = opts.endpoints || (opts.endpoint ? [opts.endpoint] : ENDPOINTS);
  const retries = opts.retries ?? 6;
  let wait = opts.wait ?? 5000;
  const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const headers = { 'Content-Type': 'application/x-www-form-urlencoded' };
  if (typeof window === 'undefined') headers['User-Agent'] = USER_AGENT;
  let last = null;
  for (let i = 0; i <= retries; i++) {
    const endpoint = endpoints[i % endpoints.length];
    let res;
    try {
      res = await f(endpoint, { method: 'POST', headers, body: `data=${encodeURIComponent(query)}` });
    } catch (e) { last = e; res = null; }
    if (res && res.ok) {
      const text = await res.text();
      try {
        const json = JSON.parse(text);
        // A timeout or a memory limit hit inside the server comes back as a 200 with a remark.
        if (json.remark && /runtime error|out of memory|timed out/i.test(json.remark) && !(json.elements || []).length) {
          last = new Error(`Overpass: ${json.remark}`);
        } else return json;
      } catch { last = new Error(`Overpass answered with something that is not JSON: ${text.slice(0, 200)}`); }
    } else if (res) {
      last = new Error(`Overpass: HTTP ${res.status} (${endpoint})`);
      if (res.status === 400) throw new Error(`Overpass refused the query (400): ${(await res.text()).slice(0, 300)}`);
    }
    if (i < retries) { opts.onRetry?.(i + 1, wait, last); await sleep(wait); wait = Math.min(wait * 2, opts.maxWait ?? 240000); }
  }
  throw last || new Error('Overpass: no answer');
}

/** An Overpass answer as maps: { nodes: Map(id -> {lat, lon, tags}), ways: Map(id -> {nodes, tags}), relations: Map, timestamp }. */
export function parseOsm(json) {
  const nodes = new Map(); const ways = new Map(); const relations = new Map();
  for (const e of json.elements || []) {
    if (e.type === 'node') {
      const prev = nodes.get(e.id);
      nodes.set(e.id, { id: e.id, lat: e.lat, lon: e.lon, tags: { ...(prev?.tags || {}), ...(e.tags || {}) } });
    } else if (e.type === 'way') {
      const prev = ways.get(e.id);
      ways.set(e.id, { id: e.id, nodes: e.nodes || prev?.nodes || [], tags: { ...(prev?.tags || {}), ...(e.tags || {}) } });
    } else if (e.type === 'relation') {
      const prev = relations.get(e.id);
      relations.set(e.id, { id: e.id, members: e.members || prev?.members || [], tags: { ...(prev?.tags || {}), ...(e.tags || {}) } });
    }
  }
  return { nodes, ways, relations, timestamp: json.osm3s?.timestamp_osm_base || null };
}

/**
 * A smaller extract of an Overpass answer: the elements inside a box (ways with any node in it,
 * with all their nodes; relations with a member way kept). For test fixtures.
 */
export function clipAnswer(json, box) {
  const [s, w, n, e] = box;
  const inBox = (nd) => nd.lat >= s && nd.lat <= n && nd.lon >= w && nd.lon <= e;
  const nodes = new Map();
  for (const x of json.elements || []) if (x.type === 'node') nodes.set(x.id, x);
  const keepWays = new Set(); const keepNodes = new Set();
  for (const x of json.elements || []) {
    if (x.type === 'node' && x.tags && inBox(x)) keepNodes.add(x.id);
    if (x.type === 'way' && (x.nodes || []).some((id) => nodes.has(id) && inBox(nodes.get(id)))) {
      keepWays.add(x.id);
      for (const id of x.nodes) keepNodes.add(id);
    }
  }
  const keepRels = new Set();
  for (const x of json.elements || []) if (x.type === 'relation' && (x.members || []).some((m) => m.type === 'way' && keepWays.has(m.ref))) keepRels.add(x.id);
  const elements = (json.elements || []).filter((x) => (x.type === 'node' ? keepNodes.has(x.id) : x.type === 'way' ? keepWays.has(x.id) : keepRels.has(x.id)));
  return { version: json.version, generator: json.generator, osm3s: json.osm3s, elements };
}

/**
 * An OSM XML document (as osmium or the OSM API write it) as an Overpass-style JSON answer:
 * { osm3s: { timestamp_osm_base }, elements: [{ type, id, lat, lon, tags, nodes, members }] }.
 * For cities cut from a regional extract (Geofabrik) instead of asked of Overpass.
 */
export function osmXmlToJson(xml, timestamp = null) {
  const elements = [];
  const unesc = (s) => s.replace(/&quot;/g, '"').replace(/&apos;/g, "'").replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n))).replace(/&amp;/g, '&');
  const attr = (s, k) => { const m = new RegExp(`\\s${k}="([^"]*)"`).exec(s); return m ? unesc(m[1]) : undefined; };
  const re = /<(node|way|relation)\b([^>]*?)(\/>|>([\s\S]*?)<\/\1>)/g;
  let m;
  while ((m = re.exec(xml))) {
    const [, type, head, , body] = m;
    const el = { type, id: Number(attr(head, 'id')) };
    if (type === 'node') { el.lat = Number(attr(head, 'lat')); el.lon = Number(attr(head, 'lon')); }
    const tags = {};
    if (body) {
      for (const t of body.matchAll(/<tag\s+k="([^"]*)"\s+v="([^"]*)"\s*\/>/g)) tags[unesc(t[1])] = unesc(t[2]);
      if (type === 'way') el.nodes = [...body.matchAll(/<nd\s+ref="(-?\d+)"\s*\/>/g)].map((x) => Number(x[1]));
      if (type === 'relation') el.members = [...body.matchAll(/<member\s+([^>]*?)\/>/g)].map((x) => ({ type: attr(` ${x[1]}`, 'type'), ref: Number(attr(` ${x[1]}`, 'ref')), role: attr(` ${x[1]}`, 'role') || '' }));
    } else if (type === 'way') el.nodes = [];
    if (Object.keys(tags).length) el.tags = tags;
    elements.push(el);
  }
  const ts = timestamp || (/osm_base="([^"]+)"|timestamp="([^"]+)"/.exec(xml.slice(0, 600)) || [])[1] || null;
  return { version: 0.6, generator: 'osmXmlToJson (OpenRider)', osm3s: { timestamp_osm_base: ts, copyright: 'The data included in this document is from www.openstreetmap.org. The data is made available under ODbL.' }, elements };
}
