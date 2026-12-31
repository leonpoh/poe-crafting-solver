// The general weapon desecrated mods on a trap. Idempotent: a wording the trap already has is left alone.
//
// WHAT THE GAME SAYS. In 1.0 every trap base carries the tags `two_hand_weapon, weapon` (RePoE-fork base_items,
// read 2026-12-17), and six desecrated mods spawn on `weapon` (RePoE ids `AbyssModGenWeapon*`: Fire, Cold and
// Lightning Penetration, Spirit Reservation Efficiency, skill Mana costs converted to Life, Cost Efficiency of
// Attacks), first spawn-list match, the game's rule. poe2db's 1.0 trap page lists only the 12 trap mods, so
// apply_pools.mjs (which reads poe2db) leaves the six out, while every sword, dagger and other weapon page lists
// them. Not seen on a real trap in game: the maintainer's call (2026-12-17) to follow the game files.
//
// HOW. For each desecrated-domain RePoE mod that spawns on a trap base and whose wording no trap row has, the row
// another weapon class already ships for that wording (same text, ranges, tags and the 2,500 assumed weight
// apply_pools.mjs gives every desecrated tier) is copied as `Traps/<the same field>`, and added to the Traps pool.
// Its trade search (data/trade/gear-stats.json) is the donor's, the same wording's: gear_trade_stats.mjs, run after,
// writes the same entry.
//
// Usage: node tools/refresh/apply_trap_desecrated.mjs [repoeDir=tools/refresh/cache]
// Reads:  data/patches/0.5.0/{mods,base_items}.json, <repoeDir>/repoe_{mods,base_items}.json
// Writes: data/patches/0.5.0/{mods,base_items}.json, data/trade/gear-stats.json (the new rows' entries only)
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { cleanText, resolveWeight } from './variants.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const REPOE = process.argv[2] || join(ROOT, 'tools/refresh/cache');
const PATCH = join(ROOT, 'data/patches/0.5.0');
const load = (path) => JSON.parse(readFileSync(path, 'utf8'));

/** The weapon classes whose shipped desecrated rows a trap's missing ones are copied from, in order. */
const DONORS = ['Daggers', 'OneHand_Swords', 'TwoHand_Swords', 'Crossbows', 'Bows', 'Spears'];

/** A RePoE or shipped wording, compared without its numbers or markup. */
const wording = (t) => (cleanText(t) ?? '').replace(/\s+/g, ' ').trim().toLowerCase();

export function trapDesecrated(mods, bases, repoeMods, repoeBases, trade) {
  const trapTags = Object.values(repoeBases).find((b) => b.item_class === 'TrapTool')?.tags;
  if (!trapTags) throw new Error('no trap base in RePoE');
  const trap = bases.items.find((b) => b.id === 'Traps');
  if (!trap) throw new Error('no Traps row');
  const byId = new Map(mods.mods.map((m) => [m.id, m]));
  const have = new Set([...trap.pools.desecrated.prefixes, ...trap.pools.desecrated.suffixes].map((id) => wording(byId.get(id)?.text)));
  // The trap's own mods (first match on `trap`) are poe2db's 12, already shipped under its wording: only the ones that
  // reach a trap through another tag (`weapon`) are looked at here.
  const firstTag = (m) => (m.spawn_weights || []).find((w) => trapTags.includes(w.tag))?.tag;
  const spawning = Object.values(repoeMods).filter((m) => m.domain === 'desecrated' && resolveWeight(m, trapTags) > 0 && firstTag(m) !== 'trap');
  const added = [];
  for (const rm of spawning) {
    const w = wording(rm.text);
    if (!w || have.has(w)) continue;
    const donor = DONORS.map((c) => bases.items.find((b) => b.id === c))
      .flatMap((b) => (b ? [...b.pools.desecrated.prefixes, ...b.pools.desecrated.suffixes] : []))
      .map((id) => byId.get(id)).find((m) => m && wording(m.text) === w);
    if (!donor) throw new Error(`no weapon row to copy for "${rm.text}"`);
    const id = `Traps/${donor.id.split('/')[1]}`;
    mods.mods.push({ ...donor, id });
    if (trade && donor.id in trade.mods) trade.mods[id] = trade.mods[donor.id];
    trap.pools.desecrated[donor.type === 'prefix' ? 'prefixes' : 'suffixes'].push(id);
    have.add(w);
    added.push(id);
  }
  return added;
}

if (process.argv[1] === fileURLToPath(import.meta.url)) {
  const mods = load(join(PATCH, 'mods.json'));
  const bases = load(join(PATCH, 'base_items.json'));
  const tradePath = join(ROOT, 'data/trade/gear-stats.json');
  const trade = load(tradePath);
  const added = trapDesecrated(mods, bases, load(join(REPOE, 'repoe_mods.json')), load(join(REPOE, 'repoe_base_items.json')), trade);
  mods.count = mods.mods.length;
  writeFileSync(join(PATCH, 'mods.json'), `${JSON.stringify(mods, null, 2)}\n`);
  writeFileSync(join(PATCH, 'base_items.json'), `${JSON.stringify(bases, null, 2)}\n`);
  if (added.length) writeFileSync(tradePath, `${JSON.stringify(trade)}\n`);
  console.log(`trap desecrated: ${added.length} general weapon rows (${added.join(', ')})`);
}
