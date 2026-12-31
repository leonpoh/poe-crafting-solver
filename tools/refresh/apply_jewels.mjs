// Build the craftable jewels and merge them into data/patches/0.5.0/{mods,base_items}.json. Idempotent:
// every `Jewels…` entry is replaced.
//
// BASES: the four basic jewels (Ruby, Emerald, Sapphire, Diamond) and the four Time-Lost ones (radius
// jewels). Each is a RePoE base item; its TAGS decide its pools.
//
// STRUCTURE comes from RePoE, as for tablets: a jewel modifier is a `misc`-domain prefix or suffix whose
// spawn weight is positive on that jewel, read the way the game reads a spawn list — the FIRST entry whose
// tag the base carries decides (a Diamond carries all three colour tags). Every one has ONE tier. Mod ids
// are `Jewels/<RePoE id>`, and a modifier two jewels share is one mod listed in both pools.
//
// DESECRATION: a Preserved Cranium "Desecrates a Rare Jewel" (poe2db). The desecrated pool is the
// `desecrated`-domain mods spawning on the base, read the same way.
//
// WEIGHTS are ASSUMED EQUAL. RePoE and poe2db both publish 1 for every jewel modifier ("Modifier weight
// information cannot be obtained from game files", poe2db), Craft of Exile gives every normal one 100 (the
// same assumption) and has no Time-Lost jewel or Diamond at all, and no community rolling data exists. Each
// base is flagged `assumedWeights`, so every plan on a jewel is marked as an estimate on screen.
//
// LIMITS: a Rare jewel holds two prefixes and two suffixes. Craft of Exile's data gives the Jewels group
// `max_affix: 4` against 6 for every gear group (poec_data.json, read 2026-11-15). The game files carry no
// per-class cap, but a liquid emotion's crafted jewel modifier reads "+1 Suffix Modifier allowed" (poe2db:
// Jewels), and CraftedJewelAdditionalPrefixAllowed / ...SuffixAllowed raise local_maximum_{prefixes,
// suffixes}_allowed by 1 — a cap below the gear's three. The Ancient Potent Liquid Contempt adds the same
// two mods to a Time-Lost jewel, so the same cap is taken for those (traced no further). No Essence touches
// a jewel, but a liquid emotion or Contempt adds a CRAFTED one, and an item holds one at a time (0.5.0).
//
// Usage: node tools/refresh/apply_jewels.mjs [repoeDir=tools/refresh/cache]
// Reads:  data/patches/0.5.0/{mods,base_items}.json, <repoeDir>/repoe_{mods,base_items}.json,
//         data/jewels/emotions.json, and the pinned Exiled Exchange 2 stats.ndjson (network)
// Writes: data/patches/0.5.0/{mods,base_items}.json
import { shownRange } from './displayUnits.mjs';
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanText } from './variants.mjs';
import { shownStats, templateFixedRoll } from './modText.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REPOE = process.argv[2] || join(ROOT, 'tools/refresh/cache');
const PATCH = join(ROOT, 'data/patches/0.5.0');
const load = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** A modifier's words with every number taken out, for matching one source's text to another's. */
export const words = (text) => String(text ?? '').replace(/\[[^\]|]*\|([^\]]*)\]/g, '$1').replace(/\[([^\]]*)\]/g, '$1')
  .replace(/[+-]?\(?[\d.]+(?:\s*[-–—]\s*[\d.]+)?\)?/g, '#').replace(/[+-]#/g, '#').replace(/\s+/g, ' ').replace(/# ?%/g, '#%').trim().toLowerCase();
const LEAD = /^(?:small|notable) passive skills in radius also grant /i;
/** `words`, without a Time-Lost jewel's "Small/Notable Passive Skills in Radius also grant" lead-in. */
export const shape = (text) => words(String(text ?? '').replace(LEAD, ''));

/**
 * A TIME-LOST jewel's modifier as the game prints it. RePoE holds the granted stat alone ("(1-2)% increased
 * Attack Damage"); on the item it reads "Small Passive Skills in Radius also grant (1-2)% increased Attack
 * Damage", or "Notable …" — which one is not in RePoE, so it is read from the trade site's own wordings
 * (Exiled Exchange 2's stats.ndjson, the file gear_trade_stats.mjs reads). Only a wording that exists there
 * for exactly one of the two is used; otherwise the text is left as RePoE has it.
 */
export function radiusText(text, tradeWords) {
  const lead = ['Small', 'Notable'].filter((k) => tradeWords.has(words(`${k} Passive Skills in Radius also grant ${text}`)));
  return lead.length === 1 ? `${lead[0]} Passive Skills in Radius also grant ${text}` : text;
}

/** Our base id → the jewel's RePoE metadata id, and the Potent Liquid Contempt that reshapes it. */
export const JEWELS = {
  Jewels_ruby: { meta: 'Metadata/Items/Jewels/JewelStr', contempt: 'Potent Liquid Contempt' },
  Jewels_emerald: { meta: 'Metadata/Items/Jewels/JewelDex', contempt: 'Potent Liquid Contempt' },
  Jewels_sapphire: { meta: 'Metadata/Items/Jewels/JewelInt', contempt: 'Potent Liquid Contempt' },
  Jewels_diamond: { meta: 'Metadata/Items/Jewels/JewelDiamond', contempt: 'Potent Liquid Contempt' },
  Jewels_timelost_ruby: { meta: 'Metadata/Items/Jewels/JewelRadiusStr', contempt: 'Ancient Potent Liquid Contempt' },
  Jewels_timelost_emerald: { meta: 'Metadata/Items/Jewels/JewelRadiusDex', contempt: 'Ancient Potent Liquid Contempt' },
  Jewels_timelost_sapphire: { meta: 'Metadata/Items/Jewels/JewelRadiusInt', contempt: 'Ancient Potent Liquid Contempt' },
  Jewels_timelost_diamond: { meta: 'Metadata/Items/Jewels/JewelRadiusDiamond', contempt: 'Ancient Potent Liquid Contempt' },
};
const LIMITS = { prefixes: 2, suffixes: 2, crafted: 1 };
/** The weight every jewel modifier is given in the absence of any published one. */
const ASSUMED_WEIGHT = 100;
/** Contempt's two crafted mods are the jewel's "+1 allowed" axis in the solver, never a target. */
const CONTEMPT_MODS = new Set(['CraftedJewelAdditionalPrefixAllowed', 'CraftedJewelAdditionalSuffixAllowed']);

/** The spawn weight a base gives a mod: the first entry whose tag the base carries (the game's rule). */
export const weightOn = (m, tags) => {
  for (const w of m.spawn_weights ?? []) if (tags.has(w.tag)) return w.weight;
  return 0;
};

/** The engine's mod for a RePoE one: one tier, its text templated. */
function modFrom(rid, rm, source, tierName, shown = rm.text) {
  // Only the stats the text prints: a tier's ranges fill the text's placeholders in order (`shownStats`).
  const stats = shownStats(rm.text, (rm.stats || []).filter((s) => !(s.min === 0 && s.max === 0)));
  const tiers = [{
    name: tierName ?? (rm.name || rid),
    ilvl: rm.required_level ?? 0,
    weight: source === 'perfect_essence' ? 0 : ASSUMED_WEIGHT,
    ranges: stats.map((s) => shownRange(s.id, [s.min, s.max])),
    stats: stats.map((s) => s.id),
  }];
  return {
    id: `Jewels/${rid}`, group: rid, field: rid, source, type: rm.generation_type,
    categories: stats.map((s) => s.id),
    // Every carved jewel mod shares one RePoE group ("one Abyss mod per jewel"), which the solver's flag
    // already enforces (an item holds one desecrated mod). As a FAMILY it would wrongly bar a carved prefix
    // and a carved suffix from being different mods, so each carved mod is its own family.
    family: source === 'desecrated' ? rid : rm.groups?.[0] ?? rid,
    ...(source !== 'desecrated' && rm.groups && rm.groups.length > 1 ? { families: rm.groups } : {}),
    tags: rm.implicit_tags || [],
    text: templateFixedRoll(cleanText(shown), tiers),
    tiers,
  };
}

/**
 * Build every jewel from RePoE and the emotions table. Pure: returns what would be written.
 * @returns {{ mods: Map<string, object>, bases: object[], unmatched: string[] }}
 */
export function buildJewels(repoeMods, repoeBases, emotionTable, tradeWords = new Set()) {
  const mods = new Map();
  const bases = [];
  const unmatched = [];
  // What an emotion can add when the jewel's own pool has no match: a crafted-only mod (weight 0 on every
  // jewel: `CraftedJewel…`, the radius transforms), or a jewel mod that only OTHER jewels roll (Liquid
  // Disgust gives an Emerald the Sapphire's "Life on Kill"). Either is placed, never rolled, on this one.
  const craftedOnly = Object.entries(repoeMods)
    .filter(([rid, rm]) => /^(?:Crafted)?Jewel/.test(rid) && !CONTEMPT_MODS.has(rid) && rm.domain === 'misc'
      && (rm.generation_type === 'prefix' || rm.generation_type === 'suffix'));
  /** A mod some jewel rolls gets its own id when an emotion places it as crafted, so the sources never mix. */
  const rolled = (rm) => (rm.spawn_weights ?? []).some((w) => w.weight > 0);
  // Contempt's two mods are shipped in no pool — the solver plays them as its "+1 allowed" axis — so that
  // a real jewel holding one (a played-out craft) can be read: what it is, its side, and its family.
  for (const rid of CONTEMPT_MODS) {
    const rm = repoeMods[rid];
    // Each its own family: RePoE groups the two (one per jewel), which as a family would tie a prefix to a
    // suffix; the one-at-a-time rule is the crafted axis's.
    if (rm) mods.set(`Jewels/${rid}`, { ...modFrom(rid, rm, 'perfect_essence', 'Potent Liquid Contempt'), family: rid });
  }
  for (const [baseId, { meta, contempt }] of Object.entries(JEWELS)) {
    const rb = repoeBases[meta];
    if (!rb) throw new Error(`RePoE has no ${meta}`);
    const tags = new Set(rb.tags);
    const radius = tags.has('radius_jewel');
    const pools = { prefixes: [], suffixes: [] };
    const carved = { prefixes: [], suffixes: [] };
    for (const [rid, rm] of Object.entries(repoeMods)) {
      if (rm.generation_type !== 'prefix' && rm.generation_type !== 'suffix') continue;
      if (rm.domain !== 'misc' && rm.domain !== 'desecrated') continue;
      if (rm.is_essence_only || weightOn(rm, tags) <= 0) continue;
      const source = rm.domain === 'desecrated' ? 'desecrated' : 'normal';
      const into = source === 'desecrated' ? carved : pools;
      const id = `Jewels/${rid}`;
      (rm.generation_type === 'prefix' ? into.prefixes : into.suffixes).push(id);
      if (!mods.has(id)) mods.set(id, modFrom(rid, rm, source, undefined, radius ? radiusText(rm.text, tradeWords) : rm.text));
    }
    const name = rb.name;
    // LIQUID EMOTIONS: "Removes a random modifer and Augments a Rare Basic (or Time-Lost) Jewel with a new
    // guaranteed Crafted modifier" — a Perfect Essence by mechanic. Each one names, per jewel, the modifier
    // it adds: matched by text to this jewel's own pool first, then to the crafted-only mods, which join the
    // jewel's essence pool (source `perfect_essence`: never rolled, only ever placed). Contempt's two are
    // its own move, not a target.
    const emotions = {};
    const pairedEmotions = [];
    const essence = { prefixes: [], suffixes: [] };
    for (const [emotion, rows] of Object.entries(emotionTable)) {
      // An emotion with a prefix line AND a suffix line for one jewel (Potent Liquid Ferocity) adds one of
      // the two, 50/50 between the sides with room (the maintainer, 2026-11-16): both mods are mapped, and
      // the base lists it in `pairedEmotions` so the solver plays it as that. Any other shape is left out.
      const mine = rows.filter(([jewel]) => jewel === name);
      const pair = mine.length === 2 && mine.some(([, sd]) => sd === 'prefix') && mine.some(([, sd]) => sd === 'suffix');
      if (mine.length > 1 && emotion !== contempt && !pair) {
        unmatched.push(`${emotion} → ${name}: adds one of ${mine.length} mods in a way not modelled`);
        continue;
      }
      if (pair && emotion !== contempt) pairedEmotions.push(emotion);
      for (const [jewel, side, text] of rows) {
        if (jewel !== name || emotion === contempt) continue;
        const pool = side === 'prefix' ? pools.prefixes : pools.suffixes;
        let hit = pool.find((id) => shape(mods.get(id).text) === shape(text));
        if (!hit) {
          // A Time-Lost jewel's mods are the radius ones (`JewelRadius…`, `CraftedJewelRadius…`), a basic jewel's the rest.
          const c = craftedOnly.find(([rid, rm]) => rm.generation_type === side && /Radius/.test(rid) === radius
            && shape(cleanText(rm.text)) === shape(text));
          if (c) {
            hit = rolled(c[1]) ? `Jewels/Emotion_${c[0]}` : `Jewels/${c[0]}`;
            // The emotion's own line (poe2db) says which passives a Time-Lost one grants it to.
            const lead = LEAD.exec(text)?.[0];
            const shown = lead ? `${lead.charAt(0).toUpperCase()}${lead.slice(1)}${c[1].text}` : radius ? radiusText(c[1].text, tradeWords) : c[1].text;
            if (!mods.has(hit)) mods.set(hit, { ...modFrom(c[0], c[1], 'perfect_essence', emotion, shown), id: hit });
            const list = side === 'prefix' ? essence.prefixes : essence.suffixes;
            if (!list.includes(hit)) list.push(hit);
          }
        }
        if (hit && !emotions[hit]) emotions[hit] = emotion;
        else if (!hit) unmatched.push(`${emotion} → ${name} ${side}: ${text}`);
      }
    }
    bases.push({
      id: baseId, name, bases: [name], category: 'Jewels', class: 'Jewel', limits: LIMITS, assumedWeights: true,
      emotions, contempt, ...(pairedEmotions.length ? { pairedEmotions } : {}),
      pools: { normal: pools, desecrated: carved, essence },
    });
  }
  return { mods, bases, unmatched };
}

/** The pinned Exiled Exchange 2 commit gear_trade_stats.mjs reads, for the Time-Lost wordings. */
const EE2_URL = 'https://raw.githubusercontent.com/Kvan7/Exiled-Exchange-2/572c1925e4737d2c5f79143d03280df9660c1d8f/renderer/public/data/en/stats.ndjson';

if (process.argv[1] && fileURLToPath(import.meta.url) === process.argv[1]) {
  const res = await fetch(EE2_URL);
  if (!res.ok) throw new Error(`EE2 stats.ndjson: HTTP ${res.status}`);
  const tradeWords = new Set((await res.text()).split(/\r?\n/).filter((l) => l.trim()).map((l) => words(JSON.parse(l).ref)));
  const { mods, bases, unmatched } = buildJewels(
    load(join(REPOE, 'repoe_mods.json')), load(join(REPOE, 'repoe_base_items.json')),
    load(join(ROOT, 'data/jewels/emotions.json')).emotions, tradeWords);
  const modsFile = load(join(PATCH, 'mods.json'));
  modsFile.mods = [...modsFile.mods.filter((m) => !m.id.startsWith('Jewels/')), ...mods.values()];
  modsFile.count = modsFile.mods.length;
  const basesFile = load(join(PATCH, 'base_items.json'));
  basesFile.items = [...basesFile.items.filter((b) => b.category !== 'Jewels'), ...bases];
  basesFile.count = basesFile.items.length;
  writeFileSync(join(PATCH, 'mods.json'), `${JSON.stringify(modsFile, null, 2)}\n`);
  writeFileSync(join(PATCH, 'base_items.json'), `${JSON.stringify(basesFile, null, 2)}\n`);
  for (const u of unmatched) console.log(`  not modelled: ${u}`);
  console.log(`jewels: ${bases.length} bases, ${mods.size} mods`);
  for (const b of bases) {
    console.log(`  ${b.id} ${b.pools.normal.prefixes.length}p/${b.pools.normal.suffixes.length}s, `
      + `carved ${b.pools.desecrated.prefixes.length}p/${b.pools.desecrated.suffixes.length}s, `
      + `crafted-only ${b.pools.essence.prefixes.length}p/${b.pools.essence.suffixes.length}s, ${Object.keys(b.emotions).length} emotions`);
  }
}
