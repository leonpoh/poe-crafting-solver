#!/usr/bin/env node
// Weights carried over a patch: data/weights/previous-patch.json (read by apply_weights.mjs).
//
// When a patch REPLACES a modifier with a reworded one, poe2db lists the new rows with DropChance 1 (a
// placeholder: nobody has measured them yet) while the old rows it replaces had real weights. 1.0 did this to
// crit on every martial weapon ("+#% to Critical Hit Chance" became "#% increased Critical Hit Chance": same
// tier names, same item levels) and to Spell Damage on wands and staves ("increased" became "more": same tier
// names, same levels). Left to the generic fallback each such tier would weigh 1000, making a top tier that
// weighed 125 eight times too common. So a new tier with no published weight takes the weight of the old tier
// it replaced, an ASSUMPTION (the game may have re-weighted it), marked 'previous-patch' so the app labels any
// plan aiming for it an estimate.
//
// What counts as "the tier it replaced" (on the same base row), first match wins: an old tier with the same tier
// name and item level, on a mod the new data dropped or reworded; else an old tier with the same text and item
// level; else, on the same mod id with as many tiers, the old tier of the same rank by level (1.0 moved the staff
// spell skill levels from suffix to prefix and renamed their tiers); else, on the same mod id, the old tier that
// rolls the same values (the wand's lost their +5 tier: "+3 to Level of all Fire Spell Skills" is still +3); else an old tier with the same tier name, at any item level, on a mod the new data dropped
// or reworded (1.0's focus Spell Damage kept its tier names and moved their levels). A mod takes the carry only
// when EVERY placeholder tier of it finds one (all or nothing), so no mod mixes carried and default weights. Old
// tiers count only with a real weight (poe2db or Craft of Exile), and a key that two different weights share
// carries nothing.
//
// Run once per patch, against the last shipped data of the old patch and the new data after refresh.mjs:
//   node tools/refresh/carry_weights.mjs <old mods.json> <new mods.json (unweighted refresh output)> [poe2db weighted?]
// The second file may already be weighted: only tiers still at a placeholder or with an assumed weightSource
// (anything but Craft of Exile) are looked at, so re-running it on the shipped output gives the same file.
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '../..');
const [oldPath, newPath] = process.argv.slice(2);
if (!oldPath || !newPath) { console.error('usage: carry_weights.mjs <old mods.json> <new mods.json>'); process.exit(2); }

const read = (p) => new Map(JSON.parse(readFileSync(p, 'utf8')).mods.map((m) => [m.id, m]));
const oldMods = read(oldPath);
const newMods = read(newPath);
const row = (id) => id.slice(0, id.indexOf('/'));
const real = (t) => t.weight > 1 && (t.weightSource === undefined || t.weightSource === 'craftofexile');
const open = (t) => !(t.weight > 1) || (t.weightSource !== undefined && t.weightSource !== 'craftofexile');

const byName = new Map(); // "row|name|ilvl" -> weights of old tiers on mods the new data dropped or reworded
const byText = new Map(); // "row|text|ilvl" -> weights of old tiers
const byRoll = new Map(); // "id|ranges" -> weights of old tiers of that mod id
const byNameOnly = new Map(); // "row|name" -> weights of old tiers on mods the new data dropped or reworded
const push = (m, k, w) => { if (!m.has(k)) m.set(k, new Set()); m.get(k).add(w); };
for (const [id, m] of oldMods) {
  if (m.source !== 'normal') continue;
  const replaced = !newMods.has(id) || newMods.get(id).text !== m.text;
  for (const t of m.tiers) {
    if (!real(t)) continue;
    if (replaced) push(byName, `${row(id)}|${t.name}|${t.ilvl}`, t.weight);
    if (replaced) push(byNameOnly, `${row(id)}|${t.name}`, t.weight);
    push(byText, `${row(id)}|${m.text}|${t.ilvl}`, t.weight);
    push(byRoll, `${id}|${JSON.stringify(t.ranges)}`, t.weight);
  }
}
const one = (s) => (s && s.size === 1 ? [...s][0] : undefined);
const byLevel = (tiers) => [...tiers].sort((a, b) => a.ilvl - b.ilvl);
/** The old tier of the same rank by level, when the same mod id has as many tiers, all with a real weight. */
const byRank = (id, m, t) => {
  const o = oldMods.get(id);
  if (!o || o.source !== 'normal' || o.tiers.length !== m.tiers.length || !o.tiers.every(real)) return undefined;
  return byLevel(o.tiers)[byLevel(m.tiers).indexOf(t)].weight;
};

const carried = {};
let mods = 0;
for (const [id, m] of newMods) {
  if (m.source !== 'normal') continue;
  const want = m.tiers.filter(open);
  if (want.length === 0) continue;
  const found = want.map((t) => [t, one(byName.get(`${row(id)}|${t.name}|${t.ilvl}`))
    ?? one(byText.get(`${row(id)}|${m.text}|${t.ilvl}`))
    ?? byRank(id, m, t)
    ?? one(byRoll.get(`${id}|${JSON.stringify(t.ranges)}`))
    ?? one(byNameOnly.get(`${row(id)}|${t.name}`))]);
  if (found.some(([, w]) => w === undefined)) continue;
  for (const [t, w] of found) carried[`${id}|${t.name}|${t.ilvl}`] = w;
  mods++;
}
const out = join(ROOT, 'data/weights/previous-patch.json');
mkdirSync(dirname(out), { recursive: true });
writeFileSync(out, JSON.stringify({
  source: 'Weights carried from the last 0.5.5 data to the 1.0 tiers that replace them (same base row; same tier '
    + 'name and item level on a dropped or reworded mod, else same text and item level, else the same mod id\'s tier '
    + 'of the same rank when it has as many tiers, else its tier with the same values, else the same tier name on a dropped or reworded mod), for tiers poe2db and Craft of Exile '
    + 'list only as 1. An assumption, marked weightSource "previous-patch". tools/refresh/carry_weights.mjs.',
  from: '0.5.5', to: '1.0', tiers: Object.fromEntries(Object.entries(carried).sort()),
}, null, 1) + '\n');
console.log(`carried ${Object.keys(carried).length} tiers on ${mods} mods -> ${out}`);
