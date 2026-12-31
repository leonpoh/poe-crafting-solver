#!/usr/bin/env bash
# Full 0.5.0 data refresh pipeline:
#   1. download RePoE-fork PoE2 dump (structure) if not cached
#   2. refresh.mjs      -> regenerate our-schema mods/base_items from RePoE (normal pools)
#   3. apply_weights.mjs-> overlay poe2db community spawn weights (DropChance) onto them
#   3b. apply_coe_weights.mjs -> Craft of Exile's weight for a tier whose weight is still an assumption (it
#                          publishes 1.0 rows after poe2db; idempotent)
#   4. apply_pools.mjs  -> build the essence + desecrated pools from poe2db (+ essences.json)
#   5. apply_codes.mjs  -> record the game's own modifier ids on crafted tiers, so the streamer gear
#                          job can resolve a crafted line (it MUST follow apply_pools, which rebuilds
#                          those pools and would otherwise leave the codes pointing at nothing)
#   5b. apply_patch_notes.mjs -> what the 1.0.1 notes change before the weight sources catch up, and the two essences
#                          they add (data/weights/patch-1.0.1.json; before the steps that copy a finished row)
#   6. apply_tablets.mjs-> the Ritual, Overseer and Temple Precursor Tablets, weighted from Morce Faster's
#                          rolling data (data/tablets/morce-faster.json) — refresh.mjs rebuilds both files
#                          from the gear roster, so without this step a refresh would drop every tablet
#   7. apply_jewels.mjs -> Ruby, Emerald and Sapphire (2 + 2 slots, assumed weights) and the liquid emotions each
#                          can use, from data/jewels/emotions.json — like tablets, rebuilt from RePoE each run
#   7b. apply_radius_leads.mjs -> "Small/Notable Passive Skills in Radius also grant" on the Time-Lost modifiers step 7 could not word
#   8. apply_limits.mjs -> the rings and amulets whose implicit moves their slots (Dusk Amulet: 4 prefixes,
#                          2 suffixes) as rows of their own; it copies the parent's finished pools, so it runs last
#   8b. apply_genesis.mjs -> the rings the Genesis Tree grows (caster, minion): the Rings row plus the mods the
#                          tree's tag adds (assumed weights), after apply_limits so they copy its finished row
#   8c. apply_trap_desecrated.mjs -> a trap's 6 general weapon desecrated mods, copied from the weapon classes' rows
#   9. apply_waystones.mjs -> data/waystones/waystones.json, the Waystones tab's modifiers (its own file, so it never
#                          moves the gear data's version)
#  10. diff.mjs         -> structural diff vs the 0.5 Java baseline
#  11. check_pools.mjs  -> every base's normal and desecrated pool against the game data's spawn rules (report only)
#
# poe2db class/base pages must already be cached under tools/refresh/cache/poe2db/ (fetched once;
# re-fetch by deleting them). Run from repo root: ./tools/refresh/run.sh
set -euo pipefail
ROOT="$(cd "$(dirname "${BASH_SOURCE[0]}")/../.." && pwd)"
CACHE="$ROOT/tools/refresh/cache"
mkdir -p "$CACHE"

for f in mods base_items mods_by_base tags; do
  if [ ! -s "$CACHE/repoe_$f.json" ]; then
    echo "downloading RePoE $f.json ..."
    curl -sSL --max-time 180 -o "$CACHE/repoe_$f.json" "https://repoe-fork.github.io/poe2/$f.json"
  fi
done

# RePoE's tablet wordings, for the tablet modifiers a RePoE export leaves unworded (apply_tablets.mjs).
if [ ! -s "$CACHE/repoe_tablet_stat_descriptions.json" ]; then
  curl -sSL --max-time 180 -o "$CACHE/repoe_tablet_stat_descriptions.json" "https://repoe-fork.github.io/poe2/stat_translations/tablet_stat_descriptions.json"
fi

# Craft of Exile's PoE2 data: the weight for a tier poe2db lists only as a placeholder (apply_weights.mjs).
if [ ! -s "$CACHE/poec_data.json" ]; then
  curl -sSL --max-time 180 -o "$CACHE/poec_data.json" "https://www.craftofexile.com/json/poe2/main/poec_data.json"
fi
node "$ROOT/tools/refresh/refresh.mjs"
# apply_weights reads data/weights/previous-patch.json (made once per patch by carry_weights.mjs from the old
# patch's shipped mods.json and refresh.mjs's output) before its other fallbacks.
node "$ROOT/tools/refresh/apply_weights.mjs"
node "$ROOT/tools/refresh/apply_coe_weights.mjs"
node "$ROOT/tools/refresh/apply_pools.mjs"
node "$ROOT/tools/refresh/apply_codes.mjs"
node "$ROOT/tools/refresh/apply_patch_notes.mjs" "$CACHE"
# The rune pools ("Can roll <X> modifiers"): rebuilt from RePoE each run like the normal pools (apply_runes.mjs).
npx tsx "$ROOT/tools/refresh/apply_runes.mjs"
node "$ROOT/tools/refresh/apply_tablets.mjs" "$CACHE"
# Weights the sources above leave to a guess, each with where it comes from
node "$ROOT/tools/refresh/apply_known_weights.mjs"
node "$ROOT/tools/refresh/apply_jewels.mjs" "$CACHE"
node "$ROOT/tools/refresh/apply_radius_leads.mjs"
node "$ROOT/tools/refresh/apply_altered.mjs" "$CACHE"
node "$ROOT/tools/refresh/apply_limits.mjs" "$CACHE"
# The Genesis Tree's caster and minion rings: the Rings row (as apply_limits leaves it) plus the tree's own mods.
node "$ROOT/tools/refresh/apply_genesis.mjs" "$CACHE"
# A trap's general weapon desecrated mods (Penetration etc.), which spawn on its `weapon` tag but are missing from poe2db's trap page.
node "$ROOT/tools/refresh/apply_trap_desecrated.mjs" "$CACHE"
# The Bloodforged suffixes a Bloodvial reforges into: per base, after apply_limits/apply_genesis add their rows.
node "$ROOT/tools/refresh/apply_bloodforged.mjs" - "$CACHE"
node "$ROOT/tools/refresh/apply_waystones.mjs" "$CACHE"
node "$ROOT/tools/refresh/diff.mjs" > "$ROOT/docs/refresh-0.5.0-diff.md"
echo "wrote docs/refresh-0.5.0-diff.md"
# Every base's normal and desecrated pool against the game's own spawn rules: reported, not fatal.
node "$ROOT/tools/refresh/check_pools.mjs" "$CACHE" || echo "check_pools: see the lines above"
