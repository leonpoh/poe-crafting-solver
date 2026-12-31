// Item pictures for the simple page: game base name -> its 2D art path, and the same for the currency
// the plans use (orbs, omens, bones, essences), as RePoE (repoe-fork) exports them. The page loads
// each picture from https://repoe-fork.github.io/poe2/<path> — the same extracted game art the
// community sites show. Nothing is copied into this repo; this file only records the paths.
//
// Usage: node tools/simple/base_art.mjs <repoe_base_items.json> <repoe_mods.json>
//        (fetch them from https://repoe-fork.github.io/poe2/base_items.json and .../mods.json)
// Writes: data/simple/base_art.json (also each base's drop level, the item level it first drops at, for the
//         base picker's picture grid, and each base's implicit lines as the game prints them, for the item box.
//         An implicit with no words, a hidden stat such as a staff's base lightning damage, is left out.)
import { existsSync, readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const [src, modsSrc] = process.argv.slice(2);
if (!src || !modsSrc) { console.error('usage: node tools/simple/base_art.mjs <repoe_base_items.json> <repoe_mods.json>'); process.exit(1); }
const repoe = JSON.parse(readFileSync(src, 'utf8'));
const repoeMods = JSON.parse(readFileSync(modsSrc, 'utf8'));
/** A mod's words without RePoE's link markup ("[ElementalDamage|Elemental]" -> "Elemental"), a range low to high. */
const plain = (text) => text
  .replace(/\[([^\]|]*)\|([^\]]*)\]/g, '$2').replace(/\[([^\]]*)\]/g, '$1')
  .replace(/\((\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\)/g, (m, a, b) => (Number(a) > Number(b) ? `(${b}-${a})` : m));
const ours = JSON.parse(readFileSync('data/patches/0.5.0/base_items.json', 'utf8')).items;
const wanted = new Set(ours.flatMap((b) => b.bases ?? []));
const png = (dds) => dds.replace(/\.dds$/i, '.png');

const art = {};
const drops = {};
const implicits = {};
const currency = {};
/** Inventory cells (width, height): the game lays an item's sockets out on this grid (ItemCard.tsx). */
const size = {};
for (const item of Object.values(repoe)) {
  const name = item.name;
  const dds = item.visual_identity?.dds_file;
  if (!name || !dds || name.startsWith('[')) continue;
  if (wanted.has(name) && !art[name]) art[name] = png(dds);
  if (wanted.has(name) && !implicits[name]) {
    const lines = (item.implicits ?? []).flatMap((id) => (repoeMods[id]?.text ? plain(repoeMods[id].text).split('\n') : []));
    if (lines.length) implicits[name] = lines;
  }
  if (wanted.has(name) && !size[name] && item.inventory_width && item.inventory_height) size[name] = [item.inventory_width, item.inventory_height];
  if (wanted.has(name) && drops[name] === undefined && Number.isFinite(item.drop_level)) drops[name] = item.drop_level;
  if (!currency[name] && dds.startsWith('Art/2DItems/Currency/') && (/Orb|Omen|Jawbone|Rib|Collarbone|Cranium|Essence|Alloy|Liquid|Hinekora|Catalyst|Flux|Infuser|Whetstone|Scrap|Etcher/.test(name) || /Rune/.test(dds) || /ConquerorsofWraeclast/.test(dds))) {
    currency[name] = png(dds);
  }
}
// A name a patch dropped from the game's files (1.0.1: Runemastered Torment Jacket) stays in our lists, so it keeps the
// entries the last run gave it.
if (existsSync('data/simple/base_art.json')) {
  const last = JSON.parse(readFileSync('data/simple/base_art.json', 'utf8'));
  for (const name of wanted) {
    if (art[name]) continue;
    for (const [now, then] of [[art, last.art], [drops, last.drops], [implicits, last.implicits], [size, last.size]]) if (then[name] !== undefined) now[name] = then[name];
  }
}
const missing = [...wanted].filter((n) => !art[n]);
const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => a.localeCompare(b)));
mkdirSync('data/simple', { recursive: true });
writeFileSync('data/simple/base_art.json', `${JSON.stringify({
  source: 'https://repoe-fork.github.io/poe2/base_items.json',
  host: 'https://repoe-fork.github.io/poe2/',
  art: sorted(art),
  drops: sorted(drops),
  implicits: sorted(implicits),
  currency: sorted(currency),
  size: sorted(size),
}, null, 1)}\n`);
console.log(`${Object.keys(art).length} bases with art (${missing.length} without), ${Object.keys(currency).length} currency items, ${Object.keys(implicits).length} bases with implicit lines`);
