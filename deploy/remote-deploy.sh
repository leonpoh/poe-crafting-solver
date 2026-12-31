#!/usr/bin/env sh
# What the deploy workflow's SSH key is allowed to run, and nothing else: its line in
# ~/.ssh/authorized_keys forces this command (deploy/README.md, "Deploy on merge"), so a leaked key
# can only redeploy the site.
#
# Reads two lines on stdin: a short-lived GitHub token that can read the repository, then the commit
# that must be live afterwards. Fails if the server didn't end up on (or past) that commit.
set -eu
read -r token
read -r want
case "$want" in
  *[!0-9a-f]* | '') echo "deploy: bad commit id" >&2; exit 2 ;;
esac

here="$(dirname "$0")"
GIT_TOKEN="$token" sh "$here/update.sh"

if git -C "$here/.." merge-base --is-ancestor "$want" HEAD; then
  echo "deployed $(git -C "$here/.." rev-parse HEAD)"
else
  echo "deploy: the server is on $(git -C "$here/.." rev-parse HEAD), not on $want" >&2
  exit 1
fi
