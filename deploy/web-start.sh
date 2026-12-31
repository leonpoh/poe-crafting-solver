#!/bin/sh
# Starts Caddy, after keeping this build's hashed files beside the last week's (the Caddyfile's @older): a tab opened
# before an update can still load the solver it was built with. A file still in use is copied again by every build, which
# renews its date. A copy that fails (a full disk) never stops the site from starting.
OLD="${OLD:-/old}"
SRV="${SRV:-/srv}"
mkdir -p "$OLD/static" && find "$OLD/static" -type f -mtime +6 -delete && cp -r "$SRV/static/." "$OLD/static/" \
  || echo "older files not kept: tabs opened before this update will need a reload"
[ -n "${NO_CADDY:-}" ] || exec caddy run --config /etc/caddy/Caddyfile --adapter caddyfile
