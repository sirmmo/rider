// Elevation: a small grid of heights over a city's box, so the streets have their slopes (a climb
// slows a bicycle, a descent speeds it up). The heights come from SRTM (NASA's Shuttle Radar
// Topography Mission, 1 arc-second, public domain), asked of OpenTopoData's public API
// (https://www.opentopodata.org, at most 100 points a request and one request a second), and are
// kept in the bundle as whole metres: a 20 x 20 grid is a few hundred numbers. A city without one
// is flat.

export const DEM_SOURCE = {
  name: 'SRTM GL1 (NASA, public domain) via OpenTopoData',
  url: 'https://api.opentopodata.org/v1/srtm30m',
};

/** The heights on an n x n grid over box [south, west, north, east]: { box, n, z: [row-major, south to north] }. */
export async function demGrid(box, n = 20, opts = {}) {
  const f = opts.fetch || globalThis.fetch;
  const sleep = opts.sleep || ((ms) => new Promise((r) => setTimeout(r, ms)));
  const [s, w, nn, e] = box;
  const pts = [];
  for (let j = 0; j < n; j++) for (let i = 0; i < n; i++) pts.push([s + (nn - s) * j / (n - 1), w + (e - w) * i / (n - 1)]);
  const z = [];
  const batches = Math.ceil(pts.length / 100);
  for (let b = 0; b < batches; b++) {
    const part = pts.slice(b * 100, b * 100 + 100);
    const url = `${opts.url || DEM_SOURCE.url}?locations=${part.map(([la, lo]) => `${la.toFixed(6)},${lo.toFixed(6)}`).join('|')}`;
    let json = null;
    for (let tries = 0; tries < 6 && !json; tries++) {
      try {
        const res = await f(url, { headers: typeof window === 'undefined' ? { 'User-Agent': 'OpenRider/0.1 (city importer)' } : {} });
        if (res.ok) json = await res.json(); else await sleep(3000 * 2 ** tries);
      } catch { await sleep(3000 * 2 ** tries); }
    }
    if (!json || json.status !== 'OK') throw new Error('no answer from the elevation service');
    for (const r of json.results) z.push(Math.round(r.elevation ?? 0));
    opts.onRequest?.(b + 1, batches);
    await sleep(1200);
  }
  return { box, n, z, source: DEM_SOURCE.name };
}

/**
 * A grid's heights in a city's metres: { x0, y0, dx, dy, n, z } with x0, y0 the south-west corner
 * in the city's projection. heightAt(dem, x, y) interpolates.
 */
export function demLocal(grid, proj) {
  if (!grid) return null;
  const [s, w, n, e] = grid.box;
  const [x0, y0] = proj.fwd(s, w); const [x1, y1] = proj.fwd(n, e);
  return { x0: Math.round(x0), y0: Math.round(y0), dx: Math.round((x1 - x0) / (grid.n - 1) * 10) / 10, dy: Math.round((y1 - y0) / (grid.n - 1) * 10) / 10, n: grid.n, z: grid.z };
}

/** The height (metres) at (x, y), bilinear on the grid; 0 without one. */
export function heightAt(dem, x, y) {
  if (!dem) return 0;
  const fx = Math.max(0, Math.min(dem.n - 1.0001, (x - dem.x0) / dem.dx));
  const fy = Math.max(0, Math.min(dem.n - 1.0001, (y - dem.y0) / dem.dy));
  const i = Math.floor(fx); const j = Math.floor(fy); const tx = fx - i; const ty = fy - j;
  const z = (a, b) => dem.z[b * dem.n + a];
  return (z(i, j) * (1 - tx) + z(i + 1, j) * tx) * (1 - ty) + (z(i, j + 1) * (1 - tx) + z(i + 1, j + 1) * tx) * ty;
}
