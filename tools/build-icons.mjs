// Builds the app's icons (icons/*.png) and the achievements' icons (icons/achievements/*.png,
// 256 x 256), drawn in code (the drawing helpers follow Dirigente Movimento's tools/build-icons.mjs):
// the app a teal tile with a bicycle carrying a delivery box; each achievement a round badge.
//   node tools/build-icons.mjs
import { mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { write, blank } from './lib/png.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const hex = (h) => [parseInt(h.slice(1, 3), 16), parseInt(h.slice(3, 5), 16), parseInt(h.slice(5, 7), 16), 255];
const set = (img, x, y, c) => { if (x >= 0 && y >= 0 && x < img.width && y < img.height) img.data.set(c, (y * img.width + x) * 4); };
function rect(img, x, y, w, h, col) { const c = hex(col); for (let j = Math.round(y); j < Math.round(y + h); j++) for (let i = Math.round(x); i < Math.round(x + w); i++) set(img, i, j, c); }
function disc(img, cx, cy, r, col) { const c = hex(col); for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) if ((x + 0.5 - cx) ** 2 + (y + 0.5 - cy) ** 2 <= r * r) set(img, x, y, c); }
function ring(img, cx, cy, r, w, col) { const c = hex(col); for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) { const d = Math.hypot(x + 0.5 - cx, y + 0.5 - cy); if (d <= r && d >= r - w) set(img, x, y, c); } }
function line(img, x0, y0, x1, y1, w, col) {
  const c = hex(col); const n = Math.ceil(Math.hypot(x1 - x0, y1 - y0));
  for (let i = 0; i <= n; i++) { const x = x0 + (x1 - x0) * i / n; const y = y0 + (y1 - y0) * i / n; for (let dy = -w / 2; dy < w / 2; dy++) for (let dx = -w / 2; dx < w / 2; dx++) set(img, Math.round(x + dx), Math.round(y + dy), c); }
}
function set2(img, x, y, w, col) { rect(img, x - w / 2, y - w / 2, w, w, col); }
function star(img, cx, cy, r, col) {
  const c = hex(col); const pts = [];
  for (let k = 0; k < 10; k++) { const a = -Math.PI / 2 + k * Math.PI / 5; const rr = k % 2 ? r * 0.45 : r; pts.push([cx + Math.cos(a) * rr, cy + Math.sin(a) * rr]); }
  for (let y = Math.floor(cy - r); y <= cy + r; y++) for (let x = Math.floor(cx - r); x <= cx + r; x++) {
    let inside = false;
    for (let i = 0, j = pts.length - 1; i < pts.length; j = i++) { const [xi, yi] = pts[i]; const [xj, yj] = pts[j]; if ((yi > y) !== (yj > y) && x < ((xj - xi) * (y - yi)) / (yj - yi) + xi) inside = !inside; }
    if (inside) set(img, x, y, c);
  }
}


// A bicycle seen from the side, with a box on the rack: in a box of side n at (x, y).
function bike(img, x, y, n, col = '#ffffff', box = '#ffc845') {
  const s = n / 64;
  ring(img, x + 16 * s, y + 42 * s, 11 * s, 3.4 * s, col);
  ring(img, x + 48 * s, y + 42 * s, 11 * s, 3.4 * s, col);
  line(img, x + 16 * s, y + 42 * s, x + 28 * s, y + 26 * s, 3.4 * s, col);
  line(img, x + 28 * s, y + 26 * s, x + 44 * s, y + 26 * s, 3.4 * s, col);
  line(img, x + 44 * s, y + 26 * s, x + 48 * s, y + 42 * s, 3.4 * s, col);
  line(img, x + 28 * s, y + 26 * s, x + 32 * s, y + 42 * s, 3.4 * s, col);
  line(img, x + 32 * s, y + 42 * s, x + 16 * s, y + 42 * s, 3.4 * s, col);
  line(img, x + 44 * s, y + 26 * s, x + 42 * s, y + 18 * s, 3.4 * s, col);
  line(img, x + 38 * s, y + 18 * s, x + 47 * s, y + 18 * s, 3.4 * s, col);
  rect(img, x + 6 * s, y + 6 * s, 22 * s, 17 * s, box);
  rect(img, x + 6 * s, y + 13 * s, 22 * s, 2.4 * s, '#11181c');
}
function appIcon(n, pad = 0) {
  const img = blank(n, n);
  rect(img, 0, 0, n, n, '#18a999');
  const p = pad + n * 0.08; bike(img, p, p, n - 2 * p);
  return img;
}
const W = '#ffffff'; const Y = '#ffc845';
const BADGES = {
  'prima-consegna': ['#18a999', (i) => { rect(i, 84, 92, 88, 72, Y); rect(i, 84, 118, 88, 8, '#11181c'); line(i, 104, 72, 152, 72, 10, W); }],
  'primo-turno': ['#2f7bd6', (i) => bike(i, 56, 64, 144)],
  'tre-stelle': ['#e99a12', (i) => { star(i, 78, 136, 30, '#fff3c4'); star(i, 128, 104, 38, '#fff3c4'); star(i, 178, 136, 30, '#fff3c4'); }],
  'no-show': ['#5a6b74', (i) => { rect(i, 88, 64, 80, 128, '#d8e0e4'); disc(i, 150, 130, 8, '#5a6b74'); for (const k of [0, 1, 2]) disc(i, 108 + k * 0, 84 + k * 20, 6, '#ff6b4a'); }],
  mangiato: ['#c0392b', (i) => { disc(i, 128, 128, 60, '#f6d7a7'); for (const [x, y] of [[108, 110], [146, 118], [124, 150], [150, 152]]) disc(i, x, y, 10, '#c0392b'); }],
  condiviso: ['#2aa36b', (i) => { disc(i, 128, 128, 58, '#f6d7a7'); line(i, 70, 128, 186, 128, 8, '#2aa36b'); }],
  gentilezza: ['#d6609f', (i) => { disc(i, 108, 112, 26, W); disc(i, 148, 112, 26, W); for (let y = 112; y < 176; y++) { const w = (176 - y) * 0.85; rect(i, 128 - w, y, 2 * w, 1, W); } }],
  portici: ['#b96845', (i) => { for (const x of [64, 112, 160]) { rect(i, x, 110, 14, 80, '#f0dfc8'); } for (const x of [71, 119]) ring(i, x + 24, 110, 24, 8, '#f0dfc8'); rect(i, 56, 70, 144, 24, '#f0dfc8'); for (let k = 0; k < 6; k++) line(i, 70 + k * 22, 40, 62 + k * 22, 62, 4, '#9fd0ef'); }],
  nasone: ['#2b5d8a', (i) => { rect(i, 100, 80, 56, 110, '#3e4a52'); disc(i, 128, 80, 28, '#3e4a52'); line(i, 156, 120, 186, 110, 10, '#3e4a52'); line(i, 186, 116, 186, 176, 5, '#9fd0ef'); }],
  vedovella: ['#1f6f4a', (i) => { rect(i, 104, 70, 48, 120, '#2a7a52'); disc(i, 128, 70, 24, '#2a7a52'); line(i, 152, 112, 178, 112, 8, '#c9b98a'); line(i, 178, 118, 178, 176, 5, '#9fd0ef'); }],
  wallace: ['#25553b', (i) => { rect(i, 96, 150, 64, 30, '#2e6b4a'); for (const x of [104, 124, 144]) rect(i, x, 96, 10, 54, '#2e6b4a'); disc(i, 128, 86, 34, '#2e6b4a'); line(i, 128, 120, 128, 150, 4, '#9fd0ef'); }],
  salita: ['#7a5a1a', (i) => { for (let x = 50; x < 206; x++) rect(i, x, 196 - (x - 50) * 0.7, 1, (x - 50) * 0.7, '#c9b98a'); bike(i, 80, 70, 70, W, Y); }],
  ebike: ['#2f6f9a', (i) => { line(i, 140, 50, 104, 132, 16, Y); line(i, 104, 132, 150, 124, 16, Y); line(i, 150, 124, 116, 206, 16, Y); }],
  cargo: ['#6b5a45', (i) => { bike(i, 70, 70, 120, W, '#d9c9a8'); rect(i, 60, 140, 56, 40, '#d9c9a8'); }],
  pioggia: ['#3a5f8a', (i) => { disc(i, 128, 96, 40, '#d8e0e4'); disc(i, 96, 108, 28, '#d8e0e4'); disc(i, 160, 108, 28, '#d8e0e4'); for (const x of [90, 120, 150, 180]) line(i, x, 144, x - 10, 180, 6, '#9fd0ef'); }],
  notturno: ['#1d2f5a', (i) => { disc(i, 150, 100, 40, '#ffe6a0'); disc(i, 170, 88, 36, '#1d2f5a'); bike(i, 60, 110, 90, W, Y); }],
  puntuale: ['#1f7a63', (i) => { ring(i, 128, 128, 66, 12, W); line(i, 128, 128, 128, 82, 10, W); line(i, 128, 128, 162, 128, 10, Y); disc(i, 128, 128, 10, W); }],
  'cinque-stelle': ['#8a2a36', (i) => { for (let k = 0; k < 5; k++) star(i, 64 + k * 32, 128, 16, '#fff3c4'); }],
  online: ['#5b3fb0', (i) => { for (const [x, y, c] of [[92, 104, '#ff9f1c'], [164, 104, '#2ec4b6'], [128, 164, '#f2b632']]) { disc(i, x, y, 24, c); } line(i, 92, 104, 164, 104, 4, W); line(i, 92, 104, 128, 164, 4, W); line(i, 164, 104, 128, 164, 4, W); }],
  'new-york': ['#1d2f5a', (i) => { for (const [x, h] of [[64, 70], [92, 110], [120, 150], [150, 96], [178, 124]]) rect(i, x, 196 - h, 22, h, W); rect(i, 126, 36, 10, 14, W); }],
  sandbox: ['#2f6f9a', (i) => { ring(i, 128, 128, 70, 10, W); line(i, 58, 128, 198, 128, 8, W); line(i, 128, 58, 128, 198, 8, W); disc(i, 150, 108, 14, '#ff4d3d'); }],
  'ultimo-miglio': ['#3f7d4e', (i) => { for (let k = 0; k < 4; k++) rect(i, 50 + k * 36, 190 - (k + 1) * 20, 36, (k + 1) * 20, '#d8c8a8'); rect(i, 164, 54, 34, 56, W); disc(i, 190, 84, 4, '#3f7d4e'); disc(i, 92, 70, 15, W); line(i, 92, 84, 98, 122, 11, W); line(i, 98, 122, 84, 150, 8, W); line(i, 98, 122, 116, 146, 8, W); rect(i, 104, 92, 32, 26, Y); rect(i, 104, 102, 32, 4, '#11181c'); }],
  // The arcade's.
  'combo-6': ['#d9542b', (i) => { for (let k = 0; k < 6; k++) ring(i, 70 + k * 23, 128, 20, 6, k % 2 ? Y : W); }],
  'fermata-perfetta': ['#18a999', (i) => { rect(i, 150, 60, 40, 130, '#f0dfc8'); disc(i, 182, 128, 5, '#18a999'); bike(i, 40, 100, 100, W, Y); line(i, 140, 196, 196, 196, 6, Y); }],
  derapata: ['#2a7de1', (i) => { for (let a = 0; a < 3.2; a += 0.02) set2(i, 128 + Math.cos(a + 1.6) * 64, 150 - Math.sin(a + 1.6) * 64, 7, '#7ee0ff'); bike(i, 84, 60, 90, W, Y); }],
  scia: ['#3d6db5', (i) => { rect(i, 116, 70, 90, 46, '#d9752b'); rect(i, 120, 76, 82, 10, '#ffffff'); for (const y of [130, 150, 170]) line(i, 50, y, 120, y, 6, '#a8ffef'); bike(i, 40, 128, 60, W, Y); }],
  salto: ['#7a4fd6', (i) => { line(i, 40, 196, 216, 196, 6, '#5d5853'); line(i, 40, 206, 216, 206, 6, '#5d5853'); bike(i, 70, 56, 110, W, Y); }],
  scorciatoia: ['#b98a2b', (i) => { for (let k = 0; k < 5; k++) rect(i, 60 + k * 26, 180 - (k + 1) * 22, 26, (k + 1) * 22, '#f0dfc8'); line(i, 60, 70, 196, 70, 8, Y); }],
  'scorciatoie-10': ['#8a6a1b', (i) => { ring(i, 128, 128, 64, 8, W); line(i, 80, 170, 128, 90, 8, Y); line(i, 128, 90, 176, 170, 8, Y); line(i, 96, 140, 160, 140, 8, Y); }],
  speciale: ['#d6609f', (i) => { star(i, 128, 128, 66, '#fff3c4'); }],
  torta: ['#e8a3c0', (i) => { rect(i, 80, 150, 96, 40, W); rect(i, 94, 116, 68, 34, W); rect(i, 108, 86, 40, 30, W); disc(i, 128, 76, 8, '#ff4f79'); }],
  micio: ['#e8923a', (i) => { disc(i, 128, 138, 50, '#fff0d8'); for (const s of [-1, 1]) for (let y = 0; y < 40; y++) rect(i, 128 + s * 32 - y * 0.55, 68 + y, y * 1.1 + 1, 1, '#fff0d8'); disc(i, 110, 132, 6, '#11181c'); disc(i, 146, 132, 6, '#11181c'); }],
  soffiato: ['#6b3fb0', (i) => { rect(i, 70, 100, 70, 56, Y); rect(i, 70, 122, 70, 6, '#11181c'); line(i, 150, 128, 196, 128, 10, W); line(i, 196, 128, 178, 110, 10, W); line(i, 196, 128, 178, 146, 10, W); }],
  staffetta: ['#2a9d6b', (i) => { disc(i, 84, 110, 22, '#ff9a6b'); disc(i, 172, 110, 22, '#ff9a6b'); rect(i, 104, 140, 48, 30, Y); line(i, 84, 140, 104, 150, 8, W); line(i, 172, 140, 152, 150, 8, W); }],
  podio: ['#e0a91f', (i) => { rect(i, 104, 110, 48, 86, W); rect(i, 56, 140, 48, 56, '#d8e0e4'); rect(i, 152, 158, 48, 38, '#e6b98a'); star(i, 128, 76, 24, '#fff3c4'); }],
  sfida: ['#c0392b', (i) => { rect(i, 70, 70, 116, 116, W); rect(i, 70, 70, 116, 26, '#ff6b4a'); disc(i, 128, 146, 26, Y); }],
  'round-3stelle': ['#f2b632', (i) => { star(i, 78, 140, 28, W); star(i, 128, 104, 36, W); star(i, 178, 140, 28, W); }],
  cinquemila: ['#18a999', (i) => { for (let k = 0; k < 5; k++) disc(i, 64 + k * 32, 128, 15, Y); }],
  'trenta-stelle': ['#1d2f5a', (i) => { for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5; star(i, 128 + Math.cos(a) * 62, 128 + Math.sin(a) * 62, 13, '#fff3c4'); } star(i, 128, 128, 30, Y); }],
  giro: ['#e0562c', (i) => { ring(i, 128, 128, 66, 14, W); for (let k = 0; k < 10; k++) { const a = k * Math.PI / 5; disc(i, 128 + Math.cos(a) * 60, 128 + Math.sin(a) * 60, 9, Y); } }],
};

function badge(col, draw) {
  const img = blank(256, 256);
  disc(img, 128, 128, 124, '#0b100e');
  disc(img, 128, 128, 116, col);
  ring(img, 128, 128, 116, 8, '#ece6d2');
  draw(img);
  // Transparent corners.
  for (let y = 0; y < 256; y++) for (let x = 0; x < 256; x++) if ((x + 0.5 - 128) ** 2 + (y + 0.5 - 128) ** 2 > 124 * 124) img.data.set([0, 0, 0, 0], (y * 256 + x) * 4);
  return img;
}

mkdirSync(join(ROOT, 'icons/achievements'), { recursive: true });
write(join(ROOT, 'icons/icon-192.png'), appIcon(192));
write(join(ROOT, 'icons/icon-512.png'), appIcon(512));
write(join(ROOT, 'icons/maskable-512.png'), appIcon(512, 64));
write(join(ROOT, 'icons/apple-touch-icon.png'), appIcon(180));
write(join(ROOT, 'icons/favicon-32.png'), appIcon(32));
for (const [id, [col, draw]] of Object.entries(BADGES)) write(join(ROOT, `icons/achievements/${id}.png`), badge(col, draw));
console.log('icons written');
