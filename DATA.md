# Data

## The cities: OpenStreetMap

Every street, place, door, fountain, building, park and tree in Rider comes from
**OpenStreetMap**, © OpenStreetMap contributors, available under the
[Open Database Licence 1.0](https://opendatacommons.org/licenses/odbl/1-0/). The city bundles in
`cities/` are a **derived database** and are published under the ODbL 1.0 as well; the means to
rebuild them are in this repository (`cities/cities.toml`, `tools/extract-cities.sh`,
`tools/build-cities.mjs`, and OpenRider's importer). The game credits "© OpenStreetMap
contributors" on every map it draws and in its credits.

**How they were made (December 2026).** The public Overpass instances were at capacity, and then
refused this machine, while the bundles were built; so each city's box was cut from Geofabrik's
regional extracts (download.geofabrik.de: Italy's Centro, Nord-Ovest and Nord-Est, Berlin,
Île-de-France, New York State; OSM data of 2026-12-05T21:22Z) with `osmium extract -s smart`,
converted to the shape Overpass answers in (OpenRider's `osmXmlToJson`), and built by
`tools/build-cities.mjs`. `--fetch` asks Overpass instead, politely (a generic User-Agent, one city
at a time, backing off up to five minutes), for a city whose extract is missing. The extracts
themselves (`data/osm/`, `data/pbf/`) are not in git.

**Elevation:** a 20 × 20 grid per city from SRTM GL1 (NASA's Shuttle Radar Topography Mission,
1 arc-second, **public domain**), asked of OpenTopoData's public API (https://www.opentopodata.org)
at one request a second. A street's slope is the difference of the heights at its ends: a fair
picture of Monterotondo's hill, a rough one (a few metres of noise) on the flat.

**The sandbox** imports any other place live from the Overpass API in the player's browser (a box
of 1.3 km), with the same importer, and keeps it only for the session.

## The cities' boxes and what OSM has there

| City | Area | Box | Streets (km) | Places | Doors | Fountains (local) | Bike shops | One-ways / contraflow | Porticoes (km) | Cobbles (km) | Trams (km) | Bike lanes (km) | Signals | Elevation | Bundle |
|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|---|
| Monterotondo Scalo | around the station | 1.6 km | 29.4 | 16 | 400 (382 from buildings) | 0 | 0 | 104 / 0 | 0 | 0.4 | 0 | 2.4 | 7 | 16–92 m | 0.09 MB |
| Monterotondo | the hill town | 1.7 km | 44.2 | 55 | 400 (228 from buildings) | 3 | 0 | 302 / 0 | 0 | 1.8 | 0 | 0.9 | 4 | 54–171 m | 0.17 MB |
| Milano, Quarto Oggiaro | | 1.9 km | 76.6 | 34 | 255 | 18 (13) | 0 | 538 / 2 | 0.1 | 1.3 | 1.1 | 9.6 | 50 | 130–147 m | 0.23 MB |
| Milano, Rogoredo | and Santa Giulia | 1.9 km | 63.4 | 93 | 372 | 15 (10) | 7 | 441 / 0 | 0.3 | 8.0 | 0 | 1.5 | 33 | 98–117 m | 0.23 MB |
| Milano, Isola | and Porta Nuova | 1.8 km | 95.1 | 693 | 1,694 | 36 (9) | 5 | 1,080 / 12 | 0.7 | 7.9 | 4.8 | 13.0 | 269 | 120–146 m | 0.51 MB |
| Bologna | the old town | 2.3 km | 157.3 | 1,155 | 3,000 | 27 | 17 | 1,360 / 113 | 12.6 | 28.4 | 2.9 | 36.9 | 224 | 42–163 m | 1.62 MB |
| Milano | the centre | 2.1 km | 106.4 | 1,064 | 3,000 | 33 (12) | 3 | 1,107 / 105 | 5.5 | 31.5 | 9.8 | 9.8 | 304 | 117–149 m | 0.77 MB |
| Roma | the old centre | 2.2 km | 158.4 | 1,348 | 3,000 | 155 (63) | 6 | 1,677 / 0 | 0.5 | 84.9 | 0.1 | 4.8 | 103 | 4–85 m | 1.08 MB |
| Paris | Le Marais, Châtelet | 2.1 km | 158.4 | 2,932 | 2,640 | 82 (11) | 38 | 1,417 / 848 | 0.9 | 23.6 | 0 | 48.2 | 664 | 24–63 m | 1.37 MB |
| Berlin | Kreuzberg | 2.1 km | 105.2 | 863 | 2,979 | 9 | 19 | 555 / 70 | 0.7 | 38.0 | 0 | 25.7 | 178 | 29–50 m | 0.86 MB |
| New York | East Village, Lower East Side | 2.1 km | 106.5 | 1,883 | 2,989 | 40 | 14 | 1,013 / 39 | 0.1 | 2.2 | 0 | 35.5 | 1,148 | 0–55 m | 0.88 MB |

"One-ways" and "contraflow" count graph edges; doors are capped at 3,000 (a stable sample).

**Notes on quality, city by city:**

- **Monterotondo Scalo and Monterotondo:** few house numbers in OSM, so most doors are buildings
  along a named street (shown as the street and "no house number"); few places (the Scalo has 16,
  so its board is thin and repeats kitchens); no drinking fountain at the Scalo and three up the
  hill, no bicycle shop in either (the game sends a mechanic, at a price, and sells a bottle of
  water at cafés). The two boxes are separate areas: the Scalo's ends some 400 m west of the hill
  town's, and one box holding both (with the road up the hill) would be about 3.6 × 3 km, too big
  for a phone.
- **Quarto Oggiaro:** wide streets, big blocks, few places (34): orders cross the quarter.
- **Milan (Quarto Oggiaro, Rogoredo, Isola, centre):** the city's street fountains come from the
  municipal dataset, tagged with their operator (Metropolitana Milanese) rather than as
  vedovelle; the game counts those as vedovelle, which nearly all of Milan's street fountains are.
  Isola's box holds the Garibaldi tracks and Porta Nuova, which make long detours (its computer
  riders earn least: the stars are set accordingly).
- **Bologna:** 12.6 km of porticoes mapped as covered footways (walked, dry in the rain); some
  covered pedestrian streets are open to bicycles (`bicycle=yes`) and are ridden.
- **Rome:** 63 fountains tagged `fountain=nasone` (of 155 drinking fountains); sampietrini are
  mapped (`surface=sett`) on 85 km of streets; Rome maps almost no contraflow lanes.
- **Paris:** contraflow lanes on most one-way streets (`oneway:bicycle=no`), 11 fountains tagged
  as Wallace fountains.
- **New York:** many footpaths inside housing estates are not joined to the street network once
  the separately mapped sidewalks are left out, and are dropped (1,441 edges); the street grid is
  whole.
- **The limited traffic zones** (Bologna, Milan, Rome, Paris) are circles following the cities'
  published maps roughly (OSM rarely maps a ZTL as an area); they matter only to the scooter.

## Other data

- **The world map** in the sandbox: Natural Earth 1:110m countries (public domain).
- **Places' names** are OSM's, as they are, shown only as pick-up points; the game never rates or
  reviews them. **Customers** are a street and a number, never a person; their first names (in
  the code only as a number) are not shown.
- **Everything else** (the platform Svelto, its algorithm and messages, the orders, the pay, the
  weather, the computer riders' names) is invented.
