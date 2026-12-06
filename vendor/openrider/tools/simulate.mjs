// The simulator: computer riders work whole shifts, many times, and it reports what a rider
// earns. The engine's bots (bots.js) stand in for riders: one "measured" bot rides at each
// bicycle's speed (--speeds, map metres a second; e.g. a creaky city bike's 8.5 times
// bots.speed), among the usual computer riders. For each city and speed: net earnings per hour,
// deliveries per hour, minutes from accepting an order to delivering it, the share of no-shows,
// and how much of the board went untaken.
//
//   node tools/simulate.mjs <game folder> --city <bundle.json> [--city ...] [--days id,id]
//        [--runs 5] [--bots 4] [--speeds 7,8.2,9.6] [--set name=value] [--json]
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import { loadGame } from '../src/game.js';
import { loadCity } from '../src/bundle.js';
import { makeWorld } from '../src/orders.js';
import { newShift, step, results } from '../src/shift.js';
import { money } from '../src/economy.js';

const args = process.argv.slice(2);
const dir = args.find((a) => !a.startsWith('--') && !args[args.indexOf(a) - 1]?.startsWith('--')) || 'examples/town';
const opt = (k, d) => { const i = args.indexOf(`--${k}`); return i >= 0 ? args[i + 1] : d; };
const many = (k) => args.flatMap((a, i) => (a === `--${k}` ? [args[i + 1]] : []));
const params = Object.fromEntries(many('set').map((s) => s.split('=')));
const G = await loadGame((n) => readFile(join(dir, n), 'utf8'), { params });
const runs = Number(opt('runs', 5)); const others = Number(opt('bots', 4));
const speeds = String(opt('speeds', '7,8.2,9.6')).split(',').map(Number);
const cities = many('city');
if (!cities.length) { console.error('usage: simulate.mjs <game> --city <bundle.json> ...'); process.exit(2); }
const rows = [];
for (const file of cities) {
  const city = loadCity(JSON.parse(await readFile(file, 'utf8')));
  const W = makeWorld(G, city);
  const wanted = opt('days', null)?.split(',');
  let days = G.days.filter((d) => (wanted ? wanted.includes(d.id) : d.city === city.id));
  if (!days.length) days = [{ ...(G.days.find((d) => d.id === 'free' || d.id === 'lunch') || G.days[0]), city: city.id }];
  for (const speed of speeds) {
    const acc = { hours: 0, net: 0, deliveries: 0, mins: [], noShows: 0, orders: 0, gone: 0, late: 0, stars: [0, 0, 0, 0] };
    for (const day of days) for (let run = 0; run < runs; run++) {
      const n = others + 1;
      const st = newShift(W, { seed: `sim${run}`, day, bots: n, botSpeeds: [speed] });
      while (!st.over) step(W, st);
      const me = st.riders.find((r) => r.seat === 100);
      const res = results(W, st, 100, day);
      acc.hours += (day.end - day.start) / 3600;
      acc.net += money(me).net; acc.deliveries += me.deliveries; acc.noShows += me.noShows; acc.late += me.late;
      acc.stars[res.stars]++;
      for (const o of st.orders) {
        acc.orders++; if (o.status === 'gone') acc.gone++;
        if (o.rider === 100 && o.done) acc.mins.push((o.done - o.accepted) / 60);
      }
    }
    const med = (a) => (a.length ? a.sort((x, y) => x - y)[Math.floor(a.length / 2)] : 0);
    rows.push({
      city: city.id, speed, shifts: days.length * runs, netPerHour: +(acc.net / acc.hours).toFixed(2), deliveriesPerHour: +(acc.deliveries / acc.hours).toFixed(2),
      medianMinutes: +med(acc.mins).toFixed(1), lateShare: +(acc.late / Math.max(1, acc.deliveries)).toFixed(3), noShowShare: +(acc.noShows / Math.max(1, acc.deliveries + acc.noShows)).toFixed(3),
      ordersPerHour: +(acc.orders / acc.hours).toFixed(1), untaken: +(acc.gone / Math.max(1, acc.orders)).toFixed(2), stars: acc.stars.join('/'),
    });
  }
}
if (args.includes('--json')) console.log(JSON.stringify(rows, null, 1));
else {
  const cols = Object.keys(rows[0]);
  console.log(cols.join('\t'));
  for (const r of rows) console.log(cols.map((c) => r[c]).join('\t'));
}
