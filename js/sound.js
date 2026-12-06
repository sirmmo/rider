// Rider's sounds, all made here with the Web Audio API (original, no recordings): the app's
// chimes (a new order, accepted, ready, delivered with its coins, a no-show's falling notes),
// the bicycle's bell, a car's horn, a fall, the fountain, and the rain's hiss under everything
// when it rains. Nothing plays until the player has touched the page (browsers want that).
let ac = null; let master = null; let rainGain = null; let on = true;

function ctx() {
  if (ac) return ac;
  const AC = window.AudioContext || window.webkitAudioContext;
  if (!AC) return null;
  ac = new AC();
  master = ac.createGain(); master.gain.value = 0.55; master.connect(ac.destination);
  // The rain: filtered noise, its gain set by the weather.
  const len = ac.sampleRate * 2; const buf = ac.createBuffer(1, len, ac.sampleRate); const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  const src = ac.createBufferSource(); src.buffer = buf; src.loop = true;
  const f = ac.createBiquadFilter(); f.type = 'bandpass'; f.frequency.value = 2400; f.Q.value = 0.6;
  rainGain = ac.createGain(); rainGain.gain.value = 0;
  src.connect(f); f.connect(rainGain); rainGain.connect(master); src.start();
  return ac;
}

export function unlock() { const a = ctx(); if (a && a.state === 'suspended') a.resume(); }
export function setSound(x) { on = !!x; if (master) master.gain.value = on ? 0.55 : 0; }
export const soundOn = () => on;

function tone(freq, t0, dur, { type = 'sine', vol = 0.3, attack = 0.005, glide = null } = {}) {
  const a = ctx(); if (!a || !on) return;
  const o = a.createOscillator(); const g = a.createGain();
  o.type = type; o.frequency.setValueAtTime(freq, a.currentTime + t0);
  if (glide) o.frequency.exponentialRampToValueAtTime(glide, a.currentTime + t0 + dur);
  g.gain.setValueAtTime(0.0001, a.currentTime + t0);
  g.gain.exponentialRampToValueAtTime(vol, a.currentTime + t0 + attack);
  g.gain.exponentialRampToValueAtTime(0.0001, a.currentTime + t0 + dur);
  o.connect(g); g.connect(master); o.start(a.currentTime + t0); o.stop(a.currentTime + t0 + dur + 0.05);
}
function noise(t0, dur, vol = 0.2, freq = 800) {
  const a = ctx(); if (!a || !on) return;
  const len = Math.max(1, Math.round(a.sampleRate * dur)); const buf = a.createBuffer(1, len, a.sampleRate); const d = buf.getChannelData(0);
  for (let i = 0; i < len; i++) d[i] = (Math.random() * 2 - 1) * (1 - i / len);
  const s = a.createBufferSource(); s.buffer = buf; const f = a.createBiquadFilter(); f.type = 'lowpass'; f.frequency.value = freq;
  const g = a.createGain(); g.gain.value = vol; s.connect(f); f.connect(g); g.connect(master); s.start(a.currentTime + t0);
}

export const SOUNDS = {
  // "Nuovo ordine!": a bright rising pair, the app's signature.
  order: () => { tone(1318.5, 0, 0.22, { vol: 0.22 }); tone(1975.5, 0.11, 0.35, { vol: 0.2 }); },
  accept: () => { tone(880, 0, 0.08, { type: 'triangle', vol: 0.2 }); tone(1174.7, 0.06, 0.12, { type: 'triangle', vol: 0.18 }); },
  ready: () => { tone(1046.5, 0, 0.15, { vol: 0.18 }); tone(1318.5, 0.1, 0.15, { vol: 0.18 }); tone(1568, 0.2, 0.3, { vol: 0.18 }); },
  coins: () => { noise(0, 0.05, 0.25, 6000); tone(2093, 0.03, 0.18, { vol: 0.16 }); tone(2637, 0.1, 0.25, { vol: 0.14 }); tone(3136, 0.18, 0.3, { vol: 0.12 }); },
  noshow: () => { tone(523.3, 0, 0.25, { type: 'triangle', vol: 0.2 }); tone(466.2, 0.22, 0.25, { type: 'triangle', vol: 0.2 }); tone(392, 0.44, 0.5, { type: 'triangle', vol: 0.2, glide: 370 }); },
  bell: () => { tone(2489, 0, 0.5, { vol: 0.16 }); tone(3729, 0, 0.35, { vol: 0.06 }); tone(2489, 0.16, 0.5, { vol: 0.14 }); },
  honk: () => { tone(392, 0, 0.28, { type: 'square', vol: 0.08 }); tone(330, 0, 0.28, { type: 'square', vol: 0.06 }); },
  fall: () => { noise(0, 0.25, 0.45, 400); tone(120, 0, 0.3, { type: 'sine', vol: 0.3, glide: 60 }); },
  water: () => { for (let i = 0; i < 5; i++) tone(700 + i * 140, i * 0.05, 0.08, { vol: 0.08, glide: 1200 + i * 100 }); },
  warn: () => { tone(740, 0, 0.12, { type: 'square', vol: 0.07 }); tone(740, 0.16, 0.12, { type: 'square', vol: 0.07 }); },
  fine: () => { tone(330, 0, 0.18, { type: 'sawtooth', vol: 0.08 }); tone(247, 0.16, 0.35, { type: 'sawtooth', vol: 0.08 }); },
  eat: () => { for (let i = 0; i < 3; i++) noise(i * 0.12, 0.06, 0.15, 1500); },
  kind: () => { tone(784, 0, 0.2, { vol: 0.15 }); tone(988, 0.12, 0.2, { vol: 0.15 }); tone(1175, 0.24, 0.4, { vol: 0.15 }); },
};
export function play(name) { try { SOUNDS[name]?.(); } catch { /* no sound */ } }
export function setRain(x) { if (rainGain && ac) rainGain.gain.setTargetAtTime(on ? Math.min(0.18, x * 0.18) : 0, ac.currentTime, 0.5); }
