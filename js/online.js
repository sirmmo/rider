// Online: riders sharing a city, through a realtime room on Lilienstern's server (js/realtime.js,
// copied from Lilienstern's web/realtime/). Someone opens a room (a city, a shift, how many
// computer riders, the game speed: in the room's settings, shown in the lobby, then in the start
// event every browser's clock follows) and gets a code and a link; friends join with either; everyone picks a name
// and a helmet colour; the host starts the shift. From then on each browser rides its own rider
// and publishes where it is several times a second (the others see it, smoothed); the order board
// is the same everywhere (the same seed, the same clock, the same ordered events); an order goes
// to whoever claims it first (the server arbitrates); pickups, deliveries, shared meals and money
// go through the room's ordered events, so every browser agrees on everyone's earnings.
import { Realtime } from './realtime.js';
import { onlineNet, serverUrl } from './net.js';
import { COLOURS, saveCareer } from './career.js';
import { gameSpeed } from '../vendor/openrider/src/timeline.js';

const $ = (s) => document.querySelector(s);
const GAME = 'rider';
const esc = (s) => String(s ?? '').replace(/[&<>"]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[c]));

function token() {
  try {
    let tk = sessionStorage.getItem('rider.token');
    if (!tk) { tk = Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join(''); sessionStorage.setItem('rider.token', tk); }
    return tk;
  } catch { return Array.from(crypto.getRandomValues(new Uint8Array(12)), (b) => b.toString(16).padStart(2, '0')).join(''); }
}

export function initOnline(app) {
  const O = { rt: null, net: null, started: false };
  app.online = O;
  const t = (...a) => app.t(...a);
  const c = () => app.career;
  const status = (s) => { $('#on-status').textContent = s; };

  O.open = () => {
    const { G } = app;
    $('#on-name').value = c().name || '';
    $('#on-name').oninput = () => { c().name = $('#on-name').value.trim().slice(0, 20); saveCareer(c()); if (O.rt) O.rt.rename(c().name || t('ui.you'), c().color); };
    const hb = $('#on-helmets'); hb.replaceChildren();
    for (const col of COLOURS) {
      const b = document.createElement('button'); b.style.background = col; b.className = col === c().color ? 'on' : ''; b.setAttribute('aria-label', col);
      b.onclick = () => { c().color = col; saveCareer(c()); for (const x of hb.children) x.classList.toggle('on', x === b); if (O.rt) O.rt.rename(c().name || t('ui.you'), col); };
      hb.append(b);
    }
    const cities = (app.index?.cities || []);
    $('#on-city').innerHTML = cities.map((x) => `<option value="${esc(x.id)}">${esc(x.name)}</option>`).join('');
    const fillDays = () => {
      const city = $('#on-city').value;
      const days = G.days.filter((d) => d.city === city);
      $('#on-day').innerHTML = [...days.map((d) => `<option value="${esc(d.id)}">${esc(app.dayTitle(d))}</option>`), `<option value="free-lunch">${esc(t('ui.free_lunch'))}</option>`, `<option value="free-dinner">${esc(t('ui.free_dinner'))}</option>`].join('');
    };
    $('#on-city').onchange = fillDays; fillDays();
    O.speed = app.speedPicker($('#on-speed'));
    $('#on-start').hidden = !!O.rt; $('#on-lobby').hidden = !O.rt;
    $('#on-create').onclick = create;
    $('#on-join').onsubmit = (ev) => { ev.preventDefault(); O.join($('#on-code').value); };
    $('#online-back').onclick = () => { leave(); app.show('title'); };
  };

  function rtNew(meta = null) {
    O.events = [];
    const rt = new Realtime(serverUrl(), { game: GAME, token: token(), name: c().name || t('ui.you'), color: c().color, rate: 8, keep: 20000, cap: 12, ...(meta ? { meta } : {}) });
    rt.on('presence', () => lobby());
    rt.on('host', () => lobby());
    rt.on('lost', () => status(t('ui.line_lost')));
    rt.on('back', () => status(''));
    rt.on('error', (e) => status(`${t('ui.server_says')} ${e.msg || e.code || ''}`));
    rt.on('event', (e) => {
      O.events.push(e);
      if (e.type === 'start' && !O.started) { O.started = true; begin(e, false); }
      if (e.type === 'join' || e.type === 'leave' || e.type === 'meta') lobby();
    });
    return rt;
  }

  async function create() {
    status(t('ui.connecting'));
    const dayId = $('#on-day').value; const city = $('#on-city').value;
    try {
      O.rt = rtNew({ city, day: dayId, bots: Number($('#on-bots').value), speed: O.speed ? O.speed() : 1, seed: Math.random().toString(36).slice(2, 10), v: app.G.version });
      await O.rt.join('');
    } catch (e) { status(`${t('ui.no_server')} (${e.code || e.message})`); O.rt = null; return; }
    afterJoin();
  }

  O.join = async (code) => {
    code = String(code || '').toUpperCase().replace(/[^A-Z0-9]/g, '').slice(0, 8);
    if (!code) return;
    status(t('ui.connecting'));
    try { O.rt = rtNew(); await O.rt.join(code); } catch (e) { status(`${t('ui.no_room')} (${e.code || e.message})`); O.rt = null; return; }
    afterJoin();
  };

  function afterJoin() {
    status('');
    $('#on-start').hidden = true; $('#on-lobby').hidden = false;
    const u = new URL(location.href); u.search = `?join=${O.rt.room}`; if (new URLSearchParams(location.search).get('server')) u.searchParams.set('server', serverUrl());
    $('#on-roomcode').textContent = O.rt.room;
    $('#on-link').textContent = u.href; $('#on-link').href = u.href;
    $('#on-copy').onclick = () => navigator.clipboard?.writeText(u.href).then(() => status(t('ui.copied')), () => {});
    $('#on-begin').onclick = start;
    // Load the city while waiting.
    const m = O.rt.meta || {};
    if (m.city) app.cityById(m.city).catch(() => status(t('ui.no_data')));
    lobby();
  }

  function dayOf(meta) {
    const { G } = app;
    const d = G.days.find((x) => x.id === meta.day);
    if (d) return d;
    const free = G.days.find((x) => x.id === 'free');
    const start = (meta.day === 'free-dinner' ? 19.5 : 12) * 3600;
    return { ...free, id: meta.day, city: meta.city, start, end: start + 1.5 * 3600 };
  }

  function lobby() {
    const rt = O.rt; if (!rt || O.started) return;
    const m = rt.meta || {};
    const day = dayOf(m);
    $('#on-what').textContent = `${app.dayTitle(day)} · ${t('ui.bots')}: ${m.bots ?? 0} · ${t('ui.speed')}: ${app.fmtSpeed(gameSpeed(m.speed))}`;
    const list = $('#on-peers'); list.replaceChildren();
    for (const p of rt.peers.values()) {
      if (!p.on) continue;
      const li = document.createElement('li');
      li.innerHTML = `<i style="background:${esc(p.color)}"></i> ${esc(p.name || '?')} ${p.id === rt.host ? `<span class="note">(${esc(t('ui.host'))})</span>` : ''} ${p.id === rt.you ? `<span class="note">(${esc(t('ui.you'))})</span>` : ''}`;
      list.append(li);
    }
    const host = rt.you === rt.host;
    $('#on-begin').hidden = !host; $('#on-wait').hidden = host;
  }

  function start() {
    const rt = O.rt; const m = rt.meta || {};
    const day = dayOf(m);
    rt.send('start', { seed: m.seed, day: day.id, bots: m.bots ?? 0, date: day.date, city: m.city, start: day.start, end: day.end, speed: gameSpeed(m.speed) });
  }

  async function begin(e, joinedLate) {
    const rt = O.rt; const m = rt.meta || {};
    const day = dayOf({ ...m, day: e.data.day, city: e.data.city });
    if (e.data.start !== undefined) { day.start = e.data.start; day.end = e.data.end; }
    O.net = onlineNet(rt, O.events);
    // The shift's own events (start included) reach the timeline through net.onEvent; my rider
    // joins it with a `rider` event, unless it already did (a reload: the room remembers).
    const already = O.events.some((x) => x.type === 'rider' && x.from === rt.you);
    const s = await app.playDay(day, { net: O.net, joined: true, bots: e.data.bots, speed: gameSpeed(e.data.speed) });
    if (!already) rt.send('rider', { name: c().name || t('ui.you'), color: c().color, rating: c().rating, stima: c().stima });
    void joinedLate; void s;
  }

  function leave() { if (O.rt && !O.started) { O.rt.leave(); O.rt = null; } }
  return O;
}
