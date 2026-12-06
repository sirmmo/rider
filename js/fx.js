// The juice: what makes a delivery feel like one. Coins that pop from the door, numbers that fly
// up from where they were earned, a light shake of the screen, a flash, speed lines at the edges
// when the bicycle is flying, and big announcements (a streak, a combo lost, a special order).
// Drawn on the city's canvas after the city (no second canvas), from small pools, a few dozen
// things at most: cheap enough for a phone. Each piece can be switched off (settings.js); shake
// and flashes follow "reduce motion" by default.
const $ = (s) => document.querySelector(s);

export function createFx(view, opts = {}) {
  const font = opts.font || 'ui-sans-serif, sans-serif';
  const fx = { on: { shake: true, flashes: true, speedLines: true, flyNumbers: true }, parts: [], nums: [], trauma: 0, flashA: 0, flashC: '#fff', speed: 0, boost: 0, t: 0 };
  const MAXP = 60; const MAXN = 14;

  /** A number (or a word) flying up from a world point. */
  fx.pop = (x, y, text, color = '#ffd34d', big = false) => {
    if (!fx.on.flyNumbers) return;
    if (fx.nums.length >= MAXN) fx.nums.shift();
    // Several at once in the same place stack up instead of overlapping.
    const row = fx.nums.filter((n) => n.t < 0.6 && Math.abs(n.x - x) < 25 && Math.abs(n.y - y) < 25).length;
    fx.nums.push({ x, y, text: String(text), color, big, t: 0, life: big ? 1.6 : 1.1, row });
  };
  /** Coins bursting from a world point. */
  fx.coins = (x, y, n = 10, color = '#ffd34d') => {
    if (!fx.on.flyNumbers) return;
    for (let i = 0; i < n; i++) {
      if (fx.parts.length >= MAXP) fx.parts.shift();
      const a = Math.random() * Math.PI * 2; const s = 40 + Math.random() * 110;
      fx.parts.push({ x, y, sx: 0, sy: 0, vx: Math.cos(a) * s, vy: -Math.abs(Math.sin(a)) * s - 80, t: 0, life: 0.7 + Math.random() * 0.4, color, r: 3 + Math.random() * 2.5 });
    }
  };
  fx.shake = (k = 0.4) => { if (fx.on.shake) fx.trauma = Math.min(1, fx.trauma + k); };
  fx.flash = (color = '#fff', a = 0.35) => { if (fx.on.flashes) { fx.flashA = a; fx.flashC = color; } };
  /** A big announcement across the screen. */
  fx.banner = (text, cls = '') => {
    const el = $('#banner'); if (!el) return;
    el.className = 'banner'; void el.offsetWidth; el.textContent = text; el.className = `banner show ${cls}`;
    clearTimeout(fx.bannerT); fx.bannerT = setTimeout(() => { el.className = 'banner'; }, 1500);
  };
  /** The camera's shake this frame (CSS pixels). */
  fx.offset = () => {
    if (fx.trauma <= 0.001) return [0, 0];
    const k = fx.trauma * fx.trauma * 9;
    return [(Math.random() * 2 - 1) * k, (Math.random() * 2 - 1) * k];
  };

  /** Draws on the city's canvas (device pixels), after the city. speed 0..1: how fast the rider is going. */
  fx.draw = (dt, speed = 0, boosted = false) => {
    const c = view.canvas; const g = c.getContext('2d'); const d = view.dpr; const W = c.width; const H = c.height;
    fx.t += dt; fx.trauma = Math.max(0, fx.trauma - dt * 1.6);
    g.setTransform(1, 0, 0, 1, 0, 0);
    // Speed lines: streaks at the edges, more when faster or boosted.
    const s = fx.on.speedLines ? Math.max(0, (speed - 0.72) / 0.28) + (boosted ? 0.5 : 0) : 0;
    fx.speed += (s - fx.speed) * Math.min(1, dt * 6);
    if (fx.speed > 0.03) {
      const n = 22; const cx = W / 2; const cy = H / 2; const R = Math.hypot(cx, cy);
      g.strokeStyle = boosted ? `rgba(255,214,90,${0.45 * Math.min(1, fx.speed)})` : `rgba(255,255,255,${0.38 * Math.min(1, fx.speed)})`;
      g.lineWidth = 2 * d; g.beginPath();
      for (let i = 0; i < n; i++) {
        const a = i / n * Math.PI * 2 + Math.sin(i * 12.9898) * 0.2;
        const ph = (fx.t * (2.2 + (i % 5) * 0.4) + i * 0.37) % 1;
        const r0 = R * (0.62 + ph * 0.3); const r1 = r0 + R * (0.08 + 0.1 * Math.min(1, fx.speed));
        g.moveTo(cx + Math.cos(a) * r0, cy + Math.sin(a) * r0); g.lineTo(cx + Math.cos(a) * r1, cy + Math.sin(a) * r1);
      }
      g.stroke();
    }
    // Coins: a burst that falls, in screen space from where it began.
    for (let i = fx.parts.length - 1; i >= 0; i--) {
      const p = fx.parts[i]; p.t += dt;
      if (p.t >= p.life) { fx.parts.splice(i, 1); continue; }
      const [X0, Y0] = view.toScreen(p.x, p.y);
      p.sx += p.vx * dt; p.sy += p.vy * dt; p.vy += 320 * dt;
      const a = 1 - p.t / p.life;
      g.globalAlpha = a; g.fillStyle = p.color;
      g.beginPath(); g.ellipse(X0 + p.sx * d, Y0 + p.sy * d, p.r * d * Math.abs(Math.cos(p.t * 14)) + d, p.r * d, 0, 0, 7); g.fill();
    }
    g.globalAlpha = 1;
    // Flying numbers.
    g.textAlign = 'center'; g.textBaseline = 'middle';
    for (let i = fx.nums.length - 1; i >= 0; i--) {
      const n = fx.nums[i]; n.t += dt;
      if (n.t >= n.life) { fx.nums.splice(i, 1); continue; }
      const [X, Y] = view.toScreen(n.x, n.y);
      const k = n.t / n.life; const rise = (n.big ? 70 : 46) * d * (1 - (1 - k) ** 2);
      const sc = k < 0.15 ? 0.6 + k / 0.15 * 0.5 : 1.1 - Math.min(0.1, (k - 0.15));
      g.globalAlpha = k > 0.7 ? (1 - k) / 0.3 : 1;
      g.font = `800 ${Math.round((n.big ? 30 : 21) * sc * d)}px ${font}`;
      const yy = Y - 28 * d - rise - n.row * 28 * d;
      g.lineWidth = 4 * d; g.strokeStyle = 'rgba(20,20,25,0.85)'; g.strokeText(n.text, X, yy);
      g.fillStyle = n.color; g.fillText(n.text, X, yy);
    }
    g.globalAlpha = 1;
    if (fx.flashA > 0.01) { g.fillStyle = fx.flashC; g.globalAlpha = fx.flashA; g.fillRect(0, 0, W, H); g.globalAlpha = 1; fx.flashA *= Math.max(0, 1 - dt * 7); }
  };
  return fx;
}
