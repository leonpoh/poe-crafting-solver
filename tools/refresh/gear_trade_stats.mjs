#!/usr/bin/env node
// Map every gear modifier to the official trade site's stat ids, so the planner can hand a player a
// search for any item it shows — the finished item, and every item it suggests buying instead. Writes
// data/trade/gear-stats.json; idempotent. The tablet twin is tablet_trade_stats.mjs.
//
// WHERE THE IDS COME FROM. The same pinned commit of Exiled Exchange 2's `stats.ndjson` (MIT) the tablet
// file reads: the game's stat ids and wordings against the trade site's ids. Nothing fetches the trade
// site itself (GGG's Terms of Use forbid that); a player clicking the finished link is not us.
//
// ONE FILTER PER LINE of the modifier's text, and each `#` in a line takes the next of the tier's value
// ranges — so "Adds # to # Cold Damage" takes two, and is searched on their average, the way the trade
// site filters it. A line resolves to a trade stat by the game stat id where the modifier carries one
// (normal modifiers do) and by its wording otherwise: Essence, Perfect Essence and Desecrated modifiers
// ship with value ranges but no stat ids, and would have no search at all without the text.
//
// Each stat keeps the trade ids of every way the modifier can sit on an item: explicit, desecrated, fractured,
// crafted. A search for "this modifier" asks for the explicit one, which finds them all. Where EE2 folds
// two stats into one row (local and global Attack Speed) the entry is marked `ambiguous`: the search
// asks for either, which the item category keeps honest. A "reduced" line keeps its sign on the trade site (`sense`
// below), so its tier can be asked for.
//
// Keyed by MODIFIER because the browser never gets the stat ids (shipModsFile drops them), and the
// planner asks per modifier anyway. Rows are shared: `mods[id]` lists `[row, firstRange, ranges]`, one
// per line, `null` for a line with no trade stat.
//
// Usage: node tools/refresh/gear_trade_stats.mjs
// Reads:  data/patches/0.5.0/mods.json (+ the pinned EE2 file over the network)
// Writes: data/trade/gear-stats.json

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const EE2_COMMIT = '7c24537776533fa5a3af2afd9916cdb060f73c00';
const EE2_URL = `https://raw.githubusercontent.com/Kvan7/Exiled-Exchange-2/${EE2_COMMIT}/renderer/public/data/en/stats.ndjson`;
// `explicit` finds the modifier in EVERY form, summed over them; the others find that form alone (tried on the trade
// site, 2026-12-30: src/lib/tradeLink.ts, "How the trade site reads a search").
const KINDS = ['explicit', 'desecrated', 'fractured', 'crafted'];
/**
 * Lines Exiled Exchange 2 has no stat for, by the ids the trade site's own filter list shows (read 2026-12-30 off its
 * search page): `[wording, stat number, forms]`.
 */
const READ_BY_HAND = [
  ['Mark of the Abyssal Lord', '335885735', ['explicit', 'fractured', 'crafted']],
  ['#% increased Effect of Puppet Master', '2692607668', ['explicit', 'fractured']],
  ['Allies in your Presence Regenerate # Rage per second if you have gained Rage Recently', '678416802', ['explicit', 'fractured']],
  ['Notable Passive Skills in Radius also grant #% increased Slowing Potency of Debuffs on You', '2580617872', ['explicit', 'desecrated', 'fractured'], 'Notable Passive Skills in Radius also grant #% reduced Slowing Potency of Debuffs on You'],
];

/** Squash a wording to what the two sources agree on: no numbers, no signs, no singular/plural. */
const norm = (text) => (text ?? '')
  .replace(/\(-?\d+(?:\.\d+)?--?\d+(?:\.\d+)?\)/g, '#')
  .replace(/[+-]?(?<![\w#])\d+(?:\.\d+)?/g, '#')
  .replace(/\+#/g, '#')
  .replace(/\ban additional\b/gi, '# additional')
  .replace(/s(?=\s|$)/gi, '')
  .replace(/\s+/g, ' ')
  .trim()
  .toLowerCase();

const res = await fetch(EE2_URL);
if (!res.ok) throw new Error(`EE2 stats.ndjson: HTTP ${res.status}`);
const byStat = new Map();
const hasExplicit = (row) => (row.trade?.ids?.explicit ?? []).length > 0;
/**
 * Since 1.0 the file keeps stats that share a wording (local and global Accuracy) in one line, `{ resolve, stats }`,
 * where it used to fold them into one row. They are folded here again, each wording's ids together, so the search asks
 * for either; every one of their game stat ids finds the folded row. A map's stat that shares a gear stat's wording
 * ("#% increased Rarity of Items found") is left out: no gear has it.
 */
const folded = (line) => {
  if (!line.stats) return hasExplicit(line) ? [line] : [];
  const byRef = new Map();
  for (const row of line.stats.filter((r) => r && hasExplicit(r) && !r.fromAreaMods)) {
    const seen = byRef.get(row.ref);
    if (!seen) { byRef.set(row.ref, { ...row, statIds: [row.id], trade: { ...row.trade, ids: { ...row.trade.ids } } }); continue; }
    seen.statIds.push(row.id);
    seen.matchers = [...(seen.matchers ?? []), ...(row.matchers ?? [])];
    for (const [kind, ids] of Object.entries(row.trade.ids)) seen.trade.ids[kind] = [...new Set([...(seen.trade.ids[kind] ?? []), ...ids])];
  }
  return [...byRef.values()];
};
const ee2 = (await res.text()).split('\n').filter((l) => l.trim()).flatMap((l) => folded(JSON.parse(l)));
/** Wording → [row, negated]: a "reduced" matcher is the same stat, searched as a negative number. */
const byText = new Map();
for (const row of ee2) {
  for (const id of row.statIds ?? [row.id]) if (id && !byStat.has(id)) byStat.set(id, row);
  for (const m of [{ string: row.ref }, ...(row.matchers ?? [])]) {
    const key = norm(m.string);
    if (key && !byText.has(key)) byText.set(key, [row, m.negate === true]);
  }
}

/** Whether a row words its stat the way this line does. */
const words = (row, line) => [{ string: row.ref }, ...(row.matchers ?? [])].some((m) => norm(m.string) === norm(line));

for (const [ref, stat, kinds, negated] of READ_BY_HAND) {
  const row = { ref, trade: { ids: Object.fromEntries(kinds.map((k) => [k, [`${k}.stat_${stat}`]])) } };
  if (!byText.has(norm(ref))) byText.set(norm(ref), [row, false]);
  if (negated && !byText.has(norm(negated))) byText.set(norm(negated), [row, true]);
}

const modsFile = JSON.parse(readFileSync(join(ROOT, 'data/patches/0.5.0/mods.json'), 'utf8'));
const mods = (Array.isArray(modsFile) ? modsFile : Object.values(modsFile.mods ?? modsFile))
  .filter((m) => !m.id.startsWith('Tablets/'))
  .sort((a, b) => (a.id < b.id ? -1 : 1));

const rows = [];
const rowIndex = new Map();
/**
 * The numbers of a stat the trade site lists once per OPTION ("Upgrades Radius to Large" is `…stat_3891355829|2`): the
 * one a line words, or every one it lists ("Legacy of Amethyst, Basalt, … or Topaz"). The bare id is no stat there.
 */
const optionsOf = (row, line) => {
  if (!row.trade.option) return [undefined];
  const own = row.matchers.filter((m) => m.string === line);
  return (own.length > 0 ? own : row.matchers).map((m) => m.value).sort((a, b) => a - b);
};
const rowOf = (row, line) => {
  const options = optionsOf(row, line);
  const key = `${row.ref}|${row.id ?? ''}|${options.join()}`;
  if (!rowIndex.has(key)) {
    rowIndex.set(key, rows.length);
    rows.push({
      ids: [...new Set(KINDS.flatMap((k) => (row.trade.ids[k] ?? []).flatMap((id) => options.map((o) => (o === undefined ? id : `${id}|${o}`)))))],
      ...(row.trade.ids.explicit.length > 1 ? { ambiguous: true } : {}),
    });
  }
  return rowIndex.get(key);
};

const out = {};
const unmatched = [];
let lines = 0;
let found = 0;
for (const m of mods) {
  const tier = m.tiers[m.tiers.length - 1];
  const stats = tier.stats ?? [];
  let next = 0;
  const filters = [];
  const printedLines = (m.text ?? '').split('\n');
  // The text is written from the LOWEST tier, so a number that tier rolls fixed prints as a number, not
  // a `#`: Lightning's "Adds 1 to # Lightning Damage" (T1 rolls 1–19 to 310–358), or the "5% increased
  // Light Radius" before "+# to Accuracy Rating". Counting only the `#`s then reads the wrong range, and
  // the next line the wrong stat. Where every number in the text, fixed or not, lines up one to one with
  // the tier's ranges, each number takes a range; otherwise only the `#`s do, as before.
  const hashes = (line) => (line.match(/#/g) ?? []).length;
  // "Loads an additional bolt" is a number too: the best tier loads 2.
  const numbers = (line) => (line.match(/#|(?<![\w#.])\d+(?:\.\d+)?|\b(?:Loads|Fire|Empower) an(?= additional\b)/g) ?? []).length;
  const countOf = printedLines.reduce((a, l) => a + numbers(l), 0) === tier.ranges.length ? numbers : hashes;
  for (let at = 0; at < printedLines.length; at++) {
    // One stat worded over two lines ("… to gain an" / "additional Elemental Infusion …") is one filter.
    const both = printedLines.slice(at, at + 2).join('\n');
    const wrapped = at + 1 < printedLines.length && byText.has(norm(both));
    const printed = wrapped ? both : printedLines[at];
    if (wrapped) at++;
    const count = countOf(printed);
    // An Essence's attribute modifier prints as "Strength, Dexterity or Intelligence"; its id says which.
    const attribute = /(Strength|Dexterity|Intelligence)$/.exec(m.id)?.[1];
    const line = attribute ? printed.replace('Strength, Dexterity or Intelligence', attribute) : printed;
    const first = next;
    next += count;
    lines++;
    // By stat id where the modifier has them and they line up with its ranges; by wording otherwise.
    // A Time-Lost jewel's line grants a plain stat to the passives in its radius: the trade site lists it
    // under its own wording, never the plain stat's id, so it goes by wording.
    const byId = stats.length === tier.ranges.length && !/Passive Skills in Radius also grant/.test(line)
      ? byStat.get(stats[first]) : undefined;
    // A few modifiers in the data are several stats under one text, a different one per tier (one
    // Medved's tier grants Spirit, the other maximum Mana, both printed "+# to Spirit"). One trade stat
    // would be wrong for some tier, so the line gets none: the search drops it and says it is looser.
    const statAt = (t) => (t.stats ?? [])[first];
    if (stats.length === tier.ranges.length && m.tiers.some((t) => statAt(t) !== stats[first])) {
      filters.push(null); unmatched.push(`${m.id}: ${line} (a different stat per tier)`); continue;
    }
    // Lines with no number take no range, so two of them ("Your Sand Disks are Vampiric" / "Trigger Blood Pool when your
    // Sand Disks expire") both read the first stat: a row worded otherwise gives way to the one with the line's own words.
    const worded = byText.get(norm(line));
    const hit = byId && (count > 0 || !worded || words(byId, line)) ? [byId, false] : worded;
    // A fixed line ("30% increased Movement Speed") has no range to filter on: searched by presence.
    if (!hit) { filters.push(null); unmatched.push(`${m.id}: ${line}`); continue; }
    found++;
    const row = rowOf(hit[0], line);
    // [row, firstRange, ranges, sense] — ranges 0 means "no value filter". `sense` for a line worded the other way
    // round from the trade site's stat, or one it prints as "reduced": -1, "35% reduced" is -35 there; 1, it is 35.
    const sense = hit[0].trade.inverted ? 1 : hit[1] || /\breduced\b/.test(line) && !/\breduced\b/.test(hit[0].ref) ? -1 : 0;
    const option = hit[0].trade.option === true;
    filters.push([row, first, option || count > 2 ? 0 : count, ...(sense !== 0 && count > 0 && !option ? [sense] : [])]);
  }
  out[m.id] = filters;
}

mkdirSync(join(ROOT, 'data/trade'), { recursive: true });
writeFileSync(join(ROOT, 'data/trade/gear-stats.json'), `${JSON.stringify({
  about: 'Gear modifier -> the official trade site\'s stat ids, for searches the player clicks. Built by '
    + 'tools/refresh/gear_trade_stats.mjs from Exiled Exchange 2\'s stats.ndjson (MIT, '
    + 'https://github.com/Kvan7/Exiled-Exchange-2). mods[id]: one [row, firstRange, ranges] per line of the '
    + 'modifier\'s text (null: no trade stat); ranges 0 = no value filter, 2 = the average of two; a fourth number is the sign a "reduced" line has on the '
    + 'trade site (-1: "35% reduced" is -35; 1: it is 35). '
    + 'rows[i].ambiguous: the ids cover more than one stat (local and global), so the search asks for either.',
  ee2Commit: EE2_COMMIT,
  rows,
  mods: out,
})}\n`);
console.log(`gear trade stats: ${found} of ${lines} lines over ${mods.length} modifiers, ${rows.length} trade rows`);
if (unmatched.length) console.log(`unmatched (${unmatched.length}):\n  ${unmatched.slice(0, 40).join('\n  ')}`);

// Bases the trade site does not list by name: in the game's files, on no item anyone holds. The page never shows one
// as a family's ordinary member (src/lib/plainBase.ts), since a search for it finds nothing.
const itemsRes = await fetch(EE2_URL.replace('stats.ndjson', 'items.ndjson'));
if (!itemsRes.ok) throw new Error(`EE2 items.ndjson: HTTP ${itemsRes.status}`);
const listed = new Set((await itemsRes.text()).split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l).refName));
// Listed there, but only ever a unique's own base: the trade site knows the name and never has a normal, Magic or Rare one.
// The game's files file those under a "…Unique…" path (RePoE's base_items keys). Checked on the trade site 2026-12-30:
// Ancient Visor, Ancient Mail and Aberrant Sledge have none for sale, where Broadsword (a unique's base too) has 987.
const REPOE_BASES = 'https://repoe-fork.github.io/poe2/base_items.min.json';
const repoeRes = await fetch(REPOE_BASES);
if (!repoeRes.ok) throw new Error(`RePoE base_items: HTTP ${repoeRes.status}`);
const pathsOf = new Map();
for (const [path, item] of Object.entries(await repoeRes.json())) pathsOf.set(item.name, [...(pathsOf.get(item.name) ?? []), path]);
const uniqueOnly = (name) => !/^Rune(forged|mastered) /.test(name) && (pathsOf.get(name) ?? []).length > 0
  && pathsOf.get(name).every((path) => /Unique/.test(path));
// Nor does any "…Cruel" base drop (the ones 0.x had for its second difficulty): Bound Boots, Sleek Boots, Adherent Bow and
// Adherent Leggings have none for sale at any item level (2026-12-31), the first of them the evasion boots every card and search named.
const gone = (name) => (pathsOf.get(name) ?? []).length > 0 && pathsOf.get(name).every((path) => /Cruel$/.test(path));
// The same with no such path, read by hand: a search for any normal, Magic or Rare one found nothing (2026-12-30).
const NONE_FOR_SALE = ['Abyssal Signet', 'Garment', 'Grand Regalia'];
const untraded = [...new Set(JSON.parse(readFileSync(join(ROOT, 'data/patches/0.5.0/base_items.json'), 'utf8')).items
  .flatMap((b) => b.bases ?? []).filter((n) => !listed.has(n) || uniqueOnly(n) || (!/^Rune(forged|mastered) /.test(n) && gone(n)) || NONE_FOR_SALE.includes(n)))].sort();
writeFileSync(join(ROOT, 'data/trade/untraded-bases.json'), `${JSON.stringify({
  about: 'Base items nobody can buy: the trade site does not list them by name (Exiled Exchange 2\'s items.ndjson, MIT), or they are only ever a unique\'s own base or one that no longer drops (RePoE\'s paths, and three read by hand on the trade site). Built by tools/refresh/gear_trade_stats.mjs.',
  ee2Commit: EE2_COMMIT,
  names: untraded,
}, null, 1)}\n`);
console.log(`bases not on the trade site: ${untraded.length}`);
