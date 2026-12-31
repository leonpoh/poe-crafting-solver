#!/usr/bin/env node
// Record the GAME'S OWN modifier ids on every essence / perfect-essence / alloy tier we ship, as
// `tiers[].codes`, so a profile API's crafted line can be resolved to the tier that produced it.
//
// WHY THIS EXISTS. A profile API reports each modifier structurally — stat identifiers and rolled
// values — and `statLookup.ts` resolves the normal pool from exactly that. It cannot resolve a CRAFTED
// line, and the reason is in the data rather than in the code: **0 of 353 essence and 0 of 481
// perfect-essence mods carry `tiers[].stats`, against 951 of 951 normal ones.** The stat vocabulary is
// RePoE's and the essence pools are poe2db's, so the stat index structurally cannot hold them and
// `resolveByStats` returns nothing for every one. This is the same hole the desecrated pool has, and
// `DESECRATED_BY_TEXT` solved that one by reading the printed text; a crafted line arrives with no text
// at all, so it needs a different key. The game's own id IS that key, and the profile API sends it
// (`{"id":"EssenceGlobalDefences1", …}`).
//
// WHERE THE JOIN COMES FROM. RePoE-fork holds all 16,784 game modifiers by game id, each with its
// exclusion `groups`, its `generation_type` and its exact stat min/max. Our essence mods carry the same
// exclusion group as `family` (both sides ultimately name poe2db's ModFamilyList), so
// (family, prefix|suffix) narrows a tier to a handful of candidates and the ROLL picks out one.
//
// MATCHING IS BY ROLL, TIER BY TIER, AND IT HAS TO BE. One group holds several ESSENCE LEVELS —
// Lesser, Greater, Perfect — differing only in what they roll, so matching on the group alone maps one
// game id onto every level at once. Compared tier by tier they separate cleanly:
// `Amulets/Essence_IncreasedLife` takes `IncreasedLife2` / `IncreasedLife6` / `IncreasedLife7` for its
// Lesser / Normal / Greater tiers.
//
// A CRAFTED LINE OFTEN CARRIES A NORMAL MOD'S ID, which is why exact ranges are matched against EVERY
// game id rather than only essence-looking ones. An Essence of Opulence forces the ordinary rarity
// modifier, and poe.ninja reports it as `ItemFoundRarityIncrease3` filed under `crafted`. Resolving it
// to `Essence_ItemFoundRarityIncrease` rather than to the rolled mod is the whole point: only then does
// it occupy the crafted slot and sit in the crafted family namespace (`familiesOf`, pool.ts).
//
// THE FLAT CASE IS NARROWER, ON PURPOSE. poe2db prints a fixed value inline instead of as a range, so
// `parseRanges` stores `[]` where RePoE stores min === max: `+3 to Level of all Attack Skills` is
// `ranges: []` here and `{min:3,max:3}` there. Reading our value out of the text recovers those tiers —
// but a VALUE ALONE CANNOT SEPARATE SIBLINGS. `IncreaseSocketedGemLevel` holds +3 to Melee, Spell,
// Projectile, Minion and Attack skills in one exclusion group, and an earlier revision of this file
// matched all of them: one tier collected 116 game ids, `MinionGemLevelBelt1` among them, on a
// Quarterstaff. So a flat tier may only be claimed by an id the GAME ITSELF names as crafted
// (`Essence…`/`Alloy…`), where the essence is the thing being identified. That drops the worst tier
// from 116 ids to 7 while keeping every real one, including Steelmage's Quarterstaves essence.
//
// SEVERAL IDS ON ONE TIER CAN BE RIGHT. The worst remaining case is
// `Body_Armours_dex/Essence_DefencesPercent`, which takes 7: poe2db collapses the defence combinations
// into a single `DefencesPercent` family (see apply_pools.mjs — "a single essence can force several
// DISTINCT mods that share one family") while RePoE lists `LocalIncreasedArmourAndEvasion2` and its
// siblings separately. All 7 are that one essence outcome on that base.
//
// A TIE IS LEFT UNMATCHED, never guessed. Eight game ids stay ambiguous: the four
// `Damage as Extra <element>` Perfect Essences on Bows and Crossbows share one family AND identical
// ranges, so nothing in either dataset separates Abrasion from Flames but the essence's NAME. Taking
// the first would be a guess dressed as an answer — the stance `breakTie` already takes in
// statLookup.ts — so those tiers get no code and such a line stays honestly unresolved.
//
// NOT SHIPPED TO THE BROWSER. `codes` is a field of the FILE, not of `Mod`/`Tier`, so `shipMods.ts`
// projects it away exactly as it does `tiers[].stats` — same reason, too: only the periodic job reads
// it, and the asset a player downloads should not carry a column nothing in the app consults.
//
// Usage: node tools/refresh/apply_codes.mjs   (after apply_pools.mjs — it rebuilds the essence pools)
// Reads:  data/patches/0.5.0/{mods,base_items}.json + tools/refresh/cache/repoe_mods.json
// Writes: data/patches/0.5.0/mods.json ; prints a coverage summary.

import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'data/patches/0.5.0');
const CACHE = join(ROOT, 'tools/refresh/cache');

/** The sources whose tiers get a code. Exactly `CRAFTED_SOURCES` in pool.ts — the mods an item holds
 *  as its one crafted modifier, and the only ones a profile API files under `crafted`. */
const CRAFTED_SOURCES = new Set(['essence', 'perfect_essence']);

/** A game id the game itself names as crafted. Only these may claim a FLAT tier — see the header. */
const CRAFTED_ID = /^(?:Essence|Alloy)/;

let repoe;
try {
  repoe = JSON.parse(readFileSync(join(CACHE, 'repoe_mods.json'), 'utf8'));
} catch {
  console.error('missing tools/refresh/cache/repoe_mods.json — run tools/refresh/run.sh, which downloads it.');
  process.exit(1);
}

const modsFile = JSON.parse(readFileSync(join(OUT, 'mods.json'), 'utf8'));
const basesFile = JSON.parse(readFileSync(join(OUT, 'base_items.json'), 'utf8'));
const modsById = new Map(modsFile.mods.map((m) => [m.id, m]));

// Idempotent: this runs after every pool rebuild, and a stale code is worse than no code.
for (const m of modsFile.mods) for (const t of m.tiers) delete t.codes;

// (exclusion group, prefix|suffix) -> game ids. `domain: 'item'` keeps out modifiers belonging to a
// flask, a jewel or a map, which share group names with item mods and can never be on one.
const byGroup = new Map();
for (const [gameId, r] of Object.entries(repoe)) {
  if (r.domain !== 'item') continue;
  for (const g of r.groups ?? []) {
    const key = `${g}|${r.generation_type}`;
    const list = byGroup.get(key);
    if (list) list.push(gameId);
    else byGroup.set(key, [gameId]);
  }
}

const repoeRanges = (r) => (r.stats ?? []).map((s) => [s.min, s.max]);
const isFixed = (r) => (r.stats ?? []).length > 0 && (r.stats ?? []).every((s) => s.min === s.max);
const NUMBER = /[-+]?\d+(?:\.\d+)?/g;
const numbersIn = (text) => (text ?? '').match(NUMBER)?.map(Number) ?? [];

/**
 * Could this tier be this game modifier?
 *
 * Deliberately NOT a containment test. "Close enough" would match a Lesser essence to a Greater one
 * whenever one range sat inside the other, which is exactly the distinction this join exists to make.
 */
function sameRoll(mod, tier, gameId, r) {
  const ours = tier.ranges ?? [];
  if (JSON.stringify(ours) === JSON.stringify(repoeRanges(r))) return true;
  // A HYBRID, restricted like the flat case to ids the game names as crafted. poe2db may list its two rolls
  // in the other order (Transcendent Alloy: cold gain then cast speed; RePoE: cast speed then cold gain), and
  // prints a fixed half inline (Celestial Alloy's "+1 to Level of all Spell Skills"), storing only the ranged
  // half. Same rolls as a set, every fixed value RePoE has printed in our text. 2026-12-18: 8 Alloy lines
  // on 240 top poe.ninja characters were unread for want of these codes.
  if (CRAFTED_ID.test(gameId) && (r.stats ?? []).length > 1 && ours.length > 0) {
    const key = (rs) => rs.map((x) => JSON.stringify(x)).sort().join();
    const ranged = repoeRanges(r).filter(([lo, hi]) => lo !== hi);
    const fixed = (r.stats ?? []).filter((s) => s.min === s.max).map((s) => s.min);
    const printed = numbersIn(mod.text);
    if (key(ours) === key(ranged) && fixed.every((v) => printed.includes(v))) return true;
  }
  // The flat case: our side prints the value in the text, theirs stores min === max. Restricted to
  // ids the game names as crafted, because the value alone cannot tell one sibling from another.
  if (ours.length > 0 || !isFixed(r) || !CRAFTED_ID.test(gameId)) return false;
  const mine = numbersIn(mod.text);
  const theirs = r.stats.map((s) => s.min);
  return mine.length === theirs.length && mine.every((v, i) => v === theirs[i]);
}

let assigned = 0; let tiersTotal = 0; let tiersWithCode = 0; let ties = 0;
const ambiguousIds = new Set();

for (const base of basesFile.items) {
  // gameId -> the tiers it could name, as "<modId>\0<tierName>" (a NUL). A mod id carries its own base
  // (`Amulets/Essence_…`), so one base's pools reach only that base's mods and this stays local.
  const candidates = new Map();
  for (const [side, gen] of [['prefixes', 'prefix'], ['suffixes', 'suffix']]) {
    for (const modId of base.pools.essence[side]) {
      const mod = modsById.get(modId);
      if (!mod || !CRAFTED_SOURCES.has(mod.source)) continue;
      for (const gameId of byGroup.get(`${mod.family}|${gen}`) ?? []) {
        for (const tier of mod.tiers) {
          if (!sameRoll(mod, tier, gameId, repoe[gameId])) continue;
          const key = `${modId}\u0000${tier.name}`;
          const set = candidates.get(gameId);
          if (set) set.add(key);
          else candidates.set(gameId, new Set([key]));
        }
      }
    }
  }
  for (const [gameId, keys] of candidates) {
    if (keys.size !== 1) { ties++; ambiguousIds.add(gameId); continue; }
    const [modId, tierName] = [...keys][0].split('\u0000');
    const tier = modsById.get(modId).tiers.find((t) => t.name === tierName);
    // Bases that share a pool (the ring and amulet slot rows, apply_limits.mjs) reach the same tier again.
    if (tier.codes?.includes(gameId)) continue;
    (tier.codes ??= []).push(gameId);
    assigned++;
  }
}

for (const base of basesFile.items) {
  for (const side of ['prefixes', 'suffixes']) {
    for (const modId of base.pools.essence[side]) {
      const mod = modsById.get(modId);
      if (!mod || !CRAFTED_SOURCES.has(mod.source)) continue;
      for (const t of mod.tiers) { tiersTotal++; if (t.codes) tiersWithCode++; }
    }
  }
}

// Sorted so a re-run produces no diff and the file stays a readable record.
for (const m of modsFile.mods) for (const t of m.tiers) if (t.codes) t.codes.sort();

const NOTE = ' CRAFTED TIERS also carry `codes`: the game\'s own modifier ids (RePoE-fork), joined by '
  + 'exclusion group + affix side + roll by apply_codes.mjs, so a profile API\'s crafted line resolves '
  + 'to the tier that made it. Ambiguous joins are left unmatched rather than guessed.';
modsFile.source = modsFile.source.includes('CRAFTED TIERS also carry')
  ? modsFile.source : modsFile.source + NOTE;

writeFileSync(join(OUT, 'mods.json'), JSON.stringify(modsFile, null, 2) + '\n');

const pct = tiersTotal === 0 ? 0 : Math.round((tiersWithCode / tiersTotal) * 100);
console.log('apply_codes.mjs — game modifier ids recorded on crafted tiers');
console.log(`  game ids assigned: ${assigned}   tiers with a code: ${tiersWithCode}/${tiersTotal} (${pct}%)`);
console.log(`  left unmatched as ambiguous: ${ambiguousIds.size} game id(s) over ${ties} base-level ties`);
if (ambiguousIds.size > 0) console.log(`    ${[...ambiguousIds].sort().join(', ')}`);
