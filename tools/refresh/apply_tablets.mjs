#!/usr/bin/env node
// Build the eight Precursor Tablets the Tablets tab crafts (Ritual, Overseer, Temple, Abyss, Breach, Delirium,
// Expedition, Irradiated) and merge them into data/patches/0.5.0/{mods,base_items}.json. Idempotent: every `Tablets…` entry is replaced.
//
// STRUCTURE comes from RePoE, exactly as refresh.mjs reads it for gear: which modifiers a tablet can
// roll (its `mods_by_base` group, found by the tablet's metadata id), each one's side, text, stat ranges
// and exclusion family. Tablet mod ids follow the gear convention, `Tablets/<RePoE mod type>`, and a
// modifier the three tablets share is ONE mod listed in three pools.
//
// WEIGHTS come from Morce Faster's rolling data (data/tablets/morce-faster.json), because nothing else
// has any: RePoE and poe2db both publish 1 for every tablet modifier. That file says where each weight
// came from and how often the modifier was seen.
//
// LIMITS: a Rare tablet holds two prefixes and two suffixes (confirmed in game, 2026-09-21 — four
// modifiers once the Arbiter of Ash is beaten), and no crafted modifier: no Essence touches a tablet.
//
// Usage: node tools/refresh/apply_tablets.mjs [repoeDir=tools/refresh/cache]
// Reads:  data/patches/0.5.0/{mods,base_items}.json, data/tablets/morce-faster.json,
//         data/tablets/words.json, <repoeDir>/repoe_{mods,mods_by_base,base_items}.json
// Writes: data/patches/0.5.0/{mods,base_items}.json

import { shownRange } from './displayUnits.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanText } from './variants.mjs';
import { shownStats, templateFixedRoll } from './modText.mjs';
import { wordStats } from './statWords.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REPOE = process.argv[2] || join(ROOT, 'tools/refresh/cache');
const PATCH = join(ROOT, 'data/patches/0.5.0');
const load = (path) => JSON.parse(readFileSync(path, 'utf8'));

const repoeMods = load(join(REPOE, 'repoe_mods.json'));
const repoeByBase = load(join(REPOE, 'repoe_mods_by_base.json'));
const repoeBases = load(join(REPOE, 'repoe_base_items.json'));
const morce = load(join(ROOT, 'data/tablets/morce-faster.json'));
// RePoE's tablet wordings, read first: its 1.0 export words some tablet mods from the general stat file ("in this
// Area", "Experience gain" with no place) and leaves others without text (statWords.mjs says why). The tablet
// file is the one the game reads for a tablet, so its words win; the export's own text is the fallback.
let tabletWords = null;
try { tabletWords = load(join(REPOE, 'repoe_tablet_stat_descriptions.json')); } catch { /* optional */ }
// The last fallback: the game's wording, by stat id, for the tablet mods neither RePoE file words (four Expedition
// suffixes, 2026-12-15), read from Exiled Exchange 2's stat list (data/tablets/words.json says which commit). Without
// it a mod ships with no text and the Tablets tab names it by its id.
const STAT_WORDS = load(join(ROOT, 'data/tablets/words.json')).words;
/** A mod's words from data/tablets/words.json, one line per stat, or null unless every stat has its words. */
const listedWords = (stats) => (stats.length > 0 && stats.every((s) => STAT_WORDS[s.id]) ? stats.map((s) => STAT_WORDS[s.id]).join('\n') : null);

/** Our base id → the tablet's RePoE metadata id: every released Precursor Tablet (five added 2026-12-12). */
export const TABLETS = {
  Tablets_ritual: 'Metadata/Items/TowerAugment/RitualAugment',
  Tablets_overseer: 'Metadata/Items/TowerAugment/MapBossAugment',
  Tablets_temple: 'Metadata/Items/TowerAugment/IncursionAugment',
  Tablets_abyss: 'Metadata/Items/TowerAugment/AbyssAugment',
  Tablets_breach: 'Metadata/Items/TowerAugment/BreachAugment',
  Tablets_delirium: 'Metadata/Items/TowerAugment/DeliriumAugment',
  Tablets_expedition: 'Metadata/Items/TowerAugment/ExpeditionAugment',
  Tablets_irradiated: 'Metadata/Items/TowerAugment/GenericAugment',
};
/**
 * ASSUMED weight for a tablet modifier Morce Faster's sheets never saw (the Abyss, Breach, Delirium and Expedition
 * tablets' own suffixes): 500, the median of his weights for the Ritual, Overseer and Temple tablets' own suffixes
 * (50 to 1000; 2026-12-12). Its tier is marked `weightSource: 'default'` and the tablet `assumedWeights`, so every
 * plan on it says its odds are an estimate.
 */
const ASSUMED_TABLET_WEIGHT = 500;
const LIMITS = { prefixes: 2, suffixes: 2, crafted: 0 };

const mods = new Map();
const bases = [];
for (const [baseId, meta] of Object.entries(TABLETS)) {
  const group = Object.values(repoeByBase.Tablet).find((g) => g.bases.includes(meta));
  if (!group) throw new Error(`no RePoE mods_by_base group lists ${meta}`);
  const pools = { prefixes: [], suffixes: [] };
  for (const type of ['prefix', 'suffix']) {
    for (const [modType, tierMap] of Object.entries(group.mods[type] ?? {})) {
      const ids = Object.keys(tierMap);
      if (ids.length !== 1) throw new Error(`${modType} has ${ids.length} tiers; every tablet mod has one`);
      const id = `Tablets/${modType}`;
      (type === 'prefix' ? pools.prefixes : pools.suffixes).push(id);
      if (mods.has(id)) continue;
      const rm = repoeMods[ids[0]];
      const w = morce.weights[id] ?? { weight: ASSUMED_TABLET_WEIGHT, assumed: true };
      // Several tablet mods carry stats that are always 0 — a hidden bonus the modifier does not give.
      // They are not a roll, and left in they would make a fixed "1 additional Azmeri Spirit" look like
      // it varies, which `templateFixedRoll` would then turn into "#".
      const raw = (tabletWords && wordStats(rm.stats || [], tabletWords)) || rm.text;
      const rolled = (rm.stats || []).filter((s) => !(s.min === 0 && s.max === 0));
      const words = cleanText(raw) ?? listedWords(rolled);
      // Only the stats the words print (`shownStats`): ExpeditionIncreasedMonsterRarity also rolls a fixed
      // Expedition elite pack size the game does not word, and its 20 would sit in the rarity's place.
      const stats = shownStats(raw, rolled);
      const tiers = [{
        name: rm.name || ids[0],
        ilvl: rm.required_level ?? 0,
        weight: w.weight,
        ...(w.assumed ? { weightSource: 'default' } : {}),
        ranges: stats.map((s) => shownRange(s.id, [s.min, s.max])),
        stats: stats.map((s) => s.id),
      }];
      mods.set(id, {
        id, group: modType, field: modType, source: 'normal', type,
        categories: stats.map((s) => s.id),
        family: rm.groups?.[0] ?? modType,
        ...(rm.groups && rm.groups.length > 1 ? { families: rm.groups } : {}),
        tags: rm.implicit_tags || [],
        text: templateFixedRoll(words, tiers),
        tiers,
      });
    }
  }
  const name = repoeBases[meta].name;
  const assumed = [...pools.prefixes, ...pools.suffixes].some((id) => !morce.weights[id]);
  bases.push({
    id: baseId, name, bases: [name], category: 'Tablets', class: 'TowerAugmentation', limits: LIMITS,
    ...(assumed ? { assumedWeights: true } : {}),
    pools: { normal: pools, desecrated: { prefixes: [], suffixes: [] }, essence: { prefixes: [], suffixes: [] } },
  });
}

const modsFile = load(join(PATCH, 'mods.json'));
/** `list` with every entry `isOurs` picks replaced by `ours`, where the first of them stood (else at the end): a re-run moves nothing. */
const replaceInPlace = (list, isOurs, ours) => {
  const at = list.findIndex(isOurs);
  const rest = list.filter((x) => !isOurs(x));
  const cut = at < 0 ? rest.length : list.slice(0, at).filter((x) => !isOurs(x)).length;
  return [...rest.slice(0, cut), ...ours, ...rest.slice(cut)];
};
// Tablet mods keep the order they had: the three first tablets' first, the new tablets' own after them.
const before = new Map(modsFile.mods.filter((m) => m.id.startsWith('Tablets/')).map((m, i) => [m.id, i]));
const ordered = [...mods.values()].sort((a, b) => (before.get(a.id) ?? Infinity) - (before.get(b.id) ?? Infinity));
modsFile.mods = replaceInPlace(modsFile.mods, (m) => m.id.startsWith('Tablets/'), ordered);
modsFile.count = modsFile.mods.length;
const basesFile = load(join(PATCH, 'base_items.json'));
basesFile.items = replaceInPlace(basesFile.items, (b) => b.category === 'Tablets', bases);
basesFile.count = basesFile.items.length;
writeFileSync(join(PATCH, 'mods.json'), `${JSON.stringify(modsFile, null, 2)}\n`);
writeFileSync(join(PATCH, 'base_items.json'), `${JSON.stringify(basesFile, null, 2)}\n`);
console.log(`tablets: ${bases.length} bases, ${mods.size} mods (${bases.map((b) => `${b.id} ${b.pools.normal.prefixes.length}p/${b.pools.normal.suffixes.length}s`).join(', ')})`);
