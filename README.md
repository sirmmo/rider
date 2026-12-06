# Rider

*Nuovo ordine! Pizze · €3,45 · Pizzeria, a 350 m.*

You are a delivery rider in a real city, taken from OpenStreetMap. Orders come from real places,
restaurants, pizzerias, cafés, groceries, pharmacies, bakeries and florists, and go to real
doors (a street and a number; never a person). Accept them on the app, ride to the kitchen, wait
for the order, carry it across town without spilling the soup, and ring the bell. Sometimes
nobody opens: the food is yours. Eat it, share it with another rider, or give it to someone in
the square. Natively multiplayer: riders share the city and race for the same orders.

Play: https://ingmmo.com/rider/ · Italian by default, English selectable. Desktop (keys, mouse)
and phone (touch stick, tap-to-go). Installable, and playable offline (solo).

Built on [OpenRider](https://github.com/sirmmo/openrider), an engine made for it.

## The cities

Each a curated box of OpenStreetMap a couple of kilometres across (see [DATA.md](DATA.md)):

- **Monterotondo Scalo**, on the plain by the FL1 station, and **Monterotondo**, the hill town
  above it (two areas: the road up the hill is outside both boxes), where the career begins;
- **Milano Quarto Oggiaro**, **Milano Rogoredo** (and Santa Giulia), **Milano Isola**;
- **Bologna** (the old town, with its porticoes), **Milano** (centre), **Roma** (centro storico);
- **Paris** (Le Marais and Châtelet), **Berlin** (Kreuzberg), **New York** (the East Village and
  the Lower East Side: a delivery cyclist's neighbourhood at a human scale, rather than Midtown's
  towers, and a bundle a phone can carry);
- and **any other place**, imported live by name or by a tap on the map (the sandbox).

## Arcade rounds (the default)

Three minutes in a real city, with a big countdown. Orders pop up round the corner, a few at a
time and short-lived; the **HOT** one is worth double. Stop at a kitchen and the order is yours
(or press <kbd>Q</kbd> to reserve the hot pick from afar); stop at the door and it is delivered: no
phone to fiddle with. Everything here can be switched on or off, one by one (below).

- **Points and the combo:** every delivery scores (its length, on time or late, the food's state);
  deliveries chained without idling multiply it, ×2, ×3, up to ×9, with a bar that drains; every
  on-time drop adds five seconds to the round. Coins pop, numbers fly, the chord rises with the
  combo.
- **Risk and reward:** stack orders (a second one in the bag: “Double!”), take shortcuts (steps,
  passages, an alley, a contraflow lane: found once, remembered on your map), let the app send you
  against a one-way (slower, the cars honk), run an amber light (usually “just made it”, sometimes a
  fine; a red is usually a fine). A kitchen that's *almost ready* gives fresh food if you wait those
  few seconds.
- **Moves:** a turn chosen before the junction and taken fast is a **drift** (a kick, more with a
  nimble bike); <kbd>Shift</kbd>/<kbd>J</kbd> or the Hop button **hops** over tram rails (which still
  bite), cobbles, barriers, a bumper; ride close behind a bus, a tram or a car for a **slipstream**;
  come in fast and brake at the door for a **perfect stop**.
- **The body, simply:** one *breath* bar; an espresso at a café is a boost, a fountain (a nasone, a
  vedovella, a Wallace) or a croissant gives breath back: ride past, no waiting.
- **Objectives:** three a round, a star each (“4 pizzas on time”, “a ×6 combo”, “deliver on foot
  twice”, “give a no-show's meal away”...). The **arcade career** follows the realistic one's road,
  three rounds a city; four stars open the next city; stars unlock helmets, bags and bells in the
  bike shop; each city's map is under a fog until you ride it. Bikes feel different: acceleration,
  top speed, handling (drifts, moving across the street), carrying; cargo bikes and scooters
  cannot hop.
- **The day's challenge:** one round a day, the same for everyone (city, hour, seed, objectives
  from the date), played with the standard Arcade rules. Your best stays in the browser with a
  score code to share; the leaderboard (Lilienstern's server, `/scores`) only if you turn it on in
  the settings and choose a name: otherwise no score leaves your device.
- **Personality:** customers at the door with something to say (invented, affectionate, a cast for
  each city: a Bolognese nonna, a Roman taxi driver's wife, a New York night-shift nurse...);
  special orders now and then (a wedding cake, a forgotten passport to the station, cat food at
  midnight, a birthday surprise to ring at its exact second); street events (a market or roadworks
  close a street, a parade, a festival that pays more, a friendly cat that follows you if you ride
  gently); and Svelto's algorithm, a gentle antagonist with absurd notifications (*Hai pedalato 0,3
  secondi in meno della media. Bravo?*).
- **Party online:** a race (the same orders, most deliveries wins), teams with relays (hand an
  order to a team-mate), or points; the host may allow **stealing the order** (ride through a rival
  who carries one: protected for eight seconds after a pickup, a twenty-second cooldown for the
  thief) and live events (rush hour, a storm, a golden order). At the end, a podium and awards
  (fastest, kindest, combo king, shortcuts, light fingers, relay).

### Settings

Presets **Arcade** (everything on), **Rilassato/Relaxed** (longer rounds and gentler timers, no
amber gamble, no shake, flashes or speed lines) and **Realistico/Realistic** (today's shift,
nothing new), then each feature on its own: combos, extra seconds, objectives; drifts, hops,
slipstreams, perfect stops; quick lights, quick kitchens, the amber gamble, the relaxed pace; the
simple body; special orders, street events, quirky customers, the algorithm's jokes; screen
shake, flashes, speed lines, flying numbers and coins, arcade sounds. Shake and flashes follow
the system's *reduce motion* unless chosen. Kept in this browser. A round's start event records
its rules: the shared ones (points, the board, events) are the engine's (OpenRider's
`arcade.js`), the riding ones are the room's (the host's), the juice and the messages each
player's own. The realistic preset's rules leave a shift exactly as it was (its fingerprints are
tested against ones recorded before the arcade existed), and older saves keep everything: their
open cities open the same cities in the arcade career.

## The realistic shift


- **The app** (*Svelto*, an invented platform) shows the board: each order's kind, its kitchen,
  how far, the trip, when it is ready, the pay. **Accept** one (first come, first served: online
  too). Without a handlebar mount you stop to look at your phone. Below a rating of 4.7 the
  algorithm shows you new orders a few seconds after the others.
- **Ride** to the kitchen along the app's line: keys (up to pedal, down to brake or turn round,
  left and right to take the next turn and to move across the street), a touch stick (at each
  junction the street nearest its direction), or tap the map and the bike rides there by the
  app's route. **Collect** when ready, **Deliver** at the door.
- **By hand:** when a kitchen or a door within 400 m is quicker on foot (a flight of steps, a
  passage, back along a one-way street; for a scooter, a pedestrian quarter), the app says so and
  shows both times. Lock the bike where you stand (it stays there, drawn on the map), walk with
  the bag by the walking route (soups and drinks slosh less, heavy groceries slow you a little),
  then walk back and unlock it. It is worth it when walking gets there a minute or a quarter
  sooner and the round trip, lock and walk back included, is no longer than riding there and
  back (OpenRider's `byHand()`). Ten deliveries by hand: *Ultimo miglio a piedi*.
- **Kinds of order matter:** hot meals cool (an insulated bag keeps the heat), ice cream melts,
  soups and drinks spill on cobbles and over potholes, pizzas are bulky, groceries heavy, flowers
  fragile, pharmacy orders urgent, party orders need a big bag or a cargo bike.
- **Pay:** a base, the kilometres, a bonus for being early, sometimes a tip (likelier for a good,
  timely delivery, in a neighbourhood that knows your kindness), the peaks' boost and the rain
  bonus. Costs: a coffee while the phone charges, a puncture mended, fines.
- **No-shows:** nobody opens. The platform pays the trip and leaves you the food: *Avanzi*. Eat
  it (energy), share it with a rider nearby (you both earn *stima*, respect), or give it to a
  passer-by (a small kindness; the algorithm never knows, the neighbourhood does).
- **Your body and kit:** energy (eat, rest), water (the city's real fountains: Rome's nasoni,
  Milan's vedovelle, the Wallace fountains in Paris; a bottle at a café where there are none),
  the phone's battery (no phone, no app), the bicycle's wear, punctures and the chain (bicycle
  shops, a repair kit, or a mechanic in towns without a shop), rain (rain gear; Bologna's
  porticoes keep you dry, but you walk), lights at night.
- **The city's rules:** one-way streets (bicycles may ride against them only where OSM records a
  contraflow lane; elsewhere it is slow and dangerous), pedestrian streets and porticoes on foot,
  traffic lights (run a red and you may be fined), tram tracks (a wheel caught in a turn, worse
  in the wet), cobbles, hills (from real elevation; Monterotondo is steep), and for the scooter,
  the limited traffic zone.
- **Upgrades** at the bike shop with what you earn: a better bicycle, a fixie, a cargo bike, an
  e-bike (its battery charges at cafés), a 50cc scooter (a licence first; no cycleways, no
  pedestrian streets, one-ways for real, ZTL fines); an insulated bag, a large one; lights, rain
  gear, a handlebar mount, a power bank, puncture-proof tyres, a new phone, repair kits; a
  service at the workshop.
- **The career** moves from Monterotondo Scalo up the hill and on to Milan's quarters, Bologna,
  Milan's centre, Rome, Paris, Berlin and New York: two shifts a city, an hour and a half each
  (fifteen minutes of play), with goals the platform pays a bonus for and one to three stars.
  Plus **today's shift**, the same for everyone on a date.
- **Speed:** before a shift (career, today's, the free city) pick 1×, 1.5×, 2× or 3× (the
  last choice is remembered): the whole shift runs that much faster, the clock, your bike, the
  traffic and the computer riders alike, so at 2× it takes seven and a half minutes. Pay,
  promised times, preparation, the body's needs and the stars are all in game time and do not
  change. 3× is the cap: beyond it a bicycle crosses the screen too fast to steer at junctions
  and stop at red lights. The HUD shows it next to the clock.
- **Online:** open a room (a city, a shift, how many computer riders, the speed), send the code or the link,
  pick a name and a helmet colour. Everyone rides their own rider and sees the others in real
  time; everyone sees the same board, and whoever accepts an order first gets it; no-show meals
  can be shared between riders. 2 to 12 riders.

## Multiplayer: how it works

On Lilienstern's game server, a **realtime room** (`wss://lilienstern.fantasymaps.org/rt`, see
Lilienstern's `docs/REALTIME.md`): each browser simulates its own rider and publishes its
position eight times a second on the room's state channel (relayed, never logged, filtered to the
riders within 650 m; a flag says when a rider is on foot, the bike locked); everything that
moves money goes through the room's ordered events: the host's `start` (with the game speed the
host chose, so every browser's clock runs alike), each person's `rider`, the server-arbitrated
`claim` of an order (first come wins), `pickup`, `deliver` (with the food's quality), `leftover`
(eat, share, gift), `spend`.
Every browser runs the same deterministic shift (OpenRider's timeline) from the seed, the room's
clock and those events, so all agree on the board, on who took what and on everyone's money; an
event that arrives late rolls back and replays, and browsers compare fingerprints every minute of
play. Solo play runs the same code on a local room, with computer riders.

An arcade room adds to it: the start event's `rules` (the host's settings and the room's party
rules: race, teams, steal, relays, live events), each rider's `here` (where it is, every few
seconds: orders pop up near it) and `style` (what its riding earned) events, `relay {order, to}`,
and a steal as a claim `steal:<order>:<times stolen>` (the server's first-come-wins decides between
two thieves; the shared round checks the protection after a pickup and the thief's cooldown). The
podium and its awards come from the shared state, so everyone sees the same.

## Develop

Node 22, no build step. The engine is copied into `vendor/openrider/` by
`tools/vendor-openrider.sh` (which notes its version and commit): change it there, and copy it
again. `js/realtime.js` is copied from Lilienstern (`web/realtime/realtime.js`).

```sh
npm test                                              # cities, career, saves, the multiplayer board, the builds
node vendor/openrider/tools/simulate.mjs game --city cities/bologna.json --runs 5   # earnings per hour by bicycle
sh tools/extract-cities.sh [id ...]                   # cut the cities from Geofabrik's extracts (curl, osmium)
node tools/build-cities.mjs [id ...] [--fetch]        # build the bundles (--fetch: elevation, and Overpass for missing extracts)
node tools/build-icons.mjs                            # the icons
sh tools/assemble.sh _site                            # a build of the site
WAVEDASH_DRY_RUN=1 sh tools/wavedash.sh               # the Wavedash build, checked (files, size, links)
ITCH_DRY_RUN=1 sh tools/itch.sh                       # the itch.io build, the same files
```

Tests that need Docker: `docker run --rm -u $(id -u):$(id -g) -v $PWD:/w -w /w node:22-slim npm test`.
For an online test against a local server: `?server=ws://127.0.0.1:PORT/rt` on the page's address.

## Publishing

- **The site** (https://ingmmo.com/rider/): `.github/workflows/pages.yml` tests, assembles the site
  with the service worker stamped with the commit, and deploys it to GitHub Pages.
- **Wavedash:** `.github/workflows/wavedash.yml`, by hand; needs the secret `WAVEDASH_TOKEN` and
  the variable `WAVEDASH_GAME_ID_RIDER` (or `game_id` in `wavedash.toml`, empty for now).
- **itch.io:** `.github/workflows/itch.yml`, by hand; needs the secret `BUTLER_API_KEY` and the page
  `sirmmo/rider` (kind HTML) created first.
- **Store art and text:** `store/` (cover, banners, screenshots, `listing.md`).
- **Online play** needs Lilienstern's server with realtime rooms (`/rt`) deployed.
- **The day's leaderboard** needs the same server with its `/scores` endpoint (Lilienstern's
  `docs/SCORES.md`); without it the challenge still plays, keeps the local best and the score code.

## Credits and licences

- Code: GPL-3.0-or-later (`LICENSE`), like OpenRider, OpenSignalbox, Dirigente Movimento and
  Lilienstern.
- Cities: **© OpenStreetMap contributors**, ODbL 1.0; the bundles in `cities/` are a derived
  database under the ODbL 1.0 (see [DATA.md](DATA.md)). Regional extracts by Geofabrik.
- Elevation: SRTM GL1 (NASA, public domain), by way of OpenTopoData's public API.
- World map (the sandbox): Natural Earth (public domain). Fonts: Barlow Condensed (SIL OFL 1.1,
  `fonts/`). Achievements: openachievements (MIT). Sounds: synthesised by the game.
- **No affiliation:** Svelto, its customers, its algorithm and its messages are invented. Rider is
  not affiliated with or endorsed by any delivery platform (Deliveroo, Glovo, Just Eat, Uber Eats
  or any other), nor by the restaurants, shops and pharmacies that appear in it: their names come
  from OpenStreetMap as they are, they are only pick-up points, and the game never rates or
  reviews them. Customers are addresses, never people.
- Riders' work is real, and often precarious. The game's satire is aimed at the algorithm and the
  piece rates, never at riders or at the places they collect from.
