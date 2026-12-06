// What the player has switched on: every new feature can be turned on or off on its own, in the
// settings screen, from three presets (Arcade, Relaxed, Realistic). Kept in this browser
// (localStorage, guarded). A round's start event records the rules it was played with (rulesOf),
// so a replay and every browser in a room play the same: in a room the host's rules are everyone's.
//
// A feature is `shared` when it changes the shared round (points, the board, events: it goes to the
// engine, OpenRider's arcade.js), `room` when everyone in a room must ride by it (the riding, the
// lights, the body: the host's choice in a room), or personal (the juice, the messages: each
// browser's own). `modes` says where it means something: an arcade round, the realistic shift, both.

const KEY = 'rider.settings.v1';

/** The features, in the settings screen's order: [key, group, modes, kind]. */
export const FEATURES = [
  ['combo', 'score', 'arcade', 'shared'],
  ['timeBonus', 'score', 'arcade', 'shared'],
  ['objectives', 'score', 'arcade', 'shared'],
  ['drift', 'skill', 'both', 'room'],
  ['hop', 'skill', 'both', 'room'],
  ['slipstream', 'skill', 'both', 'room'],
  ['perfectStop', 'skill', 'both', 'room'],
  ['quickLights', 'pace', 'both', 'room'],
  ['quickKitchens', 'pace', 'arcade', 'shared'],
  ['yellowGamble', 'pace', 'both', 'room'],
  ['relaxed', 'pace', 'arcade', 'shared'],
  ['simpleBody', 'body', 'both', 'room'],
  ['specials', 'world', 'arcade', 'shared'],
  ['streetEvents', 'world', 'arcade', 'shared'],
  ['quirky', 'world', 'both', 'personal'],
  ['algoJokes', 'world', 'both', 'personal'],
  ['shake', 'juice', 'both', 'personal'],
  ['flashes', 'juice', 'both', 'personal'],
  ['speedLines', 'juice', 'both', 'personal'],
  ['flyNumbers', 'juice', 'both', 'personal'],
  ['arcadeSounds', 'juice', 'both', 'personal'],
];
export const GROUPS = ['score', 'skill', 'pace', 'body', 'world', 'juice'];
const KEYS = FEATURES.map((f) => f[0]);

const all = (v) => Object.fromEntries(KEYS.map((k) => [k, v]));
/** The presets: Arcade (everything), Relaxed (no pressure, no gambles, a calmer screen), Realistic (today's shift, nothing new). */
export const PRESETS = {
  arcade: { mode: 'arcade', f: all(true) },
  relaxed: { mode: 'arcade', f: { ...all(true), relaxed: true, yellowGamble: false, shake: false, flashes: false, speedLines: false } },
  realistic: { mode: 'realistic', f: all(false) },
};
PRESETS.arcade.f.relaxed = false;

/** Screen shake and flashes follow the system's "reduce motion" unless the player chose. */
export const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

export function freshSettings() {
  const s = { v: 1, preset: 'arcade', mode: 'arcade', f: { ...PRESETS.arcade.f }, share: false, name: '', chose: {} };
  if (reducedMotion()) { s.f.shake = false; s.f.flashes = false; }
  return s;
}

export function loadSettings() {
  try {
    const s = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (s && s.v === 1) {
      const out = { ...freshSettings(), ...s, f: { ...freshSettings().f, ...s.f } };
      // Reduced motion wins over a preset, not over the player's own choice.
      if (reducedMotion()) for (const k of ['shake', 'flashes']) if (!out.chose?.[k]) out.f[k] = false;
      return out;
    }
  } catch { /* no storage */ }
  return freshSettings();
}
export function saveSettings(s) { try { localStorage.setItem(KEY, JSON.stringify(s)); return true; } catch { return false; } }

/** A preset applied: its mode and its features. */
export function applyPreset(s, name) {
  const p = PRESETS[name]; if (!p) return s;
  const out = { ...s, preset: name, mode: p.mode, f: { ...p.f }, chose: {} };
  if (reducedMotion()) { out.f.shake = false; out.f.flashes = false; }
  return out;
}
/** One feature switched: the preset becomes "custom" when it no longer matches one. */
export function toggle(s, key, on) {
  const out = { ...s, f: { ...s.f, [key]: !!on }, chose: { ...(s.chose || {}), [key]: true } };
  out.preset = Object.entries(PRESETS).find(([, p]) => p.mode === out.mode && KEYS.every((k) => !!p.f[k] === !!out.f[k]))?.[0] || 'custom';
  return out;
}
export const feature = (key) => FEATURES.find((f) => f[0] === key);
/** Does a feature mean something in this mode? */
export const applies = (key, mode) => { const f = feature(key); return !!f && (f[2] === 'both' || f[2] === mode); };

/**
 * The rules a round is played with, for its start event: the mode, the shared rules (the engine's
 * arcade.js reads them), the room-wide riding (`ride`), and the room's party rules. `room`: {
 * party ('race' | 'teams' | null), steal, relay, live }. A realistic shift's rules are
 * { mode: 'realistic', ride }: the engine ignores them, the shift is today's.
 */
export function rulesOf(s, room = null) {
  const f = s.f; const mode = s.mode === 'realistic' ? 'realistic' : 'arcade';
  const on = (k) => !!f[k] && applies(k, mode);
  const ride = { drift: on('drift'), hop: on('hop'), slipstream: on('slipstream'), perfectStop: on('perfectStop'), quickLights: on('quickLights'), yellowGamble: on('yellowGamble'), simpleBody: on('simpleBody') };
  if (mode === 'realistic') return { mode, ride };
  const party = room?.party === 'race' || room?.party === 'teams' ? room.party : null;
  return {
    mode, ride, objectives: on('objectives'),
    combo: on('combo'), timeBonus: on('timeBonus'), quickKitchens: on('quickKitchens'), specials: on('specials'), streetEvents: on('streetEvents'), relaxed: on('relaxed'),
    perfectStop: ride.perfectStop, skill: ride.drift || ride.hop || ride.slipstream,
    party, steal: !!(party && room?.steal), relay: party === 'teams' && !!room?.relay, teams: party === 'teams', live: !!(party && room?.live),
  };
}

/** The settings as one browser plays a round: its own personal features, the round's rules for the rest. */
export function effective(s, rules) {
  const f = { ...s.f };
  if (!rules) return f;
  const mode = rules.mode === 'realistic' ? 'realistic' : 'arcade';
  for (const [k, , , kind] of FEATURES) {
    if (!applies(k, mode)) { f[k] = false; continue; }
    if (kind === 'room') f[k] = !!rules.ride?.[k];
    if (kind === 'shared') f[k] = k === 'objectives' ? !!rules.objectives : !!rules[k];
  }
  return f;
}
