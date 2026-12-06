#!/bin/sh
# Cuts the cities' OpenStreetMap extracts from Geofabrik's regional files, when Overpass is busy
# (or refuses this machine): each region is downloaded once into data/pbf/ (again when older
# than 30 days), each city's box is cut out with osmium (complete ways and multipolygons), and
# written as data/osm/<id>.json in the shape Overpass answers (OpenRider's osmXmlToJson), which
# tools/build-cities.mjs then builds into a bundle. Needs curl and osmium-tool; node by Docker.
#   sh tools/extract-cities.sh [id ...]
# Data: (c) OpenStreetMap contributors, ODbL 1.0; extracts by Geofabrik GmbH (download.geofabrik.de).
set -e
cd "$(dirname "$0")/.."
mkdir -p data/pbf data/osm
ids=${*:-$(sed -n 's/^id = "\(.*\)"/\1/p' cities/cities.toml)}
field() { awk -v id="$1" -v k="$2" '/^\[\[city\]\]/{c=0} $0=="id = \""id"\""{c=1} c && $1==k {sub(/^[^=]*= */,""); gsub(/"/,""); print; exit}' cities/cities.toml; }
for id in $ids; do
  region=$(field "$id" extract)
  [ -n "$region" ] || { echo "$id: no extract region in cities/cities.toml" >&2; continue; }
  pbf="data/pbf/$(echo "$region" | tr '/' '_').osm.pbf"
  if [ ! -s "$pbf" ] || [ -n "$(find "$pbf" -mtime +30)" ]; then
    echo "$id: downloading $region from Geofabrik ..."
    curl -fsSL -A "OpenRider/0.1 (city importer)" -o "$pbf.part" "https://download.geofabrik.de/$region-latest.osm.pbf"
    mv "$pbf.part" "$pbf"
  fi
  lat=$(field "$id" lat); lon=$(field "$id" lon); half=$(field "$id" half)
  bbox=$(awk -v la="$lat" -v lo="$lon" -v h="$half" 'BEGIN{pi=atan2(0,-1); dla=h/111320; dlo=h/(111320*cos(la*pi/180)); printf "%.6f,%.6f,%.6f,%.6f", lo-dlo, la-dla, lo+dlo, la+dla}')
  ts=$(osmium fileinfo -g header.option.osmosis_replication_timestamp "$pbf" 2>/dev/null || true)
  echo "$id: cutting $bbox (data of $ts) ..."
  osmium extract -b "$bbox" -s smart -S types=multipolygon,boundary --overwrite -f osm -o "data/osm/$id.osm" "$pbf"
  docker run --rm -u "$(id -u):$(id -g)" -v "$PWD:/w" -w /w node:22-slim node --max-old-space-size=4096 -e "
    const fs = require('fs');
    import('./vendor/openrider/src/osm.js').then(({ osmXmlToJson }) => {
      const j = osmXmlToJson(fs.readFileSync('data/osm/$id.osm', 'utf8'), '$ts' || null);
      fs.writeFileSync('data/osm/$id.json', JSON.stringify(j));
      console.log('$id:', j.elements.length, 'elements');
    });"
  rm -f "data/osm/$id.osm"
done
