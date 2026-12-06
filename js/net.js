// How a shift talks to the others: one interface for solo play (a local room: OpenRider's
// localRoom, the computer riders inside the shared state) and online play (a realtime room on
// Lilienstern's server, js/realtime.js). The shift (js/play.js) never knows which:
//
//   net.you                 this person's seat (the room's peer id; 1 solo)
//   net.now()               the room's clock (ms)
//   net.onEvent(fn)         every ordered event, in order
//   net.send(type, data)    an ordered event (pickup, deliver, leftover, spend, rider...)
//   net.claim(res)          first come wins: Promise<{ ok, owner }>
//   net.publish(state)      this rider's position, for the others (online)
//   net.subscribe(circle)   only the others near here (online)
//   net.others()            the other people's riders, interpolated: [{ id, name, color, x, y, h, v, f }]
//   net.pause(on)           solo only: the clock stops
import { localRoom } from '../vendor/openrider/src/timeline.js';

export const SERVER = 'wss://lilienstern.fantasymaps.org/rt';
/** The realtime server: `?server=` on the page's address (for tests), or Lilienstern's. */
export const serverUrl = () => new URLSearchParams(location.search).get('server') || SERVER;

export function soloNet() {
  const room = localRoom({ now: () => performance.now() });
  return {
    online: false, you: 1, room,
    now: () => room.now(), start: () => room.start(), pause: (p) => room.pause(p), get paused() { return room.paused; },
    onEvent: (fn) => room.on(fn),
    send: (type, data) => room.send(type, data),
    claim: async (res) => room.claim(res),
    publish() {}, subscribe() {}, others: () => [], leave() {},
  };
}

/** An online room as a net. `past`: the events heard before the shift began (they are replayed to it first). */
export function onlineNet(rt, past = []) {
  const fns = [];
  const backlog = [...past];
  const seen = new Set(past.map((e) => e.seq));
  rt.on('event', (e) => { if (seen.has(e.seq)) return; seen.add(e.seq); if (fns.length) for (const f of fns) f(e); else backlog.push(e); });
  return {
    online: true, rt, get you() { return rt.you; },
    now: () => rt.now(), start() {}, pause() {}, paused: false,
    onEvent: (fn) => { fns.push(fn); while (backlog.length) fn(backlog.shift()); },
    send: (type, data) => rt.send(type, data),
    claim: (res) => rt.claim(res),
    publish: (s) => rt.publish(s),
    subscribe: (c) => rt.subscribe(c),
    others() {
      const out = [];
      const t = rt.now() - 120;
      for (const p of rt.peers.values()) {
        if (p.id === rt.you || !p.on || !p.s) continue;
        const s = rt.sample(p.id, t) || p.s;
        if (s && Number.isFinite(s.x)) out.push({ id: p.id, name: p.name, color: p.color, ...s });
      }
      return out;
    },
    leave: () => rt.leave(),
  };
}
