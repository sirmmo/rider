// The builds: the assembled site has every file the page and the service worker name, the
// achievements their icons and texts in both languages, both languages every text; no real
// delivery platform is named anywhere a player reads.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { readFileSync, existsSync, mkdtempSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { ROOT, game } from './load.mjs';

test('the assembled site has every file the service worker keeps', () => {
  const out = mkdtempSync(join(tmpdir(), 'rider-'));
  try {
    execFileSync('sh', [join(ROOT, 'tools/assemble.sh'), out]);
    const sw = readFileSync(join(ROOT, 'sw.js'), 'utf8');
    const lists = {};
    for (const name of ['ENGINE', 'GAME', 'ACHIEVEMENTS', 'CORE', 'CITIES']) {
      const m = new RegExp(`const ${name} = \\[([\\s\\S]*?)\\]`).exec(sw);
      lists[name] = [...m[1].matchAll(/'([^']+)'/g)].map((x) => x[1]);
    }
    const files = [...lists.CORE.filter((f) => f !== './'), ...lists.ENGINE.map((f) => `vendor/openrider/src/${f}`), ...lists.GAME.map((f) => `game/${f}`), ...lists.ACHIEVEMENTS.map((a) => `icons/achievements/${a}.png`)];
    for (const f of files) assert.ok(existsSync(join(out, f)), `${f} is in the build`);
    for (const c of lists.CITIES) if (existsSync(join(ROOT, `cities/${c}.json`))) assert.ok(existsSync(join(out, `cities/${c}.json`)), `cities/${c}.json is in the build`);
    assert.ok(!existsSync(join(out, 'sw.js')), 'no service worker in the platforms\' builds');
    assert.ok(existsSync(join(out, 'cities/index.json')));
  } finally { rmSync(out, { recursive: true, force: true }); }
});

test('achievements: icons, both languages', async () => {
  const G = await game();
  const list = JSON.parse(readFileSync(join(ROOT, 'achievements.json'), 'utf8')).achievements;
  for (const a of list) {
    assert.ok(existsSync(join(ROOT, a.icon)), `${a.id}: icon`);
    for (const lang of ['it', 'en']) assert.ok(G.texts[lang][`ach.${a.id}.title`] && G.texts[lang][`ach.${a.id}.desc`], `${a.id}: ${lang}`);
  }
});

test('every text in both languages; every kind, place and item named', async () => {
  const G = await game();
  const it = Object.keys(G.texts.it); const en = new Set(Object.keys(G.texts.en));
  assert.deepEqual(it.filter((k) => !en.has(k)), []);
  for (const k of G.kinds) assert.ok(G.texts.en[`kind.${k.id}`], `kind ${k.id}`);
  for (const i of G.items) assert.ok(G.texts.en[`item.${i.id}.name`] && G.texts.it[`item.${i.id}.desc`], `item ${i.id}`);
  for (const d of G.days.filter((x) => x.id !== 'free')) assert.ok(G.texts.it[`day.${d.id}`] && G.texts.en[`desc.${d.id}`], `day ${d.id}`);
});

test('no real delivery platform is named where a player reads', () => {
  const real = /deliveroo|glovo|just ?eat|uber ?eats|foodora|doordash|grubhub|wolt|lieferando/i;
  for (const f of ['game/i18n/it.toml', 'game/i18n/en.toml', 'index.html', 'achievements.json', 'manifest.webmanifest']) {
    assert.ok(!real.test(readFileSync(join(ROOT, f), 'utf8')), `${f}`);
  }
});

test('every text key the page uses exists in both languages', async () => {
  const G = await game();
  const missing = [];
  for (const f of ['js/main.js', 'js/play.js', 'js/online.js']) {
    const src = readFileSync(join(ROOT, f), 'utf8');
    for (const m of src.matchAll(/\bt\(\s*'([a-z_]+\.[a-z0-9_.]+)'/g)) for (const lang of ['it', 'en']) if (!(m[1] in G.texts[lang])) missing.push(`${f}: ${m[1]} (${lang})`);
  }
  const html = readFileSync(join(ROOT, 'index.html'), 'utf8');
  for (const m of html.matchAll(/data-t="([^"]+)"/g)) for (const lang of ['it', 'en']) if (!(m[1] in G.texts[lang])) missing.push(`index.html: ${m[1]} (${lang})`);
  assert.deepEqual([...new Set(missing)], []);
});
