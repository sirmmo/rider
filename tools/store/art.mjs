// The store's art and screenshots (Playwright, against a local server of the game):
//   docker run --rm --network host -v $PWD:/w -w /w mcr.microsoft.com/playwright:v1.49.1-noble \
//     sh -c 'npm i --no-save playwright@1.49.1 >/dev/null && BASE=http://127.0.0.1:8941/ node tools/store/art.mjs store/'
// cover.png (1920 x 1080), itch-cover.png (630 x 500), itch-banner.png (1920 x 600) and
// itch-banner-960.png: Rome at dusk behind the logo, riders at work. screenshot-1..5: the title;
// Bologna in the rain under the porticoes; Rome at a nasone with the board; New York at night;
// three phone screens.
const { chromium } = await import(process.env.PLAYWRIGHT || 'playwright');
const BASE = process.env.BASE || 'http://127.0.0.1:8941/';
const OUT = process.argv[2] || 'store/';
const b = await chromium.launch({ args: ['--use-gl=angle', '--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const unlocked = { v: 1, name: 'Marta', color: '#f2b632', money: 120, owned: ['graziella', 'zaino', 'urbana', 'termica', 'lights', 'mount', 'raingear'], kit: { bike: 'urbana', bag: 'termica' }, best: {}, rating: 4.8, stima: 3, cond: 92, shifts: 6, cities: [], seen: {}, sound: false };

async function page(viewport, extra = {}, q = '') {
  const ctx = await b.newContext({ viewport, deviceScaleFactor: extra.dpr || 1, ...(extra.mobile ? { hasTouch: true, isMobile: true } : {}) });
  await ctx.addInitScript((c) => { localStorage.setItem('rider.career.v1', JSON.stringify(c)); }, unlocked);
  const p = await ctx.newPage();
  await p.goto(`${BASE}?unlock&lang=${extra.lang || 'it'}${q}`);
  await p.waitForFunction(() => window.__rider && window.__rider.ready, null, { timeout: 30000 });
  await p.evaluate(() => document.fonts.ready);
  return p;
}
/** A shift in a city at an hour, with the rider placed and moving; returns the page. */
async function shift(p, dayId, opts = {}) {
  await p.evaluate(async ([id, o]) => {
    const app = window.__rider; const G = app.G;
    let day = G.days.find((d) => d.id === id);
    day = { ...day, ...(o.start ? { start: o.start, end: o.start + 5400 } : {}), ...(o.rain !== undefined ? { rain: o.rain, rainAt: o.rain ? [0, 24] : null } : {}) };
    await app.playDay(day, { bots: 5, seed: 'store' });
  }, [dayId, { start: opts.start, rain: opts.rain }]);
  await p.waitForFunction(() => window.__rider.session && window.__rider.session.debug.tl.st);
  await p.waitForTimeout(2500);
  await p.evaluate((o) => {
    const s = window.__rider.session; const c = s.debug.city; const r = s.debug.rider;
    if (o.at) { const at = o.at(c); if (at) { r.e = at.e; r.s = at.d; } }
    if (o.accept) { const list = s.boardOrders(); if (list[0]) s.accept(list[0]); }
    if (o.zoom) { s.view.cam.z = o.zoom; s.userZoom = o.zoom; }
    if (o.tab) document.querySelector(`.ph-tabs button[data-tab="${o.tab}"]`)?.click();
    s.keys.add('up');
  }, { accept: opts.accept, zoom: opts.zoom, tab: opts.tab });
  if (opts.place) await p.evaluate(opts.place);
  await p.waitForTimeout(opts.wait || 6000);
  await p.evaluate(() => window.__rider.session.keys.clear());
  await p.waitForTimeout(800);
  return p;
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
// 2: Bologna in the rain, under the porticoes.
{
  const p = await page({ width: 1920, height: 1080 });
  await shift(p, 'bologna-portici', { rain: 1, zoom: 3.6, place: () => { const s = window.__rider.session; const c = s.debug.city; const r = s.debug.rider; const e = c.E.filter((x) => x.flags & 32 && x.len > 60).sort((a, b) => Math.hypot(a.pts[0][0], a.pts[0][1]) - Math.hypot(b.pts[0][0], b.pts[0][1]))[0]; if (e) { r.e = e.id; r.s = 5; r.dir = 1; } const o = s.boardOrders()[0]; if (o) s.accept(o); } });
  await p.screenshot({ path: `${OUT}screenshot-2-bologna.png` });
  await p.context().close();
}
// 3: Rome, at a nasone, the board open.
{
  const p = await page({ width: 1920, height: 1080 });
  await shift(p, 'roma-agosto', { zoom: 4, wait: 300, place: () => { const s = window.__rider.session; const c = s.debug.city; const r = s.debug.rider; const f = c.fountains.find((x) => x.local && Math.hypot(x.x, x.y) < 500); if (f) { r.e = f.at.e; r.s = f.at.d; r.water = 30; } } });
  await p.waitForTimeout(1500);
  await p.screenshot({ path: `${OUT}screenshot-3-roma.png` });
  await p.context().close();
}
// 4: New York at night.
{
  const p = await page({ width: 1920, height: 1080 }, { lang: 'en' });
  await shift(p, 'ny-dinner', { start: 20.5 * 3600, rain: 0, zoom: 2.6, place: () => { const s = window.__rider.session; const o = s.boardOrders()[0]; if (o) s.accept(o); } });
  await p.screenshot({ path: `${OUT}screenshot-4-newyork.png` });
  await p.context().close();
}
// 5: three phones: Paris (the board), Milan (my orders), Isola (leftovers).
{
  const shots = [];
  for (const [day, tab] of [['paris-dejeuner', 'board'], ['milano-pranzo', 'mine'], ['isola-aperitivo', 'riders']]) {
    const p = await page({ width: 390, height: 844 }, { dpr: 2, mobile: true });
    await shift(p, day, { zoom: 2.8, place: () => { const s = window.__rider.session; const o = s.boardOrders()[0]; if (o) s.accept(o); } });
    await p.evaluate((t) => document.querySelector(`.ph-tabs button[data-tab="${t}"]`)?.click(), tab);
    await p.waitForTimeout(600);
    shots.push((await p.screenshot()).toString('base64'));
    await p.context().close();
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
