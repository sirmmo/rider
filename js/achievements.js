// Rider's achievements: what a rider's own shifts and arcade rounds earn. achievements.json (at the root) lists
// them; the openachievements library (vendor/openachievements) keeps the progress and reports it
// (to Wavedash, when the game runs there). This module only decides what to report, from what
// happens in a shift and at its end; the title screen's city, the simulator and the tests earn
// nothing.
const NY = 'new-york';

/** What a finished shift earns: { unlock: [ids], add: {stat: n}, set: {stat: v} }. */
export function earned(day, res, extra, city, career) {
  const out = { unlock: [], add: { shifts: 1, deliveries: res.deliveries, by_hand: extra?.S?.byHand || 0 }, set: { best_net: res.net } };
  out.unlock.push('PRIMO_TURNO');
  if (res.stars >= 3) out.unlock.push('TRE_STELLE');
  if (res.stars >= 3 && (day.rainAt || day.flags?.rain)) out.unlock.push('PIOGGIA');
  if (res.deliveries >= 10 && res.late === 0) out.unlock.push('PUNTUALE');
  if (res.rating >= 4.95) out.unlock.push('CINQUE_STELLE');
  if (city.id === NY && res.stars >= 1) out.unlock.push('NEW_YORK');
  if (extra?.S?.ctx?.net?.online) out.unlock.push('ONLINE');
  if (day.start >= 19.5 * 3600 && extra?.S?.kit?.gear?.has?.('lights')) out.unlock.push('NOTTURNO');
  if ((career?.cities || []).length >= 11) out.unlock.push('GIRO');
  if ((career?.byHand || 0) >= 10) out.unlock.push('ULTIMO_MIGLIO');
  return out;
}

/** What a finished arcade round earns (its own achievements; the shift's counters too). */
export function earnedRound(round, res, extra, city, career, out = {}) {
  const e = { unlock: ['PRIMO_TURNO'], add: { shifts: 1, deliveries: res.deliveries, by_hand: extra?.S?.byHand || 0, rounds: 1 }, set: { best_score: res.score || 0 } };
  if (out.stars >= 3) e.unlock.push('ROUND_3STELLE');
  if ((res.arcade?.best || 0) >= 6) e.unlock.push('COMBO_6');
  if (extra?.S?.ctx?.net?.online) e.unlock.push('ONLINE');
  if ((career?.byHand || 0) >= 10) e.unlock.push('ULTIMO_MIGLIO');
  if ((res.arcade?.style?.drift || 0) >= 10) e.unlock.push('DERAPATA');
  if ((res.arcade?.style?.slip || 0) >= 3) e.unlock.push('SCIA');
  if ((res.arcade?.style?.hop || 0) >= 5) e.unlock.push('SALTO');
  if ((res.score || 0) >= 5000) e.unlock.push('CINQUEMILA');
  const stars = Object.values(career?.arcade?.best || {}).reduce((s, b) => s + (b.stars || 0), 0);
  if (stars >= 30) e.unlock.push('TRENTA_STELLE');
  return e;
}

export function trackAchievements(sink, app) {
  const done = new Set();
  const report = (fn) => { const oa = sink(); if (!oa) return; try { fn(oa); } catch (e) { console.warn('achievements:', e); } };
  const unlock = (id) => { if (!id || done.has(id)) return; done.add(id); report((oa) => oa.unlock(id)); };
  return {
    unlock,
    started() { done.clear(); },
    bought(id) { if (id === 'ebike') unlock('EBIKE'); if (id === 'cargo') unlock('CARGO'); },
    roundEnded(round, res, extra, city, career, out) {
      const e = earnedRound(round, res, extra, city, career, out);
      for (const id of e.unlock) unlock(id);
      for (const [k, v] of Object.entries(e.add)) if (v) report((oa) => oa.add(k, v));
      for (const [k, v] of Object.entries(e.set)) report((oa) => oa.set(k, v));
      return e.unlock;
    },
    ended(day, res, extra, city, career) {
      const e = earned(day, res, extra, city, career);
      for (const id of e.unlock) unlock(id);
      for (const [k, v] of Object.entries(e.add)) if (v) report((oa) => oa.add(k, v));
      for (const [k, v] of Object.entries(e.set)) report((oa) => oa.set(k, v));
      void app;
      return e.unlock;
    },
  };
}
