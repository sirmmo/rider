// Service worker: makes Rider installable and playable offline (solo; online play needs the
// network, of course).
//
// The page, its code, the engine, the game folder, the city bundles, the fonts and the icons are
// kept when the worker installs, and fetched from the network first afterwards, so a new deploy
// shows up on the next load (and the copy is used when offline); images, fonts and the wasm are
// served from the cache. Only caches whose names start with this game's prefix are ever deleted.
// Other sites (Overpass for the sandbox, the realtime server) and non-GET requests are never
// touched. The Pages workflow stamps __BUILD__ with the commit; the Wavedash and itch.io builds
// have no service worker at all.

const BUILD = '__BUILD__';            // replaced with the commit id when deploying
const PREFIX = 'rider-';
const CACHE = `${PREFIX}${BUILD}`;
const ENGINE = ['index.js', 'game.js', 'script.js', 'glassbox.js', 'toml.js', 'params.js', 'rng.js', 'fingerprint.js', 'i18n.js', 'geo.js',
  'osm.js', 'city.js', 'dem.js', 'bundle.js', 'route.js', 'orders.js', 'economy.js', 'shift.js', 'bots.js', 'timeline.js', 'rider.js',
  'traffic.js', 'render.js', 'sun.js', 'arcade.js'].map((f) => `vendor/openrider/src/${f}`);
const GAME = ['game.toml', 'params.toml', 'kinds.toml', 'kit.toml', 'career.toml', 'arcade.toml', 'city.gbx', 'events.rdr', 'i18n/it.toml', 'i18n/en.toml'].map((f) => `game/${f}`);
const CITIES = ['index', 'monterotondo-scalo', 'monterotondo', 'quarto-oggiaro', 'rogoredo', 'isola', 'bologna', 'milano', 'roma', 'paris', 'berlin', 'new-york'].map((c) => `cities/${c}.json`);
const ACHIEVEMENTS = ['prima-consegna', 'primo-turno', 'tre-stelle', 'no-show', 'mangiato', 'condiviso', 'gentilezza', 'portici', 'nasone', 'vedovella',
  'wallace', 'salita', 'ebike', 'cargo', 'pioggia', 'notturno', 'puntuale', 'cinque-stelle', 'online', 'new-york', 'sandbox', 'giro',
  'ultimo-miglio', 'combo-6', 'fermata-perfetta', 'derapata', 'scia', 'salto', 'scorciatoia', 'scorciatoie-10', 'speciale', 'torta', 'micio',
  'soffiato', 'staffetta', 'podio', 'sfida', 'round-3stelle', 'cinquemila', 'trenta-stelle'].map((a) => `icons/achievements/${a}.png`);
const CORE = [
  './', 'index.html', 'style.css', 'manifest.webmanifest', 'achievements.json',
  'js/main.js', 'js/play.js', 'js/net.js', 'js/online.js', 'js/realtime.js', 'js/career.js', 'js/sound.js', 'js/achievements.js', 'js/install.js', 'js/wavedash.js', 'js/names.js',
  'js/settings.js', 'js/arcade.js', 'js/fx.js', 'js/personality.js', 'js/scores.js',
  'fonts/barlow-condensed-500.woff2', 'fonts/barlow-condensed-600.woff2', 'fonts/barlow-condensed-700.woff2', 'data/world/world-110m.json',
  'vendor/openachievements/openachievements.js', 'vendor/openachievements/openachievements.wasm',
  'icons/icon-192.png', 'icons/icon-512.png', 'icons/apple-touch-icon.png', 'icons/favicon-32.png',
  ...ENGINE, ...GAME, ...ACHIEVEMENTS,
];
const STATIC = /\.(png|woff2?|wasm)$/;

self.addEventListener('install', (event) => {
  event.waitUntil((async () => {
    const cache = await caches.open(CACHE);
    await cache.addAll(CORE);
    // The cities: kept if they are there (a build may have fewer).
    await Promise.all(CITIES.map((u) => cache.add(u).catch(() => {})));
    await self.skipWaiting();
  })());
});

self.addEventListener('activate', (event) => {
  event.waitUntil((async () => {
    for (const key of await caches.keys()) {
      if (key.startsWith(PREFIX) && key !== CACHE) await caches.delete(key);
    }
    await self.clients.claim();
  })());
});

const inScope = (url) => {
  const scope = new URL(self.registration.scope);
  return url.origin === scope.origin && url.pathname.startsWith(scope.pathname);
};

self.addEventListener('fetch', (event) => {
  const req = event.request;
  const url = new URL(req.url);
  if (req.method !== 'GET' || !inScope(url)) return;
  event.respondWith(STATIC.test(url.pathname) ? cacheFirst(req) : networkFirst(req));
});

async function cacheFirst(req) {
  const hit = await caches.match(req);
  return hit || refresh(req);
}

async function networkFirst(req) {
  try {
    return await refresh(req);
  } catch (err) {
    const hit = await caches.match(req, { ignoreSearch: req.mode === 'navigate' });
    if (hit) return hit;
    throw err;
  }
}

async function refresh(req) {
  const res = await fetch(req);
  if (res.ok && res.type === 'basic') {
    const copy = res.clone();
    caches.open(CACHE).then((c) => c.put(req, copy));
  }
  return res;
}
