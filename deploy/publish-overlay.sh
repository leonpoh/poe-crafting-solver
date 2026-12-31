#!/usr/bin/env bash
# Publish a new in-game overlay installer to the site's /downloads/ (served by Caddy, deploy/Caddyfile).
#
#   deploy/publish-overlay.sh path/to/poe-crafting-overlay-setup-0.2.0.exe
#
# Run on the server, from the repo checkout, after copying over the installer and, from the same release/ folder,
# its latest.yml and .exe.blockmap (built on Windows with `npm run dist` in overlay-app/, see overlay-app/README.md).
# It copies the installer into the downloads volume under its own versioned name, then rewrites overlay.json, which
# the Tools page reads to link the latest version. Old versions stay, so a link someone saved keeps working.
#
# From 0.2.0 the overlay updates itself (overlay-app/update.cjs) by reading /downloads/latest.yml. This script puts
# latest.yml up LAST, after the installer it names, so a running overlay never reads one whose installer isn't there
# yet. The blockmap is optional: with it, the next update downloads only what changed.
set -euo pipefail

file="${1:?usage: publish-overlay.sh <installer .exe>}"
name="$(basename "$file")"
[[ "$name" =~ ^poe-crafting-overlay-setup-([0-9]+\.[0-9]+\.[0-9]+)\.exe$ ]] || { echo "expected poe-crafting-overlay-setup-X.Y.Z.exe, got $name" >&2; exit 1; }
version="${BASH_REMATCH[1]}"
size="$(stat -c %s "$file")"
sha="$(sha256sum "$file" | cut -d' ' -f1)"

dir="$(cd "$(dirname "$file")" && pwd)"
yml="$dir/latest.yml"
blockmap="$dir/$name.blockmap"
[ -f "$yml" ] || { echo "no latest.yml beside $name: copy it over from overlay-app/release/ too (the overlay's updater reads it)" >&2; exit 1; }
grep -qE "^version: ['\"]?$version['\"]?\$" "$yml" || { echo "latest.yml is not for $version (built from another release?)" >&2; exit 1; }
grep -qE "^path: ['\"]?$name['\"]?\$" "$yml" || { echo "latest.yml does not name $name" >&2; exit 1; }

cd "$(dirname "$0")"
web="$(docker compose ps -q web)"
[ -n "$web" ] || { echo "the web container is not running (docker compose up -d)" >&2; exit 1; }

docker cp "$file" "$web:/srv/downloads/$name"
if [ -f "$blockmap" ]; then docker cp "$blockmap" "$web:/srv/downloads/$name.blockmap"; fi
tmp="$(mktemp)"
printf '{"version":"%s","file":"/downloads/%s","bytes":%s,"sha256":"%s","published":"%s"}\n' \
  "$version" "$name" "$size" "$sha" "$(date -u +%Y-%m-%d)" > "$tmp"
docker cp "$tmp" "$web:/srv/downloads/overlay.json"
rm -f "$tmp"
docker cp "$yml" "$web:/srv/downloads/latest.yml"
echo "published $name ($size bytes, sha256 $sha)"
