#!/usr/bin/env node
// Overlay poe2db community spawn weights onto the RePoE-structured 0.5.0 mods.json.
//
// RePoE gives correct structure but useless placeholder weights (game files store 0/1 only).
// poe2db carries the community-verified spawn weights (DropChance). This step joins them onto our
// mods by (base, type, family, ilvl[, tier name]) and writes the real weight into each tier.
//
// NORMAL pool only. poe2db's essence/desecrated weights are NOT plain spawn weights (essence forces
// a mod; desecrated mods are mixed into the normal pool by the desecration mechanic), so they are
// intentionally left for the Phase-1 engine mechanics, not imported here.
//
// Usage: node tools/refresh/apply_weights.mjs
// Reads:  data/patches/0.5.0/{mods,base_items}.json + tools/refresh/cache/poe2db/*.html
// Writes: data/patches/0.5.0/mods.json (weights filled) ; prints coverage + misses.

import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { parsePoe2dbHtml } from './poe2db.mjs';
import { SHIELD_CLASS } from './variants.mjs';
import { coeIndex } from './coe.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const OUT = join(ROOT, 'data/patches/0.5.0');
const PDB = join(ROOT, 'tools/refresh/cache/poe2db');

const CATEGORY_CLASS = {
  Wands: 'Wands', Sceptres: 'Sceptres', Bows: 'Bows', Crossbows: 'Crossbows',
  Quarterstaves: 'Quarterstaves', Staves: 'Staves', Spears: 'Spears',
  OneHand_Maces: 'One_Hand_Maces', TwoHand_Maces: 'Two_Hand_Maces',
  Foci: 'Foci', Quivers: 'Quivers', Bucklers: 'Bucklers', Amulets: 'Amulets', Rings: 'Rings',
  Belts: 'Belts', Talismans: 'Talismans',
  OneHand_Swords: 'One_Hand_Swords', TwoHand_Swords: 'Two_Hand_Swords', Daggers: 'Daggers', Traps: 'Traps',
};
const ARMOUR_CATS = new Set(['Body_Armours', 'Boots', 'Gloves', 'Helmets', 'Shields']);

// poe2db page name for a base: per-attribute for armour, per-class otherwise.
// Shields: poe2db publishes 1.0's three shield classes (Tower Shields, Targes, Crest Shields) since 2026-12-17; the
// per-attribute `Shields_*` pages are 404 there (the cache keeps their 0.5.5 copies only as a fallback).
function pageName(base) {
  if (SHIELD_CLASS[base.id] && existsSync(join(PDB, `${SHIELD_CLASS[base.id].replace(/ /g, '_')}.html`))) {
    return SHIELD_CLASS[base.id].replace(/ /g, '_');
  }
  if (ARMOUR_CATS.has(base.category)) return base.id;
  return CATEGORY_CLASS[base.category];
}

// Weight index for a poe2db page's normal pool.
function buildWeightIndex(mods) {
  const idx = new Map(); // "type:family:ilvl" -> [{name, weight}]
  for (const m of mods) {
    const k = `${m.type}:${m.family}:${m.ilvl}`;
    if (!idx.has(k)) idx.set(k, []);
    idx.get(k).push({ name: m.name, weight: m.weight });
  }
  return idx;
}

function lookupWeight(idx, type, family, ilvl, name) {
  const entries = idx.get(`${type}:${family}:${ilvl}`);
  if (!entries) return null;
  if (entries.length === 1) return entries[0].weight;
  const byName = entries.find((e) => e.name === name);
  if (byName) return byName.weight;
  const weights = [...new Set(entries.map((e) => e.weight))];
  return weights.length === 1 ? weights[0] : { weight: entries[0].weight, ambiguous: weights };
}

const mods = JSON.parse(readFileSync(join(OUT, 'mods.json'), 'utf8'));
const bases = JSON.parse(readFileSync(join(OUT, 'base_items.json'), 'utf8'));
const modsById = new Map(mods.mods.map((m) => [m.id, m]));

// Parse each poe2db page once.
const pageCache = new Map();
function getIndex(page) {
  if (!pageCache.has(page)) {
    let idx = null;
    try {
      const html = readFileSync(join(PDB, `${page}.html`), 'utf8');
      idx = buildWeightIndex(parsePoe2dbHtml(html).normal || []);
    } catch { /* missing page */ }
    pageCache.set(page, idx);
  }
  return pageCache.get(page);
}

let tiersTotal = 0; let tiersFilled = 0; let ambiguous = 0;
const baseReport = [];
const missSamples = [];

for (const base of bases.items) {
  const idx = getIndex(pageName(base));
  const normalIds = [...base.pools.normal.prefixes, ...base.pools.normal.suffixes];
  let bt = 0; let bf = 0;
  for (const id of normalIds) {
    const mod = modsById.get(id);
    if (!mod) continue;
    for (const tier of mod.tiers) {
      tiersTotal++; bt++;
      if (!idx) continue;
      const w = lookupWeight(idx, mod.type, mod.family, tier.ilvl, tier.name);
      if (w == null) {
        if (missSamples.length < 25) missSamples.push(`${id} [${mod.type}:${mod.family}:${tier.ilvl}]`);
        continue;
      }
      if (typeof w === 'object') { ambiguous++; tier.weight = w.weight; } else { tier.weight = w; }
      tiersFilled++; bf++;
    }
  }
  baseReport.push({ id: base.id, page: pageName(base), have: idx != null, bt, bf });
}

// --- Str/Dex/Int armour: weights ASSUMED from the two-attribute variants -------------------------
// poe2db publishes no weights for the str_dex_int armour pool: its Body_Armours_str_dex_int page lists
// DropChance 1 for every row, and Boots/Gloves/Helmets_str_dex_int have no page at all (2026-11-16). So
// each tier takes the weight the TWO-attribute variants of its class give it — the most common of the
// three, the higher on a tie — and 1000 where none of them rolls it (the value every two-attribute
// variant gives a mod neither of its single-attribute parts rolls). What the two-attribute data shows, and
// why this is an assumption rather than a derivation: there a tier on BOTH single-attribute parts takes
// the higher of their weights (1,323 of 1,323 tiers), one on only one part takes HALF of it (250 of 250),
// one on neither takes 1000 (258 of 258). A third attribute could extend that rule more than one way, so
// these bases are flagged `assumedWeights` (refresh.mjs) and every plan on them says so on screen.
const TRI = /_str_dex_int$/;
const PAIRS = ['str_dex', 'str_int', 'dex_int'];
for (const base of bases.items) {
  if (!TRI.test(base.id)) continue;
  const stem = base.id.replace(TRI, '');
  for (const id of [...base.pools.normal.prefixes, ...base.pools.normal.suffixes]) {
    const mod = modsById.get(id);
    if (!mod) continue;
    const group = id.slice(base.id.length + 1);
    for (const tier of mod.tiers) {
      const ws = PAIRS.map((p) => modsById.get(`${stem}_${p}/${group}`)?.tiers.find((t) => t.name === tier.name && t.ilvl === tier.ilvl)?.weight)
        .filter((w) => w !== undefined && w > 1);
      if (ws.length === 0) { tier.weight = 1000; continue; }
      const count = new Map();
      for (const w of ws) count.set(w, (count.get(w) ?? 0) + 1);
      tier.weight = [...count].sort((a, b) => b[1] - a[1] || b[0] - a[0])[0][0];
    }
  }
}

// --- Unpublished weights: from Craft of Exile, else ASSUMED, and marked per tier (2026-11-16) -------
// poe2db lists DropChance 1 for a tier whose weight it does not publish — a placeholder, not a weight
// (the Trarthan Cannon's grenade suffixes, the top leech tiers on bows and crossbows, cast speed on
// rings and amulets, …). Taken literally it makes the tier ~1000x rarer than its neighbours. Each such
// NORMAL tier gets, in order, and records which in `weightSource`:
//   'craftofexile'   — Craft of Exile's weight for the same mod (side and text) and tier (ilvl) on the
//                      matching base, where it has a real one (> 1): poec_data.json, the file the data is
//                      already cross-checked against (tools/refresh/cache/poec_data.json, run.sh). Real
//                      data, so a plan using it is NOT labelled an estimate;
//   'sibling'        — the same mod and tier (group, name, ilvl) where another base of the same category
//                      has a real weight;
//   'neighbour-tier' — the nearest tier of the same mod on this base that has a real weight;
//   'default'        — 1000, the most common normal tier weight in the data (4,905 of ~9,000 tiers).
// Any plan aiming for a mod with a tier from the last three is labelled an estimate (src/lib/engine.ts,
// `assumedTargets`). Desecrated, jewel and Altered Collarbone weights are not
// touched here: each has its own disclosed assumption. The Str/Dex/Int armour above has its own rule.
const PLACEHOLDER = (w) => !(w > 1);
// A tier other fallbacks may copy from: a published weight, or one carried over a patch ('previous-patch' below).
const COPYABLE = (t) => !PLACEHOLDER(t.weight) && (!t.weightSource || t.weightSource === 'previous-patch');
const realTier = (mod, name, ilvl) => mod?.tiers.find((t) => t.name === name && t.ilvl === ilvl && COPYABLE(t));

// 'previous-patch' (2026-12-12, the 1.0 data), FIRST: a tier 1.0 reworded keeps the weight of the 0.5.5 tier it
// replaced (crit on martial weapons, "more" Spell Damage on wands and staves, …), from data/weights/previous-patch.json
// (tools/refresh/carry_weights.mjs says how a tier is matched). An assumption: the game may have re-weighted it.
let carriedFile = { tiers: {} };
try { carriedFile = JSON.parse(readFileSync(join(ROOT, 'data/weights/previous-patch.json'), 'utf8')); } catch { /* none */ }
let carriedTiers = 0;
for (const mod of mods.mods) {
  if (mod.source !== 'normal') continue;
  for (const t of mod.tiers) {
    const w = carriedFile.tiers[`${mod.id}|${t.name}|${t.ilvl}`];
    if (w === undefined || !PLACEHOLDER(t.weight)) continue;
    t.weight = w; t.weightSource = 'previous-patch'; carriedTiers++;
  }
}
console.log(`weights carried from the previous patch: ${carriedTiers}`);
// Craft of Exile: our base -> its base name ("Body Armour (STR/INT)", "Fire Wand", …), and its tiers.
let coe = null;
try {
  const raw = readFileSync(join(ROOT, 'tools/refresh/cache/poec_data.json'), 'utf8');
  coe = JSON.parse(raw.replace(/^\s*poecd=/, '').replace(/;\s*$/, ''));
} catch { console.warn('  no Craft of Exile data (tools/refresh/cache/poec_data.json): its weights are not used'); }
const coeWeight = coeIndex(coe);
// 'other-weapon' (only for the classes 1.0 adds, 2026-12-08): the MEDIAN of the weights the weapon classes
// that publish one give the same mod and tier (group, name, ilvl), the upper of the two middle values on an
// even count. Nobody publishes a weight for a sword, dagger or trap yet, and the same tier's weight differs
// by class (Dexterity's first tier: 1000 on bows, 750 on spears and quarterstaves, 500 on crossbows), so the
// middle one is a guess, not a measurement — these bases are `assumedWeights` and every plan says so. The
// older classes keep their own fallbacks below, so this rule moves none of their numbers.
const PRE_RELEASE = new Set(['OneHand_Swords', 'TwoHand_Swords', 'Daggers', 'Traps']);
const WEAPON_CATS = new Set(['Bows', 'Crossbows', 'OneHand_Maces', 'TwoHand_Maces', 'Quarterstaves', 'Spears',
  'Talismans', 'Sceptres', 'Staves', 'Wands']);
const weaponWeights = new Map(); // "group|name|ilvl" -> weights, one per weapon class with a real one
for (const b of bases.items) {
  if (!WEAPON_CATS.has(b.category) || b.id !== b.category) continue; // the class's own row, not its variants
  for (const id of [...b.pools.normal.prefixes, ...b.pools.normal.suffixes]) {
    const mod = modsById.get(id);
    if (!mod || mod.source !== 'normal') continue;
    for (const t of mod.tiers) {
      if (!COPYABLE(t)) continue;
      const k = `${id.slice(b.id.length + 1)}|${t.name}|${t.ilvl}`;
      if (!weaponWeights.has(k)) weaponWeights.set(k, []);
      weaponWeights.get(k).push(t.weight);
    }
  }
}
const median = (ws) => [...ws].sort((a, b) => a - b)[Math.floor(ws.length / 2)];
// 'other-class' (2026-12-12, the 1.0 data): poe2db's 1.0 pages list DropChance 1 on the tiers 1.0 added or
// changed on the OLDER classes too (+# to Level of all Spell Skills on wands and staves, Critical Hit Chance on
// most weapons, …), and Craft of Exile has no 1.0 row for them. Such a tier, with no Craft of Exile or sibling
// weight, takes the MEDIAN of the real weights the other classes give the same mod and tier (group, name,
// ilvl; one per class, the upper middle on an even count) — the 'other-weapon' rule, over every gear class —
// before the nearest tier of its own and 1000. An assumption, marked per tier, so the app labels the plan.
const classWeights = new Map(); // "group|name|ilvl" -> Map(category -> weight)
for (const b of bases.items) {
  if (b.category === 'Jewels' || b.category === 'Tablets' || PRE_RELEASE.has(b.category)) continue;
  for (const id of [...b.pools.normal.prefixes, ...b.pools.normal.suffixes]) {
    const mod = modsById.get(id);
    if (!mod || mod.source !== 'normal') continue;
    for (const t of mod.tiers) {
      if (!COPYABLE(t)) continue;
      const k = `${id.slice(b.id.length + 1)}|${t.name}|${t.ilvl}`;
      if (!classWeights.has(k)) classWeights.set(k, new Map());
      if (!classWeights.get(k).has(b.category)) classWeights.get(k).set(b.category, t.weight);
    }
  }
}
let assumedTiers = 0; const assumedBy = { craftofexile: 0, sibling: 0, 'other-weapon': 0, 'other-class': 0, 'neighbour-tier': 0, default: 0 };
for (const base of bases.items) {
  if (base.category === 'Jewels' || base.category === 'Tablets') continue;
  const siblings = bases.items.filter((b) => b.category === base.category && b.id !== base.id);
  for (const id of [...base.pools.normal.prefixes, ...base.pools.normal.suffixes]) {
    const mod = modsById.get(id);
    if (!mod || mod.source !== 'normal') continue;
    const group = id.slice(base.id.length + 1);
    mod.tiers.forEach((tier, i) => {
      if (!PLACEHOLDER(tier.weight)) return;
      const fromCoe = coeWeight(base, mod, tier);
      const sib = siblings.map((b) => realTier(modsById.get(`${b.id}/${group}`), tier.name, tier.ilvl)).find(Boolean);
      let source = fromCoe !== undefined ? 'craftofexile' : 'sibling'; let weight = fromCoe ?? sib?.weight;
      const others = PRE_RELEASE.has(base.category) ? weaponWeights.get(`${group}|${tier.name}|${tier.ilvl}`) : undefined;
      if (weight === undefined && others) { source = 'other-weapon'; weight = median(others); }
      const elsewhere = PRE_RELEASE.has(base.category) ? undefined
        : [...(classWeights.get(`${group}|${tier.name}|${tier.ilvl}`) ?? new Map())].filter(([c]) => c !== base.category).map(([, w]) => w);
      if (weight === undefined && elsewhere?.length) { source = 'other-class'; weight = median(elsewhere); }
      if (weight === undefined) {
        const real = mod.tiers.map((t, k) => ({ t, k })).filter(({ t }) => COPYABLE(t));
        const near = real.sort((a, b) => Math.abs(a.k - i) - Math.abs(b.k - i) || b.k - a.k)[0];
        source = near ? 'neighbour-tier' : 'default'; weight = near ? near.t.weight : 1000;
      }
      tier.weight = weight; tier.weightSource = source; assumedTiers++; assumedBy[source]++;
    });
  }
}
console.log('');
console.log(`unpublished poe2db weights filled: ${assumedTiers} (${JSON.stringify(assumedBy)})`);

mods.source = 'structure from RePoE-fork PoE2 dump (client 4.5.4.3); NORMAL spawn WEIGHTS from '
  + 'poe2db community data (DropChance), joined by (base,type,family,ilvl). Essence/desecrated pools '
  + 'and their mechanic-specific weights are deferred to the Phase-1 engine. weights_overrides.json '
  + 'still wins over these at load time.';
mods.weightsSource = 'poe2db.tw community DropChance (0.5), imported ' + mods.generated;
writeFileSync(join(OUT, 'mods.json'), JSON.stringify(mods, null, 2) + '\n');

// --- report ----------------------------------------------------------------------------------
console.log(`Applied poe2db weights to ${OUT}/mods.json`);
console.log(`  normal tiers: ${tiersTotal}   filled: ${tiersFilled} (${(100 * tiersFilled / tiersTotal).toFixed(1)}%)`
  + `   ambiguous-at-ilvl: ${ambiguous}`);
const noPage = baseReport.filter((b) => !b.have);
if (noPage.length) console.log(`  bases with NO poe2db page: ${noPage.map((b) => b.id + '->' + b.page).join(', ')}`);
console.log('  low-coverage bases (<90% tiers filled):');
for (const b of baseReport.filter((b) => b.have && b.bf / b.bt < 0.9).sort((a, b) => a.bf / a.bt - b.bf / b.bt)) {
  console.log(`    ${b.id.padEnd(24)} ${b.bf}/${b.bt} (${(100 * b.bf / b.bt).toFixed(0)}%)`);
}
if (missSamples.length) { console.log('  miss samples:'); missSamples.forEach((m) => console.log('    ! ' + m)); }
