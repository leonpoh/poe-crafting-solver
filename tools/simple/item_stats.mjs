// Each base's own numbers (weapon damage, attack time, critical hit chance, armour, evasion, energy shield,
// Runic Ward, block) and, for every modifier that changes them, which of its rolled values goes where — so the
// item box can show the stats the game prints at the top of an item: Physical Damage, Attacks per Second,
// damage per second, Armour… The formula itself is in packages/engine/src/itemStats.ts; this file is only data.
//
// Usage: node tools/simple/item_stats.mjs <repoe_base_items.json> <repoe_mods.json>
//        (fetch them from https://repoe-fork.github.io/poe2/base_items.json and .../mods.json)
// Reads:  data/patches/0.5.0/base_items.json (which bases the planner offers) and mods.json (each tier's stat
//         ids, `tiers[].stats`, which the browser's copy does not carry — hence a generated file).
// Writes: data/simple/item_stats.json
//
// A base name RePoE lists more than once with DIFFERENT numbers (13 of them on 2026-12-05, mostly Runeforged and
// Runemastered variants, and "Ascetic Garb" / "Ornate Buckler" with a lower-level twin) is left out and listed under
// `ambiguous`: the box shows no stats for it rather than guess which one the player holds.
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const [src, modsSrc] = process.argv.slice(2);
if (!src || !modsSrc) { console.error('usage: node tools/simple/item_stats.mjs <repoe_base_items.json> <repoe_mods.json>'); process.exit(1); }
const repoe = JSON.parse(readFileSync(src, 'utf8'));
const repoeMods = JSON.parse(readFileSync(modsSrc, 'utf8'));
const groups = JSON.parse(readFileSync('data/patches/0.5.0/base_items.json', 'utf8')).items;
const ourMods = JSON.parse(readFileSync('data/patches/0.5.0/mods.json', 'utf8')).mods;

/** Every LOCAL stat that moves a number the box shows, and the key(s) it adds to (itemStats.ts `StatKey`). A hybrid
 *  "increased Armour and Evasion" adds to both. Global stats ("Adds # to # Fire damage to Attacks" on gloves) are
 *  not here: the game does not print them in an item's own numbers. */
const LOCAL = {
  local_minimum_added_physical_damage: ['physMin'], local_maximum_added_physical_damage: ['physMax'],
  local_minimum_added_fire_damage: ['fireMin'], local_maximum_added_fire_damage: ['fireMax'],
  local_minimum_added_cold_damage: ['coldMin'], local_maximum_added_cold_damage: ['coldMax'],
  local_minimum_added_lightning_damage: ['lightningMin'], local_maximum_added_lightning_damage: ['lightningMax'],
  local_minimum_added_chaos_damage: ['chaosMin'], local_maximum_added_chaos_damage: ['chaosMax'],
  'local_physical_damage_+%': ['physInc'],
  'local_attack_speed_+%': ['speedInc'],
  local_critical_strike_chance: ['crit'],
  'local_critical_strike_chance_+%': ['critInc'],
  local_base_physical_damage_reduction_rating: ['armour'],
  local_base_evasion_rating: ['evasion'],
  local_energy_shield: ['es'],
  local_ward: ['ward'],
  'local_physical_damage_reduction_rating_+%': ['armourInc'],
  'local_evasion_rating_+%': ['evasionInc'],
  'local_energy_shield_+%': ['esInc'],
  'local_armour_and_evasion_+%': ['armourInc', 'evasionInc'],
  'local_armour_and_energy_shield_+%': ['armourInc', 'esInc'],
  'local_evasion_and_energy_shield_+%': ['evasionInc', 'esInc'],
  'local_armour_and_evasion_and_energy_shield_+%': ['armourInc', 'evasionInc', 'esInc'],
  'local_block_chance_+%': ['blockInc'],
};
const ELEMENTS = ['fire', 'cold', 'lightning', 'chaos'];

// ---- which bases, and their numbers ---------------------------------------------------------------------
const groupOf = new Map(groups.flatMap((g) => (g.bases ?? []).map((n) => [n, g.id])));
/** The defences a base family's attribute names: "Helmets_str_int" -> armour + energy shield. */
const defencesOf = (id) => {
  if (!/^(Body_Armours|Boots|Gloves|Helmets|Shields)/.test(id)) return undefined;
  const s = new Set();
  if (/_str/.test(id)) s.add('armour');
  if (/dex/.test(id)) s.add('evasion');
  if (/int/.test(id)) s.add('energy_shield');
  return s;
};
const val = (p) => (p && typeof p === 'object' ? p.min : p);

/** One RePoE base entry as the numbers this app shows, its hidden weapon implicits folded in. */
function numbersOf(item) {
  const p = item.properties ?? {};
  const out = {};
  if (Number.isFinite(p.attack_time)) {
    let phys = [p.physical_damage_min ?? 0, p.physical_damage_max ?? 0];
    const ele = {};
    for (const id of item.implicits ?? []) {
      for (const st of repoeMods[id]?.stats ?? []) {
        // Hidden implicits the game prints as part of the base's damage, never as a line:
        //   "…_hidden_added_minimum_lightning_damage" — a Crackling Quarterstaff's own 1–35 Lightning Damage;
        //   "…_hidden_%_base_damage_is_fire" — a Smithing Hammer's base damage, half of it Fire.
        const added = /^local_weapon_implicit_hidden_added_(minimum|maximum)_(\w+)_damage$/.exec(st.id);
        if (added) {
          const e = (ele[added[2]] ??= [0, 0]);
          e[added[1] === 'minimum' ? 0 : 1] += st.min;
          continue;
        }
        const conv = /^local_weapon_implicit_hidden_%_base_damage_is_(\w+)$/.exec(st.id);
        if (conv) {
          // Both halves rounded down, as Path of Building's base export has them (a Smithing Hammer's 11–18 is
          // 5–9 Physical and 5–9 Fire).
          const share = st.min / 100;
          const e = (ele[conv[1]] ??= [0, 0]);
          e[0] += Math.floor(phys[0] * share);
          e[1] += Math.floor(phys[1] * share);
          phys = [Math.floor(phys[0] * (1 - share)), Math.floor(phys[1] * (1 - share))];
        }
      }
    }
    if (phys[1] > 0) out.phys = phys;
    for (const e of ELEMENTS) if (ele[e] && ele[e][1] > 0) out[e] = ele[e];
    out.attackTime = p.attack_time;
    out.crit = p.critical_strike_chance / 100;
  }
  if (val(p.armour)) out.armour = val(p.armour);
  if (val(p.evasion)) out.evasion = val(p.evasion);
  if (val(p.energy_shield)) out.es = val(p.energy_shield);
  if (val(p.ward)) out.ward = val(p.ward);
  if (Number.isFinite(p.block) && p.block > 0) out.block = p.block;
  return out;
}

// A name shared by several attribute variants (a Runeforged body armour comes in each pairing) keeps the variants
// with exactly the family's own defences; failing that, those with no defence outside them (a base whose only
// defence is Runic Ward).
const DEFENCES = ['armour', 'evasion', 'energy_shield'];
const byName = new Map();
for (const item of Object.values(repoe)) {
  if (item.domain !== 'item' || item.release_state !== 'released' || !groupOf.has(item.name)) continue;
  byName.set(item.name, [...(byName.get(item.name) ?? []), item]);
}
const candidates = new Map();
for (const [name, items] of byName) {
  const want = defencesOf(groupOf.get(name));
  const has = (item) => DEFENCES.filter((k) => !!val(item.properties?.[k]));
  const exact = want ? items.filter((i) => has(i).length === want.size && has(i).every((k) => want.has(k))) : items;
  const within = want ? items.filter((i) => has(i).every((k) => want.has(k))) : items;
  const keep = exact.length ? exact : within;
  if (keep.length) candidates.set(name, keep.map(numbersOf));
}
const bases = {};
const ambiguous = [];
for (const [name, list] of candidates) {
  const distinct = new Set(list.map((n) => JSON.stringify(n)));
  if (distinct.size > 1) { ambiguous.push(name); continue; }
  if (Object.keys(list[0]).length) bases[name] = list[0];
}

// A name a patch dropped from the game's files stays in our lists, so it keeps the numbers the last run gave it.
if (existsSync('data/simple/item_stats.json')) {
  const last = JSON.parse(readFileSync('data/simple/item_stats.json', 'utf8')).bases;
  for (const name of groupOf.keys()) if (!byName.has(name) && last[name]) bases[name] = last[name];
}

// ---- which rolled value of which modifier goes where ----------------------------------------------------
const mods = {};
for (const m of ourMods) {
  const stats = m.tiers[0]?.stats ?? [];
  if (!stats.some((s) => LOCAL[s])) continue;
  // The value at range i is stat i (the record's shape). Nearly every modifier has the same stats on every tier,
  // stored once; a few (a soul rune's mod gives Spirit on one tier and Mana on the next) list them per tier, in the
  // record's tier order.
  const keysOf = (t) => (t.stats ?? []).map((s) => LOCAL[s] ?? null);
  const same = m.tiers.every((t) => JSON.stringify(t.stats ?? []) === JSON.stringify(stats));
  if (m.tiers.some((t) => t.ranges.length !== (t.stats ?? []).length)) throw new Error(`${m.id}: a tier's ranges and stats differ in count`);
  mods[m.id] = same ? keysOf(m.tiers[0]) : { byTier: m.tiers.map(keysOf) };
}

// Essence and desecrated modifiers carry no stat ids in the record (only normal ones were imported with them), but
// the game words a local modifier the same way whichever way it was rolled: "Adds # to # Fire Damage" from an
// Essence of Flames is the bow's own local prefix. Such a modifier borrows its slots line by line from the normal
// one-line modifiers with the same words: on the same base family first, else on any (a local wording is local
// everywhere). A hybrid ("+# to Accuracy Rating" / "#% increased Attack Speed") borrows each line's. A line no
// normal modifier words the same way leaves the whole modifier out, never guessed.
const lineSlots = new Map();
for (const m of ourMods) {
  const stats = m.tiers[0]?.stats ?? [];
  if (!stats.length || m.text.includes('\n')) continue;
  if (m.tiers.some((t) => JSON.stringify(t.stats ?? []) !== JSON.stringify(stats) || t.ranges.length !== stats.length)) continue;
  const slots = stats.map((st) => LOCAL[st] ?? null);
  const fam = m.id.split('/')[0];
  if (!lineSlots.has(`${fam}|${m.text}`)) lineSlots.set(`${fam}|${m.text}`, slots);
  if (!lineSlots.has(`*|${m.text}`)) lineSlots.set(`*|${m.text}`, slots);
}
let borrowed = 0;
for (const m of ourMods) {
  if (mods[m.id] || (m.tiers[0]?.stats ?? []).length) continue;
  const fam = m.id.split('/')[0];
  const parts = m.text.split('\n').map((line) => lineSlots.get(`${fam}|${line}`) ?? lineSlots.get(`*|${line}`));
  if (parts.some((x) => x === undefined)) continue;
  const slots = parts.flat();
  if (!slots.some((k) => k)) continue;
  // Only where each tier rolls one value per slot: an Essence of Electricity's "Adds 1 to # Lightning Damage" records
  // one range for two stats, and is left out rather than read one place off.
  if (m.tiers.every((t) => t.ranges.length === slots.length)) { mods[m.id] = slots; borrowed++; }
}

const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
mkdirSync('data/simple', { recursive: true });
writeFileSync('data/simple/item_stats.json', `${JSON.stringify({
  source: 'https://repoe-fork.github.io/poe2/base_items.json (bases) + data/patches/0.5.0/mods.json (which stat each rolled value is)',
  bases: sorted(bases),
  ambiguous: ambiguous.sort(),
  mods: sorted(mods),
})}\n`);
const missing = [...groupOf.keys()].filter((n) => !candidates.has(n));
console.log(`${Object.keys(bases).length} bases with numbers, ${ambiguous.length} ambiguous, ${missing.length} not found (${missing.join(', ')}); ${Object.keys(mods).length} modifiers move a shown number (${borrowed} by their words)`);
