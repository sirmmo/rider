// OpenRider: an engine for browser games about riding a city, on real streets from
// OpenStreetMap: the city's import (city.js), its streets at run time (bundle.js), routing
// (route.js), orders (orders.js), the economy (economy.js), the shared shift with its computer
// riders (shift.js, bots.js) driven by a clock and ordered events (timeline.js), a person's rider
// on the street graph (rider.js), the traffic (traffic.js), the city view (render.js), the sun
// (sun.js), elevation (dem.js), arcade rounds (arcade.js), and a game folder's loading (game.js, script.js), with GlassBox,
// TOML, parameters, a seeded generator, fingerprints and texts copied from OpenSignalbox.
export { loadGame, GameError, DEFAULTS } from './game.js';
export { buildCity, bundleStats, poiKind, F, CLASSES, BUNDLE_VERSION } from './city.js';
export { loadCity, pointOn, WIDTHS } from './bundle.js';
export { route, routeLine, rideLength, edgeSpeed, PROFILES, byHand, HAND } from './route.js';
export { makeWorld, generate, rates, curveAt } from './orders.js';
export { deliveryPay, money, kitOf, itemsOf, canBuy, buy, servicePrice } from './economy.js';
export { newShift, step, apply, finish, results, replay, riderOf, visible, fingerprint, OPS } from './shift.js';
export { createTimeline, localRoom, gameSpeed, MAX_SPEED } from './timeline.js';
export { arcadeRules, ARCADE_DEFAULTS, RULE_KEYS, spawn, objectiveValue, objectiveDone, awards, standings, closedStreets } from './arcade.js';
export { createRider, ride, exits, choose, mayRide, topSpeed, crash, park, unpark, BODY_DEFAULTS } from './rider.js';
export { createTraffic, signalState } from './traffic.js';
export { createCityView, kindColour, glyph, sky, PALETTE } from './render.js';
export { sunAt } from './sun.js';
export { makeTexts } from './i18n.js';
export { cityQuery, placeSearchQuery, placesFrom, boxAround, overpass, parseOsm, clipAnswer, ATTRIBUTION } from './osm.js';

/** A game folder and a city bundle, ready to play: { G, city, W }. */
export async function createEngine(read, bundle, opts = {}) {
  const { loadGame } = await import('./game.js');
  const { loadCity } = await import('./bundle.js');
  const { makeWorld } = await import('./orders.js');
  const G = await loadGame(read, opts);
  const city = loadCity(bundle);
  return { G, city, W: makeWorld(G, city) };
}
