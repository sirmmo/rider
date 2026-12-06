// Rider: the page. The game folder (game/) on the OpenRider engine (vendor/openrider), the
// cities (cities/*.json, built from OpenStreetMap), the screens: the title (a real city alive
// behind the logo), the career, the day's shift, online rooms (js/online.js), the sandbox (any
// bundled city, or a new one imported from OpenStreetMap), the bicycle shop, the brief before a
// shift, the shift itself (js/play.js), the end of it.
import { loadGame } from '../vendor/openrider/src/game.js';
import { loadCity } from '../vendor/openrider/src/bundle.js';
import { makeWorld } from '../vendor/openrider/src/orders.js';
import { makeTexts } from '../vendor/openrider/src/i18n.js';
import { buildCity } from '../vendor/openrider/src/city.js';
import { overpass, cityQuery, placeSearchQuery, placesFrom, boxAround, parseOsm } from '../vendor/openrider/src/osm.js';
import { itemsOf, canBuy, buy, kitOf } from '../vendor/openrider/src/economy.js';
import { startShift, fmtMoney } from './play.js';
import { soloNet } from './net.js';
import { loadCareer, saveCareer, openLevels, levelStars, afterShift, dailyShift, today, COLOURS, speedOf, fmtSpeed } from './career.js';
import { unlock, setSound, play } from './sound.js';
import { trackAchievements } from './achievements.js';
import { initOnline } from './online.js';

const $ = (s) => document.querySelector(s);
const params = new URLSearchParams(location.search);
const app = {
  G: null, texts: null, t: Object.assign((k) => k, { has: () => false }), lang: 'it', ready: false, career: loadCareer(), index: null, bundles: new Map(), cities: new Map(), session: null, title: null, sandboxCity: null,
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
  if (c.shifts > 0 && next) { btn.hidden = false; btn.textContent = `${app.t('ui.continue')}: ${dayTitle(app.G.days.find((d) => d.id === next))}`; btn.onclick = () => brief(app.G.days.find((d) => d.id === next)); } else btn.hidden = true;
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
  $('#btn-daily').onclick = () => brief(dailyShift(app.G, app.career, today(), bundled()));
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
  $('#btn-quit').onclick = () => { if (app.session) { app.session.stop(); app.session.ctx.net.leave?.(); app.session = null; } $('#pause').hidden = true; show('title'); };
  $('#brief-back').onclick = () => show(app.briefBack || 'title');
  $('#btn-again').onclick = () => app.lastDay && brief(app.lastDay);
  $('#btn-end-career').onclick = () => { renderCareer(); show('career'); };
  $('#btn-end-shop').onclick = () => { app.shopBack = 'end'; renderShop(); show('shop'); };
}

export function dialog(html) { $('#dlg-body').innerHTML = html; $('#dlg').showModal(); }
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));
const hhmm = (s) => `${String(Math.floor(s / 3600) % 24).padStart(2, '0')}:${String(Math.floor(s / 60) % 60).padStart(2, '0')}`;
const cityName = (id) => (id === 'sandbox' ? app.sandboxCity?.city.name : cityInfo(id)?.name) || id;
export function dayTitle(d) { return d.daily ? `${app.t('ui.daily')} · ${cityName(d.city)}` : app.t.has(`day.${d.id}`) ? app.t(`day.${d.id}`) : `${cityName(d.city)} ${hhmm(d.start)}`; }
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

async function cityThumb(cv, id) {
  try {
    const { city, palette } = await cityById(id);
    const { createCityView } = await import('../vendor/openrider/src/render.js');
    const ov = createCityView(document.createElement('canvas'), city, { palette }).overview(360);
    cv.width = cv.clientWidth * devicePixelRatio || 360; cv.height = cv.clientHeight * devicePixelRatio || 120;
    const g = cv.getContext('2d'); const k = Math.max(cv.width / ov.canvas.width, cv.height / ov.canvas.height);
    g.drawImage(ov.canvas, (cv.width - ov.canvas.width * k) / 2, (cv.height - ov.canvas.height * k) / 2, ov.canvas.width * k, ov.canvas.height * k);
  } catch { /* no thumbnail */ }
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
      const stats = slot === 'bike' ? t('shop.bike_stats', { v: String(Math.round(it.vmax * 3.6 * 2) / 2).replace('.', app.lang === 'it' ? ',' : '.'), climb: it.climb <= 2 ? t('shop.climb_easy') : it.climb >= 7.5 ? t('shop.climb_hard') : t('shop.climb_ok'), cap: it.capacity ? `+${it.capacity}` : '–' })
        : slot === 'bag' ? t('shop.bag_stats', { cap: it.capacity, ins: it.insulated ? t('shop.insulated') : '' }) : it.consumable ? t('shop.stock', { n: c.stock?.[it.id] || 0 }) : '';
      d.innerHTML = `<h4><span>${esc(t(`item.${it.id}.name`))}</span><span class="price">${it.price ? money(it.price) : t('shop.free')}</span></h4><p>${esc(t(`item.${it.id}.desc`))}</p><div class="stats">${esc(stats)}</div>`;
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
  };
  app.session = startShift(ctx);
  app.ach.started(day, entry.city);
  return app.session;
}
app.playDay = playDay;

function endShift(day, res, extra, entry) {
  const { G, t } = app;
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

// ---- Sandbox ---------------------------------------------------------------------------------------

let world = null;
function renderSandbox() {
  const { t } = app;
  const box = $('#sb-cities'); box.replaceChildren();
  for (const c of app.index?.cities || []) {
    const b = document.createElement('button');
    b.innerHTML = `<span>${esc(c.name)} <span class="note">${esc(c.area || '')}</span></span><span class="note">${c.stats?.pois || ''} ${esc(t('ui.places'))}</span>`;
    b.onclick = () => { app.briefBack = 'sandbox'; brief(freeDay(c.id)); };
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
    brief({ ...freeDay('sandbox'), id: 'free-sandbox' });
  } catch (e) { status(`${t('ui.overpass_busy')} (${e.message})`); }
}

boot().catch((e) => { console.error(e); document.body.insertAdjacentHTML('beforeend', `<pre style="color:#f88;padding:20px;white-space:pre-wrap">${esc(e.stack || e.message)}</pre>`); window.WavedashHook?.ready(); });
export { app, COLOURS };
