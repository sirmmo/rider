#!/bin/sh
# Assembles a build of Rider into a folder (for the site, Wavedash and itch.io alike):
#   sh tools/assemble.sh <folder>
# the page, its code, the engine's modules, the game folder, the city bundles, the world map, the
# fonts and icons, and the achievements (their list and the openachievements library). The
# service worker is not copied: the site adds it (Pages workflow); the platforms do without.
set -e
cd "$(dirname "$0")/.."
out=${1:?usage: sh tools/assemble.sh <folder>}
mkdir -p "$out/vendor/openrider" "$out/vendor/openachievements" "$out/data" "$out/cities"
cp -r index.html style.css manifest.webmanifest achievements.json icons js game fonts "$out/"
cp -r data/world "$out/data/"
cp cities/*.json "$out/cities/"
cp DATA.md "$out/" 2>/dev/null || true
cp -r vendor/openrider/src vendor/openrider/LICENSE vendor/openrider/VERSION "$out/vendor/openrider/"
cp vendor/openachievements/openachievements.js vendor/openachievements/openachievements.wasm vendor/openachievements/LICENSE-MIT.txt vendor/openachievements/VERSION "$out/vendor/openachievements/"
