#!/usr/bin/env node
// The 1.0 Reforging Bench's mark currencies (Forgemarks and Bloodmarks) -> data/reforge/forgemarks.json.
//
// WHERE THEY COME FROM. The game's own `ConquerorsCurrencyTypes` table (client 1.0.0.2.3), exported with
// PyPoE beside the main 1.0 data: one row per currency, naming the item classes it can be used on, the
// highest item level it works on (0: no cap), the lowest modifier level its result can have, and — for a
// Bloodmark — the tag of the modifiers it can turn into. The art path is each currency's own base item.
// Read the column meanings from the export's SUMMARY.md: the two numbers are matched to the game's text
// ("Greater Forgemarks ... Minimum Modifier Level of 35", "Upgrading Forgemarks ... cannot be used on items
// higher than item level 35"); the basic marks' 64 is the same column, and the maintainer settled it reads
// as an item level cap (2026-12-12).
//
// WHAT THE BENCH DOES, as the game's text and the maintainer settled it (2026-12-12) — the planner's rules,
// written down here once, in docs/PRODUCT-RULES.md too:
//   - A Forgemark is put on in place of a modifier of the player's choice. Reforging turns it into a new
//     FRACTURED modifier from the item's normal pool, at or above the mark's minimum modifier level.
//   - The new modifier lands as a prefix or a suffix, wherever the item has room (not the marked side).
//   - The modifier it replaced can come back. The bench is free.
//   - An item already holding a fractured modifier cannot be marked, so an item is reforged once.
//   - A Bloodmark replaces a suffix and turns into one of its faction's Bloodforged suffixes, each as
//     likely as the next; one per item, never together with Forgemarks.
// The Upgrading Forgemarks (Crimson Copper / Leather / Silver, renamed Sanguar Resin / Thread / Oil in client 1.0.0.5.2: +1 tier, Acts 1-2 only) are left out: they
// work only on items of item level 35 or lower.
//
// Usage: node tools/refresh/apply_forgemarks.mjs <export dir>
//        (the dir holds ConquerorsCurrencyTypes.resolved.json and base_items_reforge.json)
// Writes: data/reforge/forgemarks.json

import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const dir = process.argv[2];
if (!dir) { console.error('usage: node tools/refresh/apply_forgemarks.mjs <export dir>'); process.exit(1); }
const table = JSON.parse(readFileSync(join(dir, 'ConquerorsCurrencyTypes.resolved.json'), 'utf8')).rows;
const items = JSON.parse(readFileSync(join(dir, 'base_items_reforge.json'), 'utf8'));

/** The game's item class -> this app's base category (data/patches/<patch>/base_items.json). */
const CATEGORY = {
  Bow: 'Bows', Crossbow: 'Crossbows', Dagger: 'Daggers', 'One Hand Mace': 'OneHand_Maces', 'One Hand Sword': 'OneHand_Swords',
  Warstaff: 'Quarterstaves', Quiver: 'Quivers', Sceptre: 'Sceptres', Spear: 'Spears', Staff: 'Staves', Talisman: 'Talismans',
  TrapTool: 'Traps', 'Two Hand Mace': 'TwoHand_Maces', 'Two Hand Sword': 'TwoHand_Swords', Wand: 'Wands',
  Belt: 'Belts', 'Body Armour': 'Body_Armours', Boots: 'Boots', Buckler: 'Bucklers', CrestShield: 'Shields', Targe: 'Shields',
  TowerShield: 'Shields', Focus: 'Foci', Gloves: 'Gloves', Helmet: 'Helmets', Amulet: 'Amulets', Ring: 'Rings', Jewel: 'Jewels',
};
// Classes the game lists that this app has no base for (claws, axes, flails, fishing rods).
const NO_BASE = new Set(['Claw', 'One Hand Axe', 'Two Hand Axe', 'Flail', 'FishingRod']);

/** Which mark a row is, by its base item's id: group and strength. */
const KIND = {
  ConquerorsReforgeWeaponLow: ['iron', 'base'], ConquerorsReforgeWeapon: ['iron', 'greater'], ConquerorsReforgeWeaponHigh: ['iron', 'perfect'],
  ConquerorsReforgeArmourLow: ['hide', 'base'], ConquerorsReforgeArmour: ['hide', 'greater'], ConquerorsReforgeArmourHigh: ['hide', 'perfect'],
  ConquerorsReforgeJewelleryLow: ['gold', 'base'], ConquerorsReforgeJewellery: ['gold', 'greater'], ConquerorsReforgeJewelleryHigh: ['gold', 'perfect'],
  ConquerorsReforgeJewel: ['bloodstone', 'base'],
};
const BLOOD = {
  ConquerorsReforgeKarui: 'komaki', ConquerorsReforgeEzomyte: 'eldra', ConquerorsReforgeMaraketh: 'rithva', ConquerorsReforgeVampireJewellery: 'sevira',
};

/** poe.ninja's id for a currency, by its name: "Sovereign Iron" -> sovereign-iron (a guess at its slug, logged when it misses). */
const slug = (name) => name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
const png = (dds) => dds.replace(/\.dds$/i, '.png');

const forgemarks = [];
const bloodmarks = [];
const unknown = [];
for (const row of table) {
  const id = row.Key0_BaseItemTypes.Id;
  const short = id.split('/').at(-1);
  const item = items[id];
  if (!item) throw new Error(`${id}: no base item in the export`);
  const classes = [...new Set(row.ItemClasses)];
  const missing = classes.filter((c) => !CATEGORY[c] && !NO_BASE.has(c));
  if (missing.length) throw new Error(`${item.name}: item classes with no category here: ${missing.join(', ')}`);
  const categories = [...new Set(classes.filter((c) => CATEGORY[c]).map((c) => CATEGORY[c]))].sort();
  const common = {
    name: item.name, art: png(item.visual_identity.dds_file), ninja: slug(item.name), categories,
    minModLevel: row.Unknown1, ...(row.Unknown0 > 0 ? { maxItemLevel: row.Unknown0 } : {}),
  };
  if (KIND[short]) {
    const [group, strength] = KIND[short];
    forgemarks.push({ key: `forgemark:${group}${strength === 'base' ? '' : `_${strength}`}`, group, strength, ...common });
  } else if (BLOOD[short]) {
    bloodmarks.push({ key: `bloodmark:${BLOOD[short]}`, faction: BLOOD[short], tag: row.Key1_Tags?.Id ?? row.Key1_Tags, ...common });
  } else {
    unknown.push(`${item.name} (${short})`);
  }
}

const out = {
  source: 'Path of Exile 2 client 1.0.0.2.3, table ConquerorsCurrencyTypes and each currency\'s base item (PyPoE export, 2026-12-12). '
    + 'minModLevel: the lowest modifier level the result can have. maxItemLevel: the highest item level the mark can be used on.',
  forgemarks,
  bloodmarks,
};
mkdirSync(join(ROOT, 'data/reforge'), { recursive: true });
writeFileSync(join(ROOT, 'data/reforge/forgemarks.json'), `${JSON.stringify(out, null, 1)}\n`);
console.log(`${forgemarks.length} Forgemark currencies, ${bloodmarks.length} Bloodvials; left out: ${unknown.join(', ')}`);
