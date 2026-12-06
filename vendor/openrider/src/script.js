// OpenRider's event scripts (`.rdr`), in the family of Lilienstern's .lil, OpenRogue's .rog and
// OpenSignalbox's .sbx (whose src/script.js this follows, sirmmo/opensignalbox, GPL-3.0-or-later):
// blocks from `event <name>` to `end`, one statement per line. GlassBox's own blocks (unitRule,
// mapRule, agentRule) may sit in the same files.
//
//   event dinner-rush
//       at 19:30                  # once, at that time of day (or `at +20`: 20 minutes into the shift)
//       every 15 jitter 5         # ...or every so many minutes
//       on deliver                # ...or on a hook (below)
//       after lunch-boost         # only once that event has fired
//       once                      # at most once a shift
//       if order.kind is pizza    # conditions (all must hold)
//       chance 0.3                # a draw, only when the conditions before it hold
//       do surge set 1.5          # effects, in order
//   end
//
// Hooks: start, step, order (a new order on the board), accept, pickup, deliver, late (a delivery
// after its time), noshow (nobody came to the door), leftover (a no-show's food eaten, shared or
// given), rain (the rain starts), end.
//
// Quantities: time (seconds after midnight; write 19:30), elapsed (minutes into the shift), hour,
// rain (0..1), open (orders on the board), riders, demand, surge, order.kind, order.km, order.late
// (minutes), order.q (quality), order.size, rider.deliveries, rider.rating, rider.earned,
// rider.kindness, ctx.<name>, var.<name>, day.<flag>. Comparisons: is, isNot, atLeast, atMost,
// greater, less.
//
// Effects: demand set|mul F, surge set N (extra pay per delivery), rain set F [for N] (minutes),
// noshow set P (the no-show chance), message <key> [arg], bonus add N <reason> (to the rider of the
// event, or every rider), rating add N, var <name> set|add N, spawn <kind> [N] (orders now), end.
import { tokenize, splitBlocks, parseNumber } from './glassbox.js';

export class ScriptError extends Error {}
export const HOOKS = ['start', 'step', 'order', 'accept', 'pickup', 'deliver', 'late', 'noshow', 'leftover', 'rain', 'end'];
export const CMPS = ['is', 'isNot', 'atLeast', 'atMost', 'greater', 'less'];
export const EFFECTS = ['demand', 'surge', 'rain', 'noshow', 'message', 'bonus', 'rating', 'var', 'spawn', 'end'];

const timeOf = (w) => {
  const m = /^(\d{1,2}):(\d\d)$/.exec(w);
  return m ? Number(m[1]) * 3600 + Number(m[2]) * 60 : null;
};
const val = (w) => {
  if (w === undefined) return undefined;
  const t = timeOf(w);
  if (t !== null) return t;
  const n = parseNumber(w);
  return n !== null && Number.isFinite(n) ? n : w;
};

/** Compiles the events of a script file. */
export function compileScript(file, text) {
  const out = [];
  for (const b of splitBlocks(file, tokenize(text), ['event', 'rule', 'unitRule', 'mapRule', 'agentRule', 'zoneRule'])) {
    if (b.kind !== 'event') continue;
    const ev = { name: b.name, file, line: b.no, on: null, every: 0, jitter: 0, at: null, atRel: false, after: null, once: false, steps: [] };
    for (const l of b.lines) {
      const w = l.words;
      const err = (m) => new ScriptError(`${file}:${l.no}: event ${b.name}: ${m}`);
      switch (w[0]) {
        case 'on':
          if (!HOOKS.includes(w[1])) throw err(`unknown hook ${JSON.stringify(w[1])} (hooks: ${HOOKS.join(', ')})`);
          ev.on = w[1]; break;
        case 'every': {
          const n = parseNumber(w[1]);
          if (!(n > 0)) throw err('every needs minutes above 0');
          ev.every = n * 60; ev.on = ev.on || 'clock';
          if (w[2] === 'jitter') ev.jitter = (parseNumber(w[3]) || 0) * 60;
          break;
        }
        case 'at': {
          if (!w[1]) throw err('at needs a time');
          if (w[1].startsWith('+')) { ev.at = (parseNumber(w[1].slice(1)) || 0) * 60; ev.atRel = true; } else {
            const t = timeOf(w[1]);
            if (t === null) throw err(`at needs a time like 19:30 or +20, found ${JSON.stringify(w[1])}`);
            ev.at = t;
          }
          ev.on = ev.on || 'clock'; ev.once = true; break;
        }
        case 'after': ev.after = w[1]; break;
        case 'once': ev.once = true; break;
        case 'if': ev.steps.push({ t: 'if', c: conds(w.slice(1), err) }); break;
        case 'chance': { const p = parseNumber(w[1]); if (p === null) throw err('chance needs a number'); ev.steps.push({ t: 'chance', p }); break; }
        case 'do': ev.steps.push({ t: 'do', e: effect(w.slice(1), err) }); break;
        default: throw err(`unknown statement ${JSON.stringify(w.join(' '))}`);
      }
    }
    ev.on = ev.on || 'step';
    out.push(ev);
  }
  return out;
}

function conds(words, err) {
  const out = [];
  let cur = [];
  for (const w of [...words, 'and']) {
    if (w === 'and') {
      if (cur.length !== 3) throw err(`a condition is <quantity> <comparison> <value>, found ${JSON.stringify(cur.join(' '))}`);
      if (!CMPS.includes(cur[1])) throw err(`unknown comparison ${JSON.stringify(cur[1])} (${CMPS.join(', ')})`);
      out.push({ q: cur[0], cmp: cur[1], v: val(cur[2]) });
      cur = [];
    } else cur.push(w);
  }
  return out;
}

function effect(w, err) {
  if (!EFFECTS.includes(w[0])) throw err(`unknown effect ${JSON.stringify(w[0])} (${EFFECTS.join(', ')})`);
  const num = (x, what) => { const n = parseNumber(x); if (n === null) throw err(what); return n; };
  const opt = (k) => { const i = w.indexOf(k); return i >= 0 ? w[i + 1] : undefined; };
  switch (w[0]) {
    case 'demand': if (!['set', 'mul'].includes(w[1])) throw err('demand set|mul <factor>'); return { t: 'demand', op: w[1], f: num(w[2], 'demand set|mul <factor>') };
    case 'surge': if (w[1] !== 'set') throw err('surge set <amount>'); return { t: 'surge', n: num(w[2], 'surge set <amount>') };
    case 'rain': if (w[1] !== 'set') throw err('rain set <0..1> [for <minutes>]'); return { t: 'rain', f: num(w[2], 'rain set <0..1>'), mins: opt('for') ? num(opt('for'), 'for <minutes>') : null };
    case 'noshow': if (w[1] !== 'set') throw err('noshow set <chance>'); return { t: 'noshow', p: num(w[2], 'noshow set <chance>') };
    case 'message': if (!w[1]) throw err('message <key> [arg]'); return { t: 'message', key: w[1], arg: w[2] };
    case 'bonus': if (w[1] !== 'add') throw err('bonus add <amount> <reason>'); return { t: 'bonus', n: num(w[2], 'bonus add <amount> <reason>'), why: w[3] || 'bonus' };
    case 'rating': if (w[1] !== 'add') throw err('rating add <points>'); return { t: 'rating', n: num(w[2], 'rating add <points>') };
    case 'var': if (!w[1] || !['set', 'add'].includes(w[2])) throw err('var <name> set|add <number>'); return { t: 'var', name: w[1], op: w[2], n: num(w[3], 'var <name> set|add <number>') };
    case 'spawn': if (!w[1]) throw err('spawn <kind> [count]'); return { t: 'spawn', kind: w[1], n: w[2] ? num(w[2], 'spawn <kind> [count]') : 1 };
    case 'end': return { t: 'end' };
    default: throw err('?');
  }
}
