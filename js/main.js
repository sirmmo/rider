// Rider: the page. The game folder (game/) on the OpenRider engine (vendor/openrider), the
// cities (cities/*.json, built from OpenStreetMap), the screens: the title (a real city alive
// behind the logo), the career, the day's shift, online rooms (js/online.js), the sandbox (any
// bundled city, or a new one imported from OpenStreetMap), the bicycle shop, the brief before a
// shift, the shift itself (js/play.js), the end of it. The arcade (the default): rounds of a few
// minutes with points, combos and objectives (OpenRider's arcade.js; js/arcade.js on the shift
// being played), its career, the day's challenge with its leaderboard (js/scores.js), the settings
// screen where every new feature can be switched on or off (js/settings.js), the cosmetics.
import { loadGame } from '../vendor/openrider/src/game.js';
import { loadCity } from '../vendor/openrider/src/bundle.js';
import { makeWorld } from '../vendor/openrider/src/orders.js';
import { makeTexts } from '../vendor/openrider/src/i18n.js';
import { buildCity } from '../vendor/openrider/src/city.js';
import { overpass, cityQuery, placeSearchQuery, placesFrom, boxAround, parseOsm } from '../vendor/openrider/src/osm.js';
import { itemsOf, canBuy, buy, kitOf } from '../vendor/openrider/src/economy.js';
import { startShift, fmtMoney } from './play.js';
import { soloNet } from './net.js';
import { loadCareer, saveCareer, openLevels, levelStars, afterShift, dailyShift, today, COLOURS, speedOf, fmtSpeed, migrateCareer, openRounds, roundsOf, roundStars, arcadeStars, nextRound, afterRound, LOOKS, unlockedLooks, exploredShare, keepExplored } from './career.js';
import { loadSettings, saveSettings, applyPreset, toggle, FEATURES, GROUPS, PRESETS, applies, rulesOf, feature } from './settings.js';
import { dailyRound, dailyRules, fetchTop, sendScore, scoreCode } from './scores.js';
import { objectiveValue, awards, standings } from '../vendor/openrider/src/arcade.js';
import { objectiveText } from './arcade.js';
import { unlock, setSound, play } from './sound.js';
import { trackAchievements } from './achievements.js';
import { initOnline } from './online.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const app = {
  G: null, texts: null, t: Object.assign((k) => k, { has: () => false }), lang: 'it', ready: false, career: loadCareer(), settings: loadSettings(), index: null, bundles: new Map(), cities: new Map(), session: null, title: null, sandboxCity: null,
};
window.__rider = app;

/** City colours: roofs as seen from above, trams and buses (no operator's livery). */
export const PALETTES = {
  'quarto-oggiaro': { roofs: ['#a7a39b', '#b2ada3', '#9b978f', '#c08566', '#b9b3a8'], tramBody: '#f2a900' },
  rogoredo: { roofs: ['#b4a99a', '#c08566', '#a29d95', '#c9946f', '#9d988f'] },
  isola: { roofs: ['#b9785a', '#c48a68', '#9c9a96', '#a9a39a', '#c08566'], tramBody: '#f2a900' },
  milano: { roofs: ['#b9785a', '#c48a68', '#a8a39b', '#c99a74', '#b07a5e'], tramBody: '#f2a900' },
  bologna: { roofs: ['#c26f4c', '#cc7b55', '#b96845', '#d18a62', '#bf7450'], bus: '#d9752b' },
  roma: { roofs: ['#c9825a', '#d29466', '#c27a53', '#d8a271', '#bd7a57'], ground: '#ebe2cf', tramBody: '#e9e2cf' },
  paris: { roofs: ['#9aa3ab', '#a7b0b7', '#8f989f', '#b7bcc0', '#a09f9a'], ground: '#e5e1d8', roofEdge: '#6f777d', bus: '#4f7a5a' },
  berlin: { roofs: ['#a86b5a', '#9a5c4c', '#8d8f92', '#a2a4a6', '#b77a63'], ground: '#e1ddd2', tramBody: '#f0d335', bus: '#f0d335' },
  'new-york': { roofs: ['#7e7a76', '#8f8a85', '#a0675a', '#6f6c69', '#9a948c', '#b2aaa0'], ground: '#d9d6cf', roofEdge: '#55524e', bus: '#3d6db5' },
};

async function boot() {
  // A file of the game folder; tried three times (a busy server, a flaky line); only a 404 means it is not there.
  const read = async (name) => {
    let last = null;
    for (let i = 0; i < 3; i++) {
      try {
        const r = await fetch(`game/${name}`);
        if (r.status === 404) throw Object.assign(new Error(`${name}: 404 ENOENT`), { missing: true });
        if (r.ok) return await r.text();
        last = new Error(`${name}: HTTP ${r.status}`);
      } catch (e) { if (e.missing) throw e; last = e; }
      await new Promise((ok) => setTimeout(ok, 400 * (i + 1)));
    }
    throw last;
  };
  // ?set=name=value (as the simulator's --set): a page's parameters, for tests (online, every page alike).
  const sets = Object.fromEntries(params.getAll('set').map((x) => x.split('=')).filter((x) => x.length === 2));
  app.G = await loadGame(read, { params: sets });
  // An older career: its realistic progress opens the same cities in the arcade (nothing is lost).
  const migrated = migrateCareer(app.G, app.career);
  if (migrated.arcade.from !== app.career.arcade?.from) { app.career = migrated; saveCareer(app.career); }
  window.WavedashHook?.progress(0.3);
  app.index = await fetch('cities/index.json').then((r) => r.json()).catch(() => ({ cities: [] }));
  app.lang = params.get('lang') || app.career.lang || (navigator.language || 'it').slice(0, 2);
  if (!app.G.languages.includes(app.lang)) app.lang = app.G.language;
  setLang(app.lang);
  setSound(app.career.sound !== false);
  app.ach = trackAchievements(() => window.openachievements, app);
  if (params.has('unlock')) { app.unlockAll = true; app.career.money = Math.max(app.career.money, 2000); }
  wire();
  initOnline(app);
  await showTitle();
  app.ready = true;
  window.WavedashHook?.ready();
  addEventListener('pointerdown', unlock, { once: true });
  addEventListener('keydown', unlock, { once: true });
  if (params.get('join')) { show('online'); app.online.join(params.get('join')); }
}

function setLang(lang) {
  app.lang = lang;
  app.t = makeTexts(app.G, lang);
  document.documentElement.lang = lang;
  for (const el of document.querySelectorAll('[data-t]')) el.textContent = app.t(el.dataset.t);
  $('#btn-lang').textContent = lang === 'it' ? 'English' : 'Italiano';
  const oa = window.openachievements;
  if (oa && oa.opts) { oa.opts.unlockedText = app.t('ui.ach_unlocked'); oa.opts.listTitle = app.t('ui.achievements'); }
}
window.achText = (v) => { const k = `ach.${v.id}`; return app.t.has?.(`${k}.title`) ? { title: app.t(`${k}.title`), description: app.t(`${k}.desc`) } : null; };

export function show(id) {
  for (const s of document.querySelectorAll('.screen')) s.hidden = s.id !== id;
  if (id !== 'title' && app.title) { app.title.stop(); app.title = null; }
  if (id === 'title') showTitle();
}
app.show = show;

// ---- Cities ------------------------------------------------------------------------------------

export async function cityById(id) {
  if (id === 'sandbox' && app.sandboxCity) return app.sandboxCity;
  if (app.cities.has(id)) return app.cities.get(id);
  const b = await fetch(`cities/${id}.json`).then((r) => { if (!r.ok) throw new Error(`no city ${id}`); return r.json(); });
  const city = loadCity(b);
  const entry = { city, W: makeWorld(app.G, city), palette: PALETTES[id] || {} };
  app.cities.set(id, entry);
  return entry;
}
app.cityById = cityById;
const bundled = () => (app.index?.cities || []).map((c) => c.id);
const cityInfo = (id) => (app.index?.cities || []).find((c) => c.id === id);

// ---- Title -------------------------------------------------------------------------------------

async function showTitle() {
  if (app.title || $('#title').hidden) return;
  const c = app.career;
  const L = openLevels(app.G, c, app.unlockAll);
  const next = app.G.levels.filter((x) => L.includes(x.id)).flatMap((x) => x.days).find((d) => !c.best[d]?.stars);
  const btn = $('#btn-continue');
  if (c.shifts > 0 && next) { btn.hidden = false; btn.textContent = `${app.t('ui.continue_realistic')}: ${dayTitle(app.G.days.find((d) => d.id === next))}`; btn.onclick = () => brief(app.G.days.find((d) => d.id === next)); } else btn.hidden = true;
  // Play: the next arcade round (or, with the realistic preset, the next realistic shift).
  const play = $('#btn-play');
  if (app.settings.mode === 'realistic') {
    const d = next ? app.G.days.find((x) => x.id === next) : app.G.days[0];
    play.textContent = `${app.t('ui.play')} · ${dayTitle(d)}`; play.onclick = () => brief(d);
  } else {
    const r = nextRound(app.G, c);
    play.textContent = `${app.t('ui.play')} · ${roundTitle(r)}`; play.onclick = () => { app.briefBack = 'title'; briefRound(r); };
  }
  // A city alive behind the logo: the career's furthest city, its computer riders at work.
  const ids = bundled();
  if (!ids.length) return;
  // A lively centre behind the logo, a different one each day.
  const lively = ['bologna', 'roma', 'milano', 'paris', 'berlin', 'new-york', 'isola'].filter((c) => ids.includes(c));
  const lastCity = lively.length ? lively[new Date().getDate() % lively.length] : ids[0];
  try {
    const { city, W, palette } = await cityById(params.get('titlecity') || lastCity);
    if ($('#title').hidden || app.title) return;
    const day = { ...app.G.days.find((d) => d.id === 'free'), id: 'title', city: city.id, start: 19.5 * 3600, end: 22 * 3600, date: '20260612', rain: 0 };
    app.title = startShift({ G: app.G, W, city, day, net: soloNet(), career: c, t: app.t, palette, bots: 8, seed: 'title', title: true, canvas: $('#title-city') });
  } catch (e) { console.warn('title city:', e); }
}

// ---- Wiring --------------------------------------------------------------------------------------

function wire() {
  for (const b of document.querySelectorAll('[data-go]')) b.onclick = () => show(b.dataset.go);
  $('#btn-career').onclick = () => { renderCareer(); show('career'); };
  $('#btn-arcade').onclick = () => { renderArcade(); show('arcade'); };
  $('#btn-settings').onclick = () => { app.settingsBack = 'title'; renderSettings(); show('settings'); };
  $('#settings-back').onclick = () => show(app.settingsBack || 'title');
  $('#btn-daily').onclick = () => { app.briefBack = 'title'; briefRound(dailyRound(app.G, today(), bundled())); };
  $('#btn-online').onclick = () => { app.online.open(); show('online'); };
  $('#btn-sandbox').onclick = () => { renderSandbox(); show('sandbox'); };
  $('#btn-shop').onclick = () => { app.shopBack = 'title'; renderShop(); show('shop'); };
  $('#shop-back').onclick = () => show(app.shopBack || 'title');
  $('#btn-ach').onclick = () => window.openachievements?.showList?.() ?? window.openachievements?.toggleList?.();
  $('#btn-how').onclick = () => dialog(app.t('help.html'));
  $('#btn-keys').onclick = () => dialog(app.t('help.html'));
  $('#btn-credits').onclick = () => dialog(app.t('credits.html'));
  $('#btn-lang').onclick = () => { setLang(app.lang === 'it' ? 'en' : 'it'); app.career.lang = app.lang; saveCareer(app.career); };
  $('#btn-sound').onclick = () => { app.career.sound = app.career.sound === false; setSound(app.career.sound); saveCareer(app.career); $('#btn-sound').style.opacity = app.career.sound ? 1 : 0.4; };
  $('#btn-quit').onclick = () => { if (app.session) { app.session.stop(); app.session.ctx.net.leave?.(); keepExplored(app.career); saveCareer(app.career); app.session = null; } $('#pause').hidden = true; show('title'); };
  $('#brief-back').onclick = () => show(app.briefBack || 'title');
  $('#btn-again').onclick = () => (app.lastRound ? briefRound(app.lastRound) : app.lastDay && brief(app.lastDay));
  $('#btn-end-career').onclick = () => { if (app.lastRound) { renderArcade(); show('arcade'); } else { renderCareer(); show('career'); } };
  $('#btn-end-shop').onclick = () => { app.shopBack = 'end'; renderShop(); show('shop'); };
}

export function dialog(html) { $('#dlg-body').innerHTML = html; $('#dlg').showModal(); }
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hhmm = (s) => `${String(Math.floor(s / 3600) % 24).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`;
const cityName = (id) => (id === 'sandbox' ? app.sandboxCity?.city.name : cityInfo(id)?.name) || id;
export function dayTitle(d) { return d.daily ? `${app.t('ui.daily_realistic')} · ${cityName(d.city)}` : app.t.has(`day.${d.id}`) ? app.t(`day.${d.id}`) : `${cityName(d.city)} ${hhmm(d.start)}`; }
app.dayTitle = dayTitle;

/**
 * The game speed's buttons (1×, 1,5×, 2×, 3×: [time] speeds) in `box`, the career's last choice
 * on; a pick is remembered in the career (this browser). Returns () => the speed picked.
 */
function speedPicker(box, onPick = () => {}) {
  const { G } = app;
  let cur = speedOf(G, app.career);
  box.replaceChildren();
  for (const x of G.time.speeds) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = fmtSpeed(x, app.lang);
    b.setAttribute('role', 'radio'); b.dataset.speed = String(x);
    const mark = () => { for (const y of box.children) { const on = y === b; y.classList.toggle('on', on); y.setAttribute('aria-checked', String(on)); } };
    b.onclick = () => { cur = x; mark(); app.career.speed = x; saveCareer(app.career); onPick(x); };
    if (x === cur) { b.classList.add('on'); b.setAttribute('aria-checked', 'true'); } else b.setAttribute('aria-checked', 'false');
    box.append(b);
  }
  box.parentElement.hidden = G.time.speeds.length < 2;
  return () => cur;
}
app.speedPicker = speedPicker;
app.fmtSpeed = (x) => fmtSpeed(x, app.lang);
const money = (x, cur = '€') => fmtMoney({ city: { currency: cur } }, x);

// ---- Career ----------------------------------------------------------------------------------------

function renderCareer() {
  const { G, career: c, t } = app;
  $('#wallet').textContent = money(c.money);
  const open = openLevels(G, c, app.unlockAll);
  const box = $('#levels'); box.replaceChildren();
  // Today's realistic shift (one a day, in a city the career opened).
  const today0 = document.createElement('button'); today0.className = 'primary'; today0.textContent = t('ui.daily_realistic');
  today0.onclick = () => { app.briefBack = 'career'; brief(dailyShift(G, c, today(), bundled())); };
  box.append(today0);
  G.levels.forEach((L, i) => {
    const info = cityInfo(L.city);
    const ok = open.includes(L.id) && info;
    const d = document.createElement('div'); d.className = `level ${ok ? '' : 'locked'}`;
    const cv = document.createElement('canvas'); d.append(cv);
    const body = document.createElement('div'); body.className = 'lv-body';
    body.innerHTML = `<h3>${i + 1}. ${esc(info?.name || L.city)}</h3><div class="area">${esc(info?.area || '')}</div>`;
    const days = document.createElement('div'); days.className = 'days';
    for (const id of L.days) {
      const day = G.days.find((x) => x.id === id);
      const b = document.createElement('button'); b.className = 'day'; b.disabled = !ok;
      const st = c.best[id]?.stars || 0;
      b.innerHTML = `<span>${esc(dayTitle(day))}</span><span class="st">${'★'.repeat(st)}${'☆'.repeat(3 - st)}</span>`;
      b.onclick = () => { app.briefBack = 'career'; brief(day); };
      days.append(b);
    }
    body.append(days);
    if (!ok && i > 0) body.append(Object.assign(document.createElement('p'), { className: 'note small', textContent: info ? t('ui.locked', { n: L.unlock, have: levelStars(c, G.levels[i - 1]) }) : t('ui.no_data') }));
    d.append(body); box.append(d);
    if (info) cityThumb(cv, L.city);
  });
}

async function cityThumb(cv, id, fog = false) {
  try {
    const { city, palette } = await cityById(id);
    const { createCityView } = await import('../vendor/openrider/src/render.js');
    const ov = createCityView(document.createElement('canvas'), city, { palette }).overview(360);
    cv.width = cv.clientWidth * devicePixelRatio || 360; cv.height = cv.clientHeight * devicePixelRatio || 120;
    const g = cv.getContext('2d'); const k = Math.max(cv.width / ov.canvas.width, cv.height / ov.canvas.height);
    const ox = (cv.width - ov.canvas.width * k) / 2; const oy = (cv.height - ov.canvas.height * k) / 2;
    g.drawImage(ov.canvas, ox, oy, ov.canvas.width * k, ov.canvas.height * k);
    if (fog) {
      // The arcade's map: what the career has not explored yet under a fog; shortcuts found in gold.
      const P = (x, y) => [ox + (x - ov.x0) * ov.sc * k, oy + (ov.y1 - y) * ov.sc * k];
      const { explored } = await import('./career.js');
      const step = 40; g.fillStyle = 'rgba(17,24,28,0.72)';
      for (let y = ov.y0; y < ov.y1; y += step) for (let x = ov.x0; x < ov.x1; x += step) {
        if (explored(app.career, city, x + step / 2, y + step / 2)) continue;
        const [X0, Y0] = P(x, y + step); const [X1, Y1] = P(x + step, y); g.fillRect(X0, Y0, X1 - X0 + 0.6, Y1 - Y0 + 0.6);
      }
      g.strokeStyle = '#ffd34d'; g.lineWidth = 2 * (devicePixelRatio || 1); g.lineCap = 'round';
      for (const eid of app.career.arcade?.shortcuts?.[id] || []) { const e = city.E[eid]; if (!e) continue; g.beginPath(); e.pts.forEach((p, i) => { const [X, Y] = P(p[0], p[1]); if (i) g.lineTo(X, Y); else g.moveTo(X, Y); }); g.stroke(); }
    }
    return city;
  } catch { return null; }
}

// ---- Shop ------------------------------------------------------------------------------------------

function renderShop() {
  const { G, t } = app; const c = app.career;
  $('#shop-wallet').textContent = money(c.money);
  const box = $('#shop-body'); box.replaceChildren();
  const kit = kitOf(G, c.kit);
  for (const slot of ['bike', 'bag', 'gear']) {
    box.append(Object.assign(document.createElement('h3'), { textContent: t(`shop.${slot}`) }));
    for (const it of itemsOf(G, slot)) {
      const owned = c.owned.includes(it.id);
      const on = kit.bike?.id === it.id || kit.bag?.id === it.id;
      const d = document.createElement('div'); d.className = `item ${owned ? 'owned' : ''} ${on ? 'on' : ''}`;
      const bars = slot === 'bike' ? `<div class="bars">${[['accel', it.accel / 4], ['speed', it.vmax / 14.5], ['handling', (it.handling ?? 1) / 1.3], ['carry', (3 + (it.capacity || 0)) / 9]].map(([k, v]) => `<span>${esc(t(`shop.stat_${k}`))}<i style="width:${Math.round(Math.min(1, v) * 100)}%"></i></span>`).join('')}</div>` : '';
      const stats = slot === 'bike' ? t('shop.bike_stats', { v: String(Math.round(it.vmax * 3.6 * 2) / 2).replace('.', app.lang === 'it' ? ',' : '.'), climb: it.climb <= 2 ? t('shop.climb_easy') : it.climb >= 7.5 ? t('shop.climb_hard') : t('shop.climb_ok'), cap: it.capacity ? `+${it.capacity}` : '–' })
        : slot === 'bag' ? t('shop.bag_stats', { cap: it.capacity, ins: it.insulated ? t('shop.insulated') : '' }) : it.consumable ? t('shop.stock', { n: c.stock?.[it.id] || 0 }) : '';
      d.innerHTML = `<h4><span>${esc(t(`item.${it.id}.name`))}</span><span class="price">${it.price ? money(it.price) : t('shop.free')}</span></h4><p>${esc(t(`item.${it.id}.desc`))}</p><div class="stats">${esc(stats)}</div>${bars}`;
      const row = document.createElement('div'); row.className = 'row';
      if (owned && (slot === 'bike' || slot === 'bag')) {
        const b = document.createElement('button'); b.className = on ? 'primary small' : 'small'; b.textContent = on ? t('shop.in_use') : t('shop.use'); b.disabled = on;
        b.onclick = () => { c.kit[slot] = it.id; saveCareer(c); renderShop(); };
        row.append(b);
      } else if (!owned || it.consumable) {
        const chk = canBuy(G, c, it.id);
        const b = document.createElement('button'); b.className = 'primary small'; b.textContent = t('shop.buy'); b.disabled = !chk.ok;
        b.onclick = () => { Object.assign(app.career, buy(G, c, it.id)); saveCareer(app.career); play('coins'); app.ach.bought(it.id); renderShop(); };
        row.append(b);
        if (!chk.ok && chk.why !== 'owned') row.append(Object.assign(document.createElement('span'), { className: 'note small', textContent: t(`shop.why_${chk.why}`, { needs: t(`item.${it.needs}.name`) }) }));
      } else row.append(Object.assign(document.createElement('span'), { className: 'note small', textContent: t('shop.owned') }));
      d.append(row); box.append(d);
    }
  }
  // The look: helmets, bags and bells that arcade stars unlock.
  box.append(Object.assign(document.createElement('h3'), { textContent: t('shop.look', { n: arcadeStars(c) }) }));
  const have = unlockedLooks(c).map((x) => x.id);
  for (const kind of ['helmet', 'bag', 'bell']) {
    const d = document.createElement('div'); d.className = 'item';
    d.innerHTML = `<h4><span>${esc(t(`shop.look_${kind}`))}</span></h4>`;
    const row = document.createElement('div'); row.className = 'row';
    const cur = c.look?.[kind] ?? (kind === 'bag' ? 'svelto' : kind === 'bell' ? 'classic' : null);
    if (kind === 'helmet') { const b = document.createElement('button'); b.className = `small ${!cur ? 'primary' : ''}`; b.textContent = t('look.own_colour'); b.onclick = () => { c.look = { ...c.look, helmet: null }; saveCareer(c); renderShop(); }; row.append(b); }
    for (const [id, k, value, n] of LOOKS) {
      if (k !== kind) continue;
      const b = document.createElement('button'); b.className = `small ${cur === id ? 'primary' : ''}`;
      b.disabled = !have.includes(id);
      b.innerHTML = `${kind === 'bell' ? '♪' : `<i class="sw" style="background:${esc(value)}"></i>`} ${esc(t(`look.${id}`))}${have.includes(id) ? '' : ` ★${n}`}`;
      b.onclick = () => { c.look = { ...c.look, [kind]: id }; saveCareer(c); if (kind === 'bell') play(value); renderShop(); };
      row.append(b);
    }
    d.append(row); box.append(d);
  }
  // The workshop: the bicycle's state, a service between shifts.
  const w = document.createElement('div'); w.className = 'item';
  w.innerHTML = `<h4><span>${esc(t('shop.workshop'))}</span><span class="price">${money(15)}</span></h4><p>${esc(t('shop.workshop_desc', { cond: Math.round(c.cond) }))}</p>`;
  const b = document.createElement('button'); b.className = 'small'; b.textContent = t('shop.service'); b.disabled = c.cond >= 99 || c.money < 15;
  b.onclick = () => { c.money = Math.round((c.money - 15) * 100) / 100; c.cond = 100; saveCareer(c); renderShop(); };
  w.append(b); box.prepend(w);
}

// ---- Brief, play, end -----------------------------------------------------------------------------------

async function brief(day) {
  const { t } = app;
  app.lastDay = day;
  $('#brief-title').textContent = dayTitle(day);
  const info = day.city === 'sandbox' ? null : cityInfo(day.city);
  if (!info && day.city !== 'sandbox') { dialog(`<p>${esc(t('ui.no_data'))}</p>`); return; }
  show('brief');
  $('#brief-when').textContent = `${hhmm(day.start)}–${hhmm(day.end)} · ${day.rainAt ? t('ui.rain_expected') : day.rain > 0.25 ? t('ui.rain_maybe') : t('ui.dry')}`;
  $('#brief-desc').textContent = t.has(`desc.${day.id}`) ? t(`desc.${day.id}`) : (info?.note ? t(`city.${day.city}`) : app.sandboxCity?.city.name || '');
  const cur = (day.city === 'sandbox' ? app.sandboxCity?.city.currency : info?.currency) || '€';
  const pay = day.city === 'sandbox' ? 1 : ((await cityById(day.city)).city.b.pay ?? 1);
  $('#brief-goals').innerHTML = (day.goals || []).map((g) => `<li>${esc(t(`goal.${g.kind}`, { n: g.kind === 'rating' ? String(g.n).replace('.', ',') : g.n }))} <span class="note">+${money(g.bonus * pay, cur)}</span></li>`).join('');
  $('#brief-stars').textContent = day.stars ? t('ui.stars_need', { a: money(day.stars[0] * pay, cur), b: money(day.stars[1] * pay, cur), c: money(day.stars[2] * pay, cur) }) : '';
  const kit = kitOf(app.G, app.career.kit);
  $('#brief-kit').textContent = t('ui.kit_line', { bike: t(`item.${kit.bike.id}.name`), bag: t(`item.${kit.bag.id}.name`), cap: kit.capacity, cond: Math.round(app.career.cond) });
  $('#brief-data').textContent = info ? t('ui.data_note', { date: (info.osm?.timestamp || '').slice(0, 10) }) : t('ui.data_note_live');
  const cv = $('#brief-map');
  cityThumbFor(cv, day.city);
  const speedNote = (x) => { $('#brief-speed-note').textContent = x === 1 ? '' : t('ui.speed_note', { min: Math.round((day.end - day.start) / app.G.time.scale / x / 60) }); };
  const speed = speedPicker($('#brief-speed'), speedNote);
  speedNote(speed());
  app.lastRound = null;
  $('#brief-std').hidden = true; $('#brief-top').hidden = true; $('#brief-speed-pick').hidden = app.G.time.speeds.length < 2;
  rulesChips($('#brief-rules'), rulesOf({ ...app.settings, mode: 'realistic' }));
  $('#btn-start').onclick = () => playDay(day, { bots: Number($('#brief-bots').value), speed: speed() });
}
app.brief = brief;

async function cityThumbFor(cv, id) {
  if (id === 'sandbox') return;
  cityThumb(cv, id);
}

export async function playDay(day, opts = {}) {
  const { t } = app;
  const entry = await cityById(day.city);
  show('play');
  $('#notes').replaceChildren(); $('#actions').replaceChildren(); $('#pause').hidden = true;
  const net = opts.net || soloNet();
  const ctx = {
    G: app.G, W: entry.W, city: entry.city, day, net, career: app.career, t, lang: app.lang, palette: entry.palette, bots: opts.bots ?? 4, speed: opts.speed ?? 1,
    seed: opts.seed || `${day.id}|${Date.now() % 100000}`, host: opts.host, joined: opts.joined, free: day.city === 'sandbox' || day.daily,
    ach: (id) => app.ach.unlock(id),
    onEnd: (res, extra) => endShift(day, res, extra, entry),
    rules: opts.rules || rulesOf({ ...app.settings, mode: 'realistic' }), settings: app.settings, team: opts.team,
    round: opts.round || null, objectives: opts.objectives || opts.round?.objectives || [],
  };
  app.session = startShift(ctx);
  app.ach.started(day, entry.city);
  return app.session;
}
app.playDay = playDay;

function endShift(day, res, extra, entry) {
  const { G, t } = app;
  if (extra.S?.arcade) return endRound(day, res, extra, entry);
  $('#end-arcade').hidden = true; $('#end-stars').hidden = false; $('#end-money').hidden = false; $('#end-parts').hidden = false; $('#end-goals').hidden = false;
  app.session = null;
  const { career, unlocked, bonus } = afterShift(G, app.career, day, res, extra.rider, { pay: entry.city.b.pay, free: day.city === 'sandbox', city: entry.city.id });
  app.career = career; saveCareer(career);
  app.ach.ended(day, res, extra, entry.city, career);
  show('end');
  const cur = entry.city.currency;
  $('#end-title').textContent = `${dayTitle(day)} · ${res.place}/${res.of}`;
  $('#end-stars').textContent = `${'★'.repeat(res.stars)}${'☆'.repeat(3 - res.stars)}`;
  $('#end-money').textContent = money(res.net, cur);
  const st = extra.st; const R = st.riders.find((x) => x.seat === res.seat);
  const parts = [[t('end.pay'), money(R.pay, cur)], [t('end.tips'), money(R.tips, cur)], [t('end.bonus'), money(R.bonus, cur)], [t('end.spent'), `−${money(R.spent, cur)}`], [t('end.goals_bonus'), money(bonus, cur)],
    [t('end.deliveries'), `${res.deliveries} (${t('end.late', { n: res.late })})`], [t('end.quality'), `${res.quality}%`], [t('end.km'), `${String(res.km).replace('.', ',')} km`], [t('end.rating'), res.rating.toFixed(2).replace('.', ',')]];
  if (res.noShows) parts.push([t('end.noshows'), `${res.noShows} (${t('end.eaten', { n: res.eaten })}, ${t('end.shared', { n: res.shared })}, ${t('end.given', { n: res.given })})`]);
  $('#end-parts').innerHTML = parts.map(([a, b]) => `<li><span>${esc(a)}</span><b>${esc(b)}</b></li>`).join('');
  $('#end-goals').innerHTML = (res.goals || []).map((g) => `<li class="${g.done ? 'done' : ''}">${esc(t(`goal.${g.kind}`, { n: g.kind === 'rating' ? String(g.n).replace('.', ',') : g.n }))}</li>`).join('');
  $('#end-algo').textContent = t('end.algo', {}, res.deliveries * 7 + res.late);
  $('#end-riders').innerHTML = extra.all.sort((a, b) => b.net - a.net).map((x) => `<tr class="${x.me ? 'me' : ''}"><td><span style="color:${esc(x.color)}">●</span> ${esc(x.name)}${x.bot ? ` <span class="note">(${esc(t('ui.computer'))})</span>` : ''}</td><td>${x.deliveries}</td><td class="n">${money(x.net, cur)}</td></tr>`).join('');
  $('#end-unlock').textContent = unlocked.length ? t('end.unlocked', { city: unlocked.map((id) => cityName(G.levels.find((L) => L.id === id).city)).join(', ') }) : '';
  play('coins');
}


// ---- Arcade rounds ------------------------------------------------------------------------------------

/** A round's name: the city and its number, the day's challenge, a free round. */
export function roundTitle(r) {
  if (!r) return '';
  if (r.daily) return `${app.t('ui.daily')} · ${cityName(r.city)}`;
  if (r.free) return `${app.t('ui.free_round')} · ${cityName(r.city)}`;
  const n = roundsOf(app.G, r.level).indexOf(r) + 1;
  return `${cityName(r.city)} · ${app.t('ui.round_n', { n })}`;
}
app.roundTitle = roundTitle;

/** A free round in a city (the sandbox). */
function freeRound(cityId) {
  const tpl = app.G.rounds.find((r) => r.id === 'free-round');
  const h = new Date().getHours();
  return { ...tpl, id: `free-${cityId}`, city: cityId, free: true, start: (h >= 17 || h < 4 ? 20 : 12.5) * 3600 };
}

/** The rules' chips: what is on and off, in a brief or a lobby. */
function rulesChips(box, rules) {
  const { t } = app; const mode = rules.mode;
  const on = (k) => (feature(k)[3] === 'room' ? !!rules.ride?.[k] : k === 'objectives' ? !!rules.objectives : !!rules[k]);
  const chips = FEATURES.filter(([k, , , kind]) => kind !== 'personal' && applies(k, mode)).map(([k]) => `<span class="${on(k) ? '' : 'off'}">${esc(t(`feat.${k}`))}</span>`);
  if (rules.party) chips.unshift(`<span>${esc(t(`room.mode_${rules.party}`))}</span>`, ...(rules.steal ? [`<span>${esc(t('room.steal'))}</span>`] : []), ...(rules.relay ? [`<span>${esc(t('room.relay'))}</span>`] : []), ...(rules.live ? [`<span>${esc(t('room.live'))}</span>`] : []));
  box.innerHTML = `<span>${esc(t(mode === 'arcade' ? 'set.mode_arcade' : 'set.mode_realistic'))}</span>${chips.join('')}`;
}
app.rulesChips = rulesChips;

/** A round's day for the engine: its city, its hour, its length (a relaxed round is longer). */
export function roundDay(round, rules) {
  const G = app.G; const A = G.arcade;
  const secs = (round.secs || A.round) * (rules?.relaxed ? A.relaxed : 1);
  return { id: round.id, city: round.city, start: round.start, end: round.start + Math.round(secs * G.time.scale), date: round.date, rain: round.rain ? 1 : 0, rainAt: round.rain ? [round.start / 3600, round.start / 3600 + 1] : undefined, heat: 1, flags: {}, goals: [], stars: null };
}
app.roundDay = roundDay;

async function briefRound(round) {
  const { t } = app;
  app.lastRound = round; app.lastDay = null;
  const info = round.city === 'sandbox' ? null : cityInfo(round.city);
  if (!info && round.city !== 'sandbox') { dialog(`<p>${esc(t('ui.no_data'))}</p>`); return; }
  show('brief');
  $('#brief-title').textContent = roundTitle(round);
  const std = !!round.daily;
  const rules = () => (std && $('#brief-std-on').checked ? dailyRules() : rulesOf(app.settings));
  const fill = () => {
    const r = rules();
    const secs = (round.secs || app.G.arcade.round) * (r.relaxed ? app.G.arcade.relaxed : 1);
    $('#brief-when').textContent = `${hhmm(round.start)} · ${t('ui.round_secs', { m: Math.floor(secs / 60), s: String(Math.round(secs % 60)).padStart(2, '0') })} · ${round.rain ? t('ui.rain_expected') : t('ui.dry')}`;
    $('#brief-goals').innerHTML = r.objectives ? round.objectives.map((o, i) => `<li class="${app.career.arcade.best[round.id]?.met?.[i] ? 'done' : ''}">★ ${esc(objectiveText(t, o))}</li>`).join('') : `<li>${esc(t('ui.no_objectives'))}</li>`;
    rulesChips($('#brief-rules'), r);
  };
  $('#brief-desc').textContent = round.daily ? t('daily.desc') : t.has(`round.${round.id}`) ? t(`round.${round.id}`) : info?.note ? t(`city.${round.city}`) : '';
  const best = round.daily ? app.career.arcade.daily[round.daily] : app.career.arcade.best[round.id]?.score;
  $('#brief-stars').textContent = best ? t('ui.best_score', { n: best }) : '';
  const kit = kitOf(app.G, app.career.kit);
  $('#brief-kit').textContent = t('ui.kit_line_arcade', { bike: t(`item.${kit.bike.id}.name`), bag: t(`item.${kit.bag.id}.name`), cap: kit.capacity });
  $('#brief-data').textContent = info ? t('ui.data_note', { date: (info.osm?.timestamp || '').slice(0, 10) }) : t('ui.data_note_live');
  $('#brief-speed-note').textContent = '';
  $('#brief-speed-pick').hidden = true;
  $('#brief-std').hidden = !std; $('#brief-std-on').onchange = fill;
  const top = $('#brief-top'); top.hidden = !std; top.textContent = '';
  if (std) fetchTop(round.daily).then((j) => { if (j && $('#brief-title').textContent === roundTitle(round)) top.innerHTML = topHtml(j); });
  fill();
  cityThumbFor($('#brief-map'), round.city);
  $('#btn-start').onclick = () => playRound(round, { bots: Number($('#brief-bots').value), rules: rules() });
}
app.briefRound = briefRound;

function topHtml(j, mine = null) {
  const { t } = app;
  if (!j?.top?.length) return `<p class="note small">${esc(t('daily.nobody'))}</p>`;
  return `<b>${esc(t('daily.top'))}</b><ol>${j.top.slice(0, 10).map((x) => `<li class="${mine && x.name === mine.name && x.score === mine.score ? 'me' : ''}">${esc(x.name)} · ${x.score}</li>`).join('')}</ol><span class="note small">${esc(t('daily.count', { n: j.count }))}</span>`;
}

export async function playRound(round, opts = {}) {
  const rules = opts.rules || rulesOf(app.settings);
  const day = roundDay(round, rules);
  app.lastRound = round;
  return playDay(day, { ...opts, rules, round, speed: 1, seed: opts.seed || round.seed || `${round.id}|${Date.now() % 100000}` });
}
app.playRound = playRound;

function endRound(day, res, extra, entry) {
  const { G, t } = app;
  const round = extra.S.ctx.round || app.lastRound;
  const st = extra.st; const me = res.seat;
  app.lastSt = st;
  const rules = extra.S.ctx.rules;
  const objs = rules.objectives ? (extra.S.ctx.objectives || []) : [];
  const met = objs.map((o) => objectiveValue(st, me, o) >= o.n);
  const daily = round?.daily && rules.mode === 'arcade' && JSON.stringify(rules) === JSON.stringify(dailyRules()) ? round.daily : null;
  keepExplored(app.career);
  const out = afterRound(G, app.career, round, res, met, { free: !!(round?.free || round?.daily || extra.S.ctx.net.online), daily: round?.daily, city: entry.city.id });
  app.career = out.career; saveCareer(app.career);
  app.ach.roundEnded(round, res, extra, entry.city, app.career, out);
  show('end');
  $('#end-arcade').hidden = false; $('#end-stars').hidden = !objs.length; $('#end-money').hidden = true; $('#end-goals').hidden = true;
  $('#end-title').textContent = `${round ? roundTitle(round) : dayTitle(day)}${res.of > 1 ? ` · ${res.place}/${res.of}` : ''}`;
  $('#end-stars').textContent = `${'★'.repeat(out.stars)}${'☆'.repeat(Math.max(0, objs.length - out.stars))}`;
  $('#end-score').textContent = res.score.toLocaleString(app.lang === 'it' ? 'it-IT' : 'en-US');
  $('#end-best').textContent = out.best ? t('end.new_best') : '';
  $('#end-objs').innerHTML = objs.map((o, i) => `<li class="${met[i] ? 'done' : ''}"><b>${met[i] ? '★' : '☆'}</b><span>${esc(objectiveText(t, o))}</span><em>${Math.min(objectiveValue(st, me, o), o.n)}/${o.n}</em></li>`).join('');
  const a = res.arcade;
  const cur = entry.city.currency;
  $('#end-parts').hidden = false;
  $('#end-parts').innerHTML = [[t('end.deliveries'), `${res.deliveries + res.noShows} (${t('end.late', { n: a.late })})`], [t('end.best_combo'), `×${a.best}`], [t('end.perfect'), a.perfect], [t('end.style'), `${a.style.drift} / ${a.style.hop} / ${a.style.slip}`], [t('end.shortcuts'), a.style.shortcut], [t('end.earned'), money(res.net, cur)]]
    .map(([x, y]) => `<li><span>${esc(x)}</span><b>${esc(String(y))}</b></li>`).join('');
  // A party: the podium and the awards.
  const party = !!rules.party || extra.all.filter((x) => !x.bot).length > 1;
  const pod = $('#end-podium'); const aw = $('#end-awards');
  pod.hidden = !party && extra.all.length < 2; aw.hidden = !party;
  const ranked = [...extra.all].sort((x, y) => x.place - y.place);
  pod.innerHTML = [ranked[1], ranked[0], ranked[2]].map((x, i) => (x ? `<div class="p${[2, 1, 3][i]}"><b>${[2, 1, 3][i]}</b><span style="color:${esc(x.color)}">●</span><span>${esc(x.name)}</span><span>${rules.party === 'race' ? `${x.deliveries + x.noShows} ${esc(t('end.del_short'))}` : x.score}</span></div>` : '')).join('');
  if (rules.teams) { const tm = standings(st).teams; pod.insertAdjacentHTML('beforeend', `<p class="note">A ${tm[0].score} · B ${tm[1].score}</p>`); }
  const nameOf = (seat) => extra.all.find((x) => x.seat === seat)?.name || '?';
  aw.innerHTML = awards(st).map((x) => `<li>${esc(t(`award.${x.award}`, { who: nameOf(x.seat) }))}</li>`).join('');
  if (party && ranked[0]?.me && extra.all.filter((x) => !x.bot).length > 1) app.ach.unlock('PODIO');
  $('#end-riders').innerHTML = ranked.map((x) => `<tr class="${x.me ? 'me' : ''}"><td><span style="color:${esc(x.color)}">●</span> ${esc(x.name)}${x.bot ? ` <span class="note">(${esc(t('ui.computer'))})</span>` : ''}</td><td>${x.deliveries + x.noShows}</td><td class="n">${x.score}</td></tr>`).join('');
  // The day's challenge: the code, the leaderboard (only if the player opted in).
  const dd = $('#end-daily'); dd.hidden = !round?.daily;
  if (round?.daily) {
    const code = daily ? scoreCode(round.daily, res.score, res.deliveries + res.noShows) : t('daily.custom_rules');
    $('#end-code').textContent = code;
    $('#end-copy').hidden = !daily; $('#end-copy').onclick = () => navigator.clipboard?.writeText(code).then(() => { $('#end-sent').textContent = t('ui.copied'); }, () => {});
    const can = daily && app.settings.share && app.settings.name;
    $('#end-send').hidden = !daily;
    $('#end-send').textContent = can ? t('daily.send') : t('daily.optin');
    $('#end-sent').textContent = '';
    $('#end-send').onclick = async () => {
      if (!app.settings.share || !app.settings.name) { app.settingsBack = 'end'; renderSettings(); show('settings'); return; }
      $('#end-send').disabled = true;
      const r = await sendScore(round.daily, app.settings.name, res.score, res.deliveries + res.noShows);
      $('#end-send').disabled = false;
      $('#end-sent').textContent = r.error ? t('daily.send_failed', { why: r.error }) : t('daily.sent', { rank: r.rank, of: r.count });
      if (!r.error) fetchTop(round.daily).then((j) => { $('#end-top').innerHTML = topHtml(j, { name: app.settings.name, score: res.score }); });
    };
    $('#end-top').textContent = '';
    fetchTop(round.daily).then((j) => { if (j) $('#end-top').innerHTML = topHtml(j); });
    app.ach.unlock('SFIDA');
  }
  const lines = [];
  if (out.unlocked.length) lines.push(t('end.unlocked', { city: out.unlocked.map((id) => cityName(G.levels.find((L) => L.id === id).city)).join(', ') }));
  for (const l of out.looks) lines.push(t('end.look', { what: t(`look.${l.id}`) }));
  $('#end-looks').textContent = lines.join(' · ');
  $('#end-unlock').textContent = '';
  $('#end-algo').textContent = t('end.algo_arcade', {}, res.score + res.deliveries);
  play('over');
  out.stars && setTimeout(() => { for (let i = 0; i < out.stars; i++) setTimeout(() => play('star', i), i * 260); }, 500);
}

// ---- The arcade career -----------------------------------------------------------------------------

function renderArcade() {
  const { G, career: c, t } = app;
  $('#ac-stars').textContent = `★ ${arcadeStars(c)}`;
  $('#ac-note').textContent = c.arcade.from === 2 ? t('ui.arcade_note_migrated') : t('ui.arcade_note');
  const open = openRounds(G, c, app.unlockAll);
  const box = $('#ac-levels'); box.replaceChildren();
  G.levels.forEach((L, i) => {
    const info = cityInfo(L.city);
    const ok = open.includes(L.id) && info;
    const d = document.createElement('div'); d.className = `level ${ok ? '' : 'locked'}`;
    const cv = document.createElement('canvas'); d.append(cv);
    const body = document.createElement('div'); body.className = 'lv-body';
    body.innerHTML = `<h3>${i + 1}. ${esc(info?.name || L.city)}</h3><div class="area">${esc(info?.area || '')}</div><div class="explored"></div>`;
    const rounds = document.createElement('div'); rounds.className = 'rounds';
    for (const r of roundsOf(G, L.id)) {
      const b = document.createElement('button'); b.className = 'day'; b.disabled = !ok;
      const best = c.arcade.best[r.id]; const st = best?.stars || 0;
      b.innerHTML = `<span>${esc(roundTitle(r))}${best?.score ? ` <span class="note">· ${best.score}</span>` : ''}</span><span class="st">${'★'.repeat(st)}${'☆'.repeat(3 - st)}</span>`;
      b.onclick = () => { app.briefBack = 'arcade'; briefRound(r); };
      rounds.append(b);
    }
    body.append(rounds);
    if (!ok && i > 0) body.append(Object.assign(document.createElement('p'), { className: 'note small', textContent: info ? t('ui.locked_arcade', { n: G.arcade.roundUnlock, have: roundStars(c, G, G.levels[i - 1]) }) : t('ui.no_data') }));
    d.append(body); box.append(d);
    if (info) cityThumb(cv, L.city, true).then((city) => { if (city) body.querySelector('.explored').textContent = t('ui.explored', { p: Math.round(exploredShare(c, city) * 100), n: (c.arcade.shortcuts[L.city] || []).length }); });
  });
}

// ---- Settings ---------------------------------------------------------------------------------------

function renderSettings() {
  const { t } = app; const S = app.settings;
  const pr = $('#set-presets'); pr.replaceChildren();
  for (const name of [...Object.keys(PRESETS), 'custom']) {
    const b = document.createElement('button'); b.type = 'button'; b.textContent = t(`set.preset_${name}`);
    b.className = S.preset === name ? 'on' : ''; b.setAttribute('role', 'radio'); b.setAttribute('aria-checked', String(S.preset === name));
    if (name === 'custom') b.disabled = true;
    else b.onclick = () => { app.settings = applyPreset(app.settings, name); saveSettings(app.settings); renderSettings(); };
    pr.append(b);
  }
  $('#set-preset-note').textContent = t(`set.preset_${S.preset}_note`);
  const box = $('#set-groups'); box.replaceChildren();
  for (const g of GROUPS) {
    const card = document.createElement('div'); card.className = 'card';
    card.innerHTML = `<h3>${esc(t(`set.group_${g}`))}</h3>`;
    for (const [k, grp, modes, kind] of FEATURES) {
      if (grp !== g) continue;
      const row = document.createElement('label'); row.className = `feat ${applies(k, S.mode) ? '' : 'na'}`;
      const cb = document.createElement('input'); cb.type = 'checkbox'; cb.checked = !!S.f[k];
      cb.onchange = () => { app.settings = toggle(app.settings, k, cb.checked); saveSettings(app.settings); renderSettings(); };
      const where = [t(`set.where_${modes}`), kind === 'room' ? t('set.kind_room') : kind === 'shared' ? t('set.kind_shared') : t('set.kind_personal')].join(' · ');
      row.append(cb);
      row.insertAdjacentHTML('beforeend', `<span class="fname">${esc(t(`feat.${k}`))}</span><span class="fdesc">${esc(t(`featd.${k}`))}</span><span class="fwhere">${esc(where)}</span>`);
      card.append(row);
    }
    box.append(card);
  }
  $('#set-share').checked = !!S.share;
  $('#set-share').onchange = () => { app.settings = { ...app.settings, share: $('#set-share').checked }; saveSettings(app.settings); };
  $('#set-name').value = S.name || app.career.name || '';
  $('#set-name').oninput = () => { app.settings = { ...app.settings, name: $('#set-name').value.trim().slice(0, 20) }; saveSettings(app.settings); };
}

// ---- Sandbox ---------------------------------------------------------------------------------------

let world = null;
function renderSandbox() {
  const { t } = app;
  const box = $('#sb-cities'); box.replaceChildren();
  for (const c of app.index?.cities || []) {
    const b = document.createElement('button');
    b.innerHTML = `<span>${esc(c.name)} <span class="note">${esc(c.area || '')}</span></span><span class="note">${c.stats?.pois || ''} ${esc(t('ui.places'))}</span>`;
    b.onclick = () => { app.briefBack = 'sandbox'; const fd = freeDay(c.id); if (fd.secs) briefRound(fd); else brief(fd); };
    box.append(b);
  }
  $('#sb-search').onsubmit = async (ev) => {
    ev.preventDefault();
    const q = $('#sb-q').value.trim(); if (!q) return;
    status(t('ui.searching'));
    try {
      const res = placesFrom(await overpass(placeSearchQuery(q), { retries: 2, wait: 3000 }));
      const list = $('#sb-results'); list.replaceChildren();
      for (const p of res.slice(0, 10)) { const b = document.createElement('button'); b.textContent = `${p.name} (${p.kind})`; b.onclick = () => importAt(p.lat, p.lon, p.name); list.append(b); }
      status(res.length ? '' : t('ui.nothing_found'));
    } catch (e) { status(`${t('ui.overpass_busy')} (${e.message})`); }
  };
  drawWorld();
}
const status = (s) => { $('#sb-status').textContent = s; };
function freeDay(cityId) {
  if (app.settings.mode !== 'realistic') return freeRound(cityId);
  const free = app.G.days.find((d) => d.id === 'free');
  const h = new Date().getHours();
  const start = (h >= 17 || h < 4 ? 19.5 : 12) * 3600;
  return { ...free, id: `free-${cityId}`, city: cityId, start, end: start + 1.5 * 3600, goals: free.goals, stars: free.stars };
}

async function drawWorld() {
  const c = $('#sb-map');
  if (!world) { world = { lon: 10, lat: 45, z: 1, rings: (await fetch('data/world/world-110m.json').then((r) => r.json())).rings }; wireWorld(c); }
  const dpr = devicePixelRatio || 1; c.width = c.clientWidth * dpr; c.height = c.clientHeight * dpr;
  const g = c.getContext('2d'); const W = c.width; const H = c.height;
  const k = W / 360 * world.z;
  const P = (lo, la) => [W / 2 + (lo - world.lon) * k, H / 2 - (la - world.lat) * k * 1.25];
  g.fillStyle = '#1d3340'; g.fillRect(0, 0, W, H);
  g.fillStyle = '#c9c0a8'; g.strokeStyle = '#8f8670'; g.lineWidth = 1;
  for (const r of world.rings) { g.beginPath(); for (let i = 0; i + 1 < r.length; i += 2) { const [x, y] = P(r[i], r[i + 1]); if (i) g.lineTo(x, y); else g.moveTo(x, y); } g.closePath(); g.fill(); g.stroke(); }
  for (const ci of app.index?.cities || []) { const [x, y] = P(ci.lon, ci.lat); g.fillStyle = '#18a999'; g.beginPath(); g.arc(x, y, 4 * dpr, 0, 7); g.fill(); }
  g.fillStyle = '#fff'; g.font = `${12 * dpr}px "Barlow Condensed", sans-serif`; g.fillText(app.t('ui.map_zoom', { z: Math.round(world.z) }), 8 * dpr, H - 8 * dpr);
}
function wireWorld(c) {
  let drag = null;
  c.onpointerdown = (e) => { drag = { x: e.clientX, y: e.clientY, lon: world.lon, lat: world.lat, moved: false }; };
  c.onpointermove = (e) => { if (!drag) return; const k = c.clientWidth / 360 * world.z; const dx = e.clientX - drag.x; const dy = e.clientY - drag.y; if (Math.hypot(dx, dy) > 4) drag.moved = true; world.lon = drag.lon - dx / k; world.lat = drag.lat + dy / (k * 1.25); drawWorld(); };
  c.onpointerup = (e) => {
    if (drag && !drag.moved) {
      const k = c.clientWidth / 360 * world.z; const r = c.getBoundingClientRect();
      const lon = world.lon + (e.clientX - r.left - c.clientWidth / 2) / k; const lat = world.lat - (e.clientY - r.top - c.clientHeight / 2) / (k * 1.25);
      if (world.z >= 256) importAt(lat, lon, `${lat.toFixed(4)}, ${lon.toFixed(4)}`);
      else { world.lon = lon; world.lat = lat; world.z = Math.min(256, world.z * 4); drawWorld(); }
    }
    drag = null;
  };
  c.onwheel = (e) => { e.preventDefault(); world.z = Math.max(1, Math.min(256, world.z * (e.deltaY < 0 ? 1.5 : 0.67))); drawWorld(); };
}

/** Imports a box around (lat, lon) from OpenStreetMap, live (at most 1.4 km across). */
async function importAt(lat, lon, name) {
  const { t } = app;
  const half = 650;
  status(t('ui.importing', { name }));
  try {
    const box = boxAround(lat, lon, half);
    const json = await overpass(cityQuery(box, { trees: false }), { retries: 3, wait: 4000, onRetry: (i) => status(t('ui.overpass_retry', { i })) });
    const b = buildCity(parseOsm(json), { id: 'sandbox', name, area: '', country: '', lang: app.lang, lat, lon, half, box, fountain: t('ui.fountain') });
    if (b.edges.length < 30 || b.pois.length < 4 || b.addrs.length < 10) { status(t('ui.too_little', { pois: b.pois.length, addrs: b.addrs.length })); return; }
    const city = loadCity(b);
    app.sandboxCity = { city, W: makeWorld(app.G, city), palette: {} };
    app.cities.delete('sandbox');
    status(t('ui.imported', { pois: b.pois.length, addrs: b.addrs.length, km: Math.round(city.E.reduce((s, e) => s + e.len, 0) / 100) / 10 }));
    app.ach.unlock('SANDBOX');
    app.briefBack = 'sandbox';
    const fd = freeDay('sandbox');
    if (fd.secs) briefRound(fd); else brief({ ...fd, id: 'free-sandbox' });
  } catch (e) { status(`${t('ui.overpass_busy')} (${e.message})`); }
}

boot().catch((e) => { console.error(e); document.body.insertAdjacentHTML('beforeend', `<pre style="color:#f88;padding:20px;white-space:pre-wrap">${esc(e.stack || e.message)}</pre>`); window.WavedashHook?.ready(); });
export { app, COLOURS };
