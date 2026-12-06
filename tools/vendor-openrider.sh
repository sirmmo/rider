#!/bin/sh
# Copies the OpenRider engine (../openrider, or OPENRIDER=<path>) into vendor/openrider/: its
# modules, licence and package, with VERSION naming the engine's version and commit. Change the
# engine there and copy it again; never edit vendor/openrider/ by hand.
set -e
cd "$(dirname "$0")/.."
src=${OPENRIDER:-../openrider}
[ -f "$src/src/index.js" ] || { echo "no OpenRider engine at $src" >&2; exit 1; }
rm -rf vendor/openrider
mkdir -p vendor/openrider/tools
cp -r "$src/src" "$src/LICENSE" "$src/package.json" vendor/openrider/
cp "$src/tools/simulate.mjs" "$src/tools/check.mjs" vendor/openrider/tools/
version=$(sed -n 's/.*"version": *"\([^"]*\)".*/\1/p' "$src/package.json")
commit=$(git -C "$src" rev-parse --short HEAD 2>/dev/null || echo unknown)
dirty=$(git -C "$src" status --porcelain -- src 2>/dev/null | head -1)
echo "OpenRider $version, commit $commit${dirty:+ (with uncommitted changes)}, copied by tools/vendor-openrider.sh from https://github.com/sirmmo/openrider (GPL-3.0-or-later)" > vendor/openrider/VERSION
echo "vendored OpenRider $version ($commit)"
