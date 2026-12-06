// The store's art and screenshots (Playwright, against a local server of the game):
//   docker run --rm --network host -v $PWD:/w -w /w mcr.microsoft.com/playwright:v1.49.1-noble \
//     sh -c 'npm i --no-save playwright@1.49.1 >/dev/null && BASE=http://127.0.0.1:8941/ node tools/store/art.mjs store/'
// cover.png (1920 x 1080), itch-cover.png (630 x 500), itch-banner.png (1920 x 600) and
// itch-banner-960.png: Rome at dusk behind the logo, riders at work. screenshot-1..5: the title;
// an arcade round in Bologna (a combo, coins, the countdown, the objectives); Rome at night with a
// special order and the hot pick; New York, a party's podium; three phone screens (a round, the
// settings, the end of a round with its stars). The rounds are played by a scripted player (the
// app's tap-to-go, as a player taps the map) for a while before each picture.
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:8941/';
const OUT = process.argv[2] || 'store/';
// Without the GPU: Chromium's software canvas keeps a round at full speed headless (SwiftShader's GL does not).
const b = await chromium.launch({ args: ['--disable-gpu'] });
const unlocked = { v: 1, name: 'Marta', color: '#f2b632', money: 120, owned: ['graziella', 'zaino', 'urbana', 'termica', 'lights', 'mount', 'raingear'], kit: { bike: 'urbana', bag: 'termica' }, best: {}, rating: 4.8, stima: 3, cond: 92, shifts: 6, cities: [], seen: {}, sound: false,
  arcade: { best: {}, seen: {}, rounds: 9, score: 21000, bestCombo: 5, explored: {}, shortcuts: {}, shortcutsN: 4, daily: {}, from: 2 }, look: { bag: 'arancio', bell: 'ding', helmet: null } };

async function page(viewport, extra = {}, q = '') {
  const ctx = await b.newContext({ viewport, deviceScaleFactor: extra.dpr || 1, ...(extra.mobile ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addInitScript((c) => { localStorage.setItem('rider.career.v1', JSON.stringify(c)); }, unlocked);
  const p = await ctx.newPage();
  // No achievement toasts in the store's pictures.
  await p.addInitScript(() => { addEventListener('DOMContentLoaded', () => { const st = document.createElement('style'); st.textContent = '[class^="oa-"],[class*=" oa-"]{display:none!important}'; document.head.append(st); }); });
  await p.goto(`${BASE}?unlock&lang=${extra.lang || 'it'}${q}`);
  await p.waitForFunction(() => window.__rider && window.__rider.ready, null, { timeout: 30000 });
  await p.evaluate(() => document.fonts.ready);
  return p;
}
/** An arcade round played by a scripted player for `secs` seconds, then `stage` (in the page). */
async function round(p, roundId, opts = {}) {
  await p.evaluate(async ([id, o]) => {
    const app = window.__rider; const r = { ...app.G.rounds.find((x) => x.id === id), ...(o.start ? { start: o.start } : {}) };
    await app.playRound(r, { bots: 3, seed: o.seed || 'store' });
  }, [roundId, opts]);
  await p.waitForFunction(() => window.__rider.session && window.__rider.session.debug.tl.st);
  if (opts.zoom) await p.evaluate((z) => { const s = window.__rider.session; s.view.cam.z = z; s.userZoom = z; }, opts.zoom);
  const t0 = Date.now();
  while (Date.now() - t0 < (opts.secs || 40) * 1000) {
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
  return p;
}
/** Waits for the next delivery's juice on screen (coins and numbers flying), at most `ms`. */
async function nextDrop(p, ms = 45000) {
  await p.evaluate(() => { window.__rider.session.feat.fx.nums.length = 0; });
  await p.waitForFunction(() => (window.__rider.session?.feat.fx.parts.length || 0) > 4, null, { timeout: ms, polling: 30 }).catch(() => {});
  await p.waitForTimeout(220);
}

// The cover: Rome at dusk behind the logo (the menu hidden).
{
  const p = await page({ width: 1920, height: 1080 }, {}, '&titlecity=roma');
  await p.waitForTimeout(9000);
  await p.evaluate(() => { document.querySelector('.menu').style.display = 'none'; document.querySelector('.fine').style.display = 'none'; document.querySelector('.logo').style.fontSize = '9rem'; });
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${OUT}cover.png` });
  await p.setViewportSize({ width: 1920, height: 600 }); await p.waitForTimeout(2500); await p.screenshot({ path: `${OUT}itch-banner.png` });
  await p.setViewportSize({ width: 960, height: 300 }); await p.evaluate(() => { document.querySelector('.logo').style.fontSize = '4.5rem'; }); await p.waitForTimeout(2500); await p.screenshot({ path: `${OUT}itch-banner-960.png` });
  await p.setViewportSize({ width: 630, height: 500 }); await p.evaluate(() => { document.querySelector('.logo').style.fontSize = '5rem'; }); await p.waitForTimeout(2500); await p.screenshot({ path: `${OUT}itch-cover.png` });
  await p.context().close();
}
// 1: the title.
{ const p = await page({ width: 1920, height: 1080 }, {}, '&titlecity=bologna'); await p.waitForTimeout(9000); await p.screenshot({ path: `${OUT}screenshot-1-title.png` }); await p.context().close(); }
// 2: an arcade round in Bologna: a delivery's coins and numbers, the combo, the objectives.
{
  const p = await page({ width: 1920, height: 1080 });
  await round(p, 'bologna-1', { secs: 50, zoom: 3.4 });
  await nextDrop(p);
  await p.screenshot({ path: `${OUT}screenshot-2-bologna.png` });
  await p.context().close();
}
// 3: Rome at dusk: the hot pick, the combo.
{
  const p = await page({ width: 1920, height: 1080 });
  await round(p, 'roma-2', { secs: 40, zoom: 3.2, start: 19.4 * 3600 });
  await nextDrop(p);
  await p.screenshot({ path: `${OUT}screenshot-3-roma.png` });
  await p.context().close();
}
// 4: New York in the late afternoon, in English.
{
  const p = await page({ width: 1920, height: 1080 }, { lang: 'en' });
  await round(p, 'new-york-2', { secs: 45, zoom: 2.9, start: 17.6 * 3600 });
  await nextDrop(p);
  await p.screenshot({ path: `${OUT}screenshot-4-newyork.png` });
  await p.context().close();
}
// 5: three phones: a round in Paris, the settings, the end of a round.
{
  const shots = [];
  {
    const p = await page({ width: 390, height: 844 }, { dpr: 2, mobile: true });
    await round(p, 'paris-1', { secs: 35, zoom: 2.8 }); await nextDrop(p);
    shots.push((await p.screenshot()).toString('base64')); await p.context().close();
  }
  {
    const p = await page({ width: 390, height: 844 }, { dpr: 2, mobile: true });
    await p.click('#btn-settings'); await p.waitForTimeout(500);
    await p.evaluate(() => document.querySelector('#set-groups .card:nth-child(2)').scrollIntoView());
    shots.push((await p.screenshot()).toString('base64')); await p.context().close();
  }
  {
    const p = await page({ width: 390, height: 844 }, { dpr: 2, mobile: true });
    await round(p, 'milano-1', { secs: 75 });
    await p.evaluate(() => window.__rider.session.end());
    await p.waitForTimeout(1500);
    shots.push((await p.screenshot()).toString('base64')); await p.context().close();
  }
  const ctx = await b.newContext({ viewport: { width: 1920, height: 1080 } });
  const p = await ctx.newPage();
  await p.setContent(`<body style="margin:0;background:linear-gradient(135deg,#11181c,#18a999);display:flex;gap:70px;justify-content:center;align-items:center;height:1080px">${shots.map((s) => `<img src="data:image/png;base64,${s}" style="height:960px;border-radius:34px;box-shadow:0 20px 60px rgba(0,0,0,.5)">`).join('')}</body>`);
  await p.waitForTimeout(500);
  await p.screenshot({ path: `${OUT}screenshot-5-phone.png` });
  await ctx.close();
}
await b.close();
console.log('store art written to', OUT);
