#!/usr/bin/env sh
# Rebuild and restart the site with the latest code and today's prices (the build fetches them from
# poe.ninja). Run by cron every 12 hours (deploy/README.md), by the deploy workflow after a merge to
# main (.github/workflows/deploy.yml, through deploy/remote-deploy.sh), or by hand.
# The cache keys include the price sheet, so answers solved on yesterday's prices are never served.
#
# GIT_TOKEN (optional): a GitHub token that can read the repository. The deploy workflow passes a
# short-lived one, so the server needs no GitHub credentials of its own. With a token a failed pull
# stops the run (a deploy that didn't get the new code must fail loudly); without one (cron) a failed
# pull only warns, so the twice-daily price refresh still rebuilds the code already here.
set -eu
cd "$(dirname "$0")/.."

# One run at a time: a deploy and the cron refresh never build over each other. Waits up to 30 minutes.
exec 9>/tmp/poe2-update.lock
flock -w 1800 9

if [ -n "${GIT_TOKEN:-}" ]; then
  # The header goes in through the environment, not the command line, so it never shows in `ps`.
  auth=$(printf 'x-access-token:%s' "$GIT_TOKEN" | base64 | tr -d '\n')
  GIT_CONFIG_COUNT=1 GIT_CONFIG_KEY_0=http.https://github.com/.extraheader \
    GIT_CONFIG_VALUE_0="Authorization: Basic $auth" git pull --ff-only
else
  git pull --ff-only || echo "warning: git pull failed; rebuilding the code already here"
fi

cd deploy
# The prices the site runs on now, for the refresh in the build to fall back to and to measure a jump against
# (tools/refresh/priceGuard.mjs). No container yet, or no file in it: the build does without.
docker compose cp app:/app/data/patches/0.5.0/prices.json last-prices.json >/dev/null 2>&1 || echo "note: no live price sheet to start from"
docker compose build --pull
docker compose up -d --remove-orphans
docker image prune -f >/dev/null
echo "updated $(date -u +%Y-%m-%dT%H:%MZ) at $(git rev-parse --short HEAD)"
