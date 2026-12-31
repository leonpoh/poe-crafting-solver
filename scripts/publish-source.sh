#!/bin/sh
# Puts the site's source code in its public copy, which the footer's "Source code" link opens. The AGPL-3.0 asks for the
# source of the version that is live, so a scheduled task runs this after each of the site's updates.
#
#   sh scripts/publish-source.sh            # copies origin/main and pushes
#   DRY_RUN=1 sh scripts/publish-source.sh  # makes the copy, checks it and prints where it is; pushes nothing
#   SOURCE_REF=HEAD ...                     # copies another commit
#
# Only committed files go: no history, no pull requests. The workflows go in a folder GitHub does not run, so the copy
# never starts its own price refresh or deploy.
set -eu
to="${SOURCE_REPO:-https://github.com/leonpoh/poe-crafting-solver.git}"
ref="${SOURCE_REF:-origin/main}"
cd "$(git rev-parse --show-toplevel)"
[ "$ref" != origin/main ] || git fetch -q origin main
sha=$(git rev-parse --short=12 "$ref^{commit}")
work=$(mktemp -d)
copy="$work/copy"
if [ -n "${DRY_RUN:-}" ]; then git init -q -b main "$copy"; else git clone -q "$to" "$copy"; fi
git -C "$copy" checkout -q -B main

# The copy becomes exactly this commit's files: what was deleted here goes there too.
find "$copy" -mindepth 1 -maxdepth 1 ! -name .git -exec rm -rf {} +
git archive "$ref" -o "$work/files.tar"
tar -xf "$work/files.tar" -C "$copy"
[ ! -d "$copy/.github/workflows" ] || mv "$copy/.github/workflows" "$copy/.github/workflows-not-run-here"

# A last look for keys. The deploy workflow names the first and last line of a key, without one.
if grep -rnIE 'gh[pousr]_[A-Za-z0-9]{30,}|github_pat_[A-Za-z0-9_]{30,}|discord(app)?\.com/api/webhooks/[0-9]+/|^-----BEGIN [A-Z ]*PRIVATE KEY-----' \
  --exclude-dir=.git "$copy"; then
  echo "publish-source: that looks like a secret; nothing was published" >&2
  exit 1
fi

git -C "$copy" add -A -f
if git -C "$copy" diff --cached --quiet; then echo "the copy already matches $sha"; exit 0; fi
git -C "$copy" -c user.name=leonpoh -c user.email=64635069+leonpoh@users.noreply.github.com \
  commit -q -m "The source of poecraftingsolver.com at $sha"
if [ -n "${DRY_RUN:-}" ]; then echo "not pushed: $copy"; exit 0; fi
git -C "$copy" push -q origin main
echo "published $sha"
