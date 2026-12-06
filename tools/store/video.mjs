// The store's preview video: about 40 seconds of an arcade round in Rome at dusk, played by a
// scripted player (the app's tap-to-go, as a player taps the map), recorded by Playwright headless:
//   docker run --rm --network host -v $PWD:/w -w /w mcr.microsoft.com/playwright:v1.49.1-noble \
//     sh -c 'npm i --no-save playwright@1.49.1 >/dev/null && BASE=http://127.0.0.1:8941/ node tools/store/video.mjs store/'
// writes store/preview.webm (1280 x 720, VP8, no sound: browsers record none).
import { renameSync, rmSync, mkdirSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:8941/';
const OUT = process.argv[2] || 'store/';
const SECS = Number(process.env.SECS || 42);
const tmp = join(OUT, '.video'); rmSync(tmp, { recursive: true, force: true }); mkdirSync(tmp, { recursive: true });
// Without the GPU: Chromium's software canvas keeps a round at full speed headless.
const b = await chromium.launch({ args: (process.env.CHROME_ARGS ?? '--disable-gpu').split(' ').filter(Boolean) });
const career = { v: 1, name: 'Marta', color: '#f2b632', money: 120, owned: ['graziella', 'zaino', 'urbana', 'termica', 'lights', 'mount'], kit: { bike: 'urbana', bag: 'termica' }, best: {}, rating: 4.8, stima: 3, cond: 92, shifts: 6, cities: [], seen: {}, sound: false,
  arcade: { best: {}, seen: {}, rounds: 9, score: 21000, bestCombo: 5, explored: {}, shortcuts: {}, shortcutsN: 4, daily: {}, from: 2 }, look: { bag: 'arancio', bell: 'ding', helmet: null } };
// Load and start first, unrecorded; then a recording context replays the same round from its start.
const ctx = await b.newContext({ viewport: { width: 1280, height: 720 }, recordVideo: { dir: tmp, size: { width: 1280, height: 720 } } });
await ctx.addInitScript((c) => { localStorage.setItem('rider.career.v1', JSON.stringify(c)); }, career);
const p = await ctx.newPage();
await p.goto(`${BASE}?unlock&lang=${process.env.LANG_ || 'it'}`);
await p.waitForFunction(() => window.__rider && window.__rider.ready, null, { timeout: 60000 });
await p.evaluate(() => document.fonts.ready);
await p.waitForTimeout(2500);   // the title, alive
await p.evaluate(async () => { const app = window.__rider; await app.playRound({ ...app.G.rounds.find((x) => x.id === 'roma-2'), start: 19.6 * 3600 }, { bots: 3, seed: 'preview' }); });
await p.waitForFunction(() => window.__rider.session && window.__rider.session.debug.tl.st);
await p.evaluate(() => { const s = window.__rider.session; s.view.cam.z = 3.3; s.userZoom = 3.3; });
const t0 = Date.now();
while (Date.now() - t0 < SECS * 1000) {
  await p.evaluate(() => {
    const s = window.__rider.session; if (!s?.alive) return;
    const c = s.debug.city; const r = s.debug.rider; const mine = s.mine();
    const go = (at) => { if (s.autoStop) return; if (!s.auto || Math.hypot(s.auto.x - at.x, s.auto.y - at.y) > 3) { if (Math.hypot(r.x - at.x, r.y - at.y) > 14) { s.auto = { e: at.e, d: at.d, x: at.x, y: at.y }; s.routeCache = null; } } };
    const pk = mine.find((o) => o.status === 'picked'); if (pk) return go(c.addrs[pk.to].at);
    const tk = mine.find((o) => o.status === 'taken'); if (tk) return go(c.pois[tk.from].at);
    const room = s.kit.capacity - mine.reduce((a, x) => a + x.size, 0);
    const o = s.boardOrders().find((x) => x.size <= room);
    if (o) { if (!s.accepting) { s.accepting = true; s.accept(o).finally(() => { s.accepting = false; }); } go(c.pois[o.from].at); }
  });
  await p.waitForTimeout(250);
}
await ctx.close();
const f = readdirSync(tmp).find((x) => x.endsWith('.webm'));
renameSync(join(tmp, f), join(OUT, 'preview.webm'));
rmSync(tmp, { recursive: true, force: true });
await b.close();
console.log('preview written to', join(OUT, 'preview.webm'));
