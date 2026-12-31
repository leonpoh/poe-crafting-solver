#!/usr/bin/env node
// What changed in the game since the last look: items and modifiers added or removed, and what trades.
//
// Two sources, because each answers a different question:
//   • RePoE (repoe-fork.github.io/poe2) is extracted from the game files: what EXISTS, with each item's
//     class and release state. An item can stay in the files long after it stops dropping.
//   • poe.ninja's exchange is what TRADES this league. A crafting item that vanished from the files' drop
//     tables vanishes here first (Greater Annulment, the Coronation and Alchemy omens all did).
// The snapshot of both is kept in data/watch/snapshot.json; each run compares against it, prepends a dated
// entry to docs/game-data-changes.md, and checks the engine's price sheet against what trades.
//
// Usage: node tools/watch/game-data.mjs [--dry-run]   (network: repoe-fork.github.io, poe.ninja)
import { readFileSync, writeFileSync, existsSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const DRY = process.argv.includes('--dry-run');
const UA = { headers: { 'User-Agent': 'POE2HTC/0.9.7 (crafting optimizer; +https://github.com/Dboire9/POE2_HTC)', Accept: 'application/json' } };
const NINJA = 'https://poe.ninja/poe2/api/economy';
/** The exchange categories crafting draws on. */
const NINJA_TYPES = ['Currency', 'Ritual', 'Essences', 'Abyss', 'Runes', 'Verisium', 'Delirium'];
/** Item classes worth tracking: crafting currency, omens, jewels, and every equipment base. */
const TRACK = (cls) => /Currency|Omen|Jewel|Essence/.test(cls) || /Armour|Boots|Gloves|Helmet|Shield|Buckler|Bow|Crossbow|Wand|Staff|Sceptre|Mace|Spear|Quarterstaff|Focus|Quiver|Amulet|Ring|Belt|Flail|Claw|Dagger|Sword|Axe|Talisman|Charm/.test(cls);

async function getJson(url) {
  const res = await fetch(url, UA);
  if (!res.ok) throw new Error(`${res.status} ${res.statusText} for ${url}`);
  return res.json();
}

async function snapshot() {
  const [items, mods] = await Promise.all([
    getJson('https://repoe-fork.github.io/poe2/base_items.json'),
    getJson('https://repoe-fork.github.io/poe2/mods.json'),
  ]);
  const files = {};
  for (const it of Object.values(items)) {
    if (!it.name || !TRACK(it.item_class ?? '')) continue;
    files[it.name] = `${it.item_class}${it.release_state && it.release_state !== 'released' ? ` (${it.release_state})` : ''}`;
  }
  // Craftable modifiers: the item domain (gear) and misc (jewels), prefixes and suffixes only.
  const modIds = Object.entries(mods)
    .filter(([, m]) => (m.domain === 'item' || m.domain === 'misc') && (m.generation_type === 'prefix' || m.generation_type === 'suffix'))
    .map(([id]) => id).sort();
  const leagues = await getJson(`${NINJA}/leagues`);
  const league = leagues[0]?.id;
  const trades = {};
  for (const type of NINJA_TYPES) {
    try {
      const r = await getJson(`${NINJA}/exchange/current/overview?league=${encodeURIComponent(league)}&type=${type}`);
      const names = new Map((r.items ?? []).map((i) => [i.id, i.name]));
      trades[type] = (r.lines ?? []).map((l) => names.get(l.id) ?? l.id).sort();
    } catch { trades[type] = null; }
  }
  return { generated: new Date().toISOString().slice(0, 10), league, files, mods: modIds, trades };
}

const diffSets = (a = [], b = []) => {
  const A = new Set(a), B = new Set(b);
  return { added: [...B].filter((x) => !A.has(x)).sort(), removed: [...A].filter((x) => !B.has(x)).sort() };
};
const list = (xs, max = 40) => (xs.length > max ? `${xs.slice(0, max).join(', ')} … and ${xs.length - max} more` : xs.join(', '));

/** The engine's priced omens that no longer trade, and traded crafting omens it doesn't price. */
function engineCheck(snap) {
  const sheet = JSON.parse(readFileSync(join(ROOT, 'data/patches/0.5.0/prices.json'), 'utf8'));
  const key = (name) => name.replace(/[^A-Za-z]/g, '');
  const traded = new Set((snap.trades.Ritual ?? []).filter((n) => /^Omen/.test(n)).map(key));
  const priced = Object.keys(sheet.omens ?? {});
  const gone = priced.filter((k) => !traded.has(k));
  const unpriced = (snap.trades.Ritual ?? []).filter((n) => /^Omen/.test(n) && !priced.includes(key(n)));
  // In the game files but not trading at all this league: the usual sign an omen was taken out of drops.
  const tradedNames = new Set(snap.trades.Ritual ?? []);
  const dormant = Object.entries(snap.files).filter(([n, cls]) => /^Omen/.test(cls) && !tradedNames.has(n)).map(([n]) => n).sort();
  return { gone, unpriced, dormant };
}

const prev = existsSync(join(ROOT, 'data/watch/snapshot.json')) ? JSON.parse(readFileSync(join(ROOT, 'data/watch/snapshot.json'), 'utf8')) : null;
const snap = await snapshot();
const lines = [`## ${snap.generated} · league ${snap.league}`, ''];
if (!prev) {
  lines.push(`First snapshot: ${Object.keys(snap.files).length} items in the game files, ${snap.mods.length} craftable modifiers, ` +
    `${Object.values(snap.trades).reduce((a, t) => a + (t?.length ?? 0), 0)} lines trading on poe.ninja. Later runs list what changed.`, '');
} else {
  const f = diffSets(Object.keys(prev.files), Object.keys(snap.files));
  const changedState = Object.keys(snap.files).filter((n) => prev.files[n] && prev.files[n] !== snap.files[n]);
  const m = diffSets(prev.mods, snap.mods);
  lines.push('**Game files (RePoE)**', '');
  lines.push(`- Items added: ${f.added.length ? list(f.added) : 'none'}`);
  lines.push(`- Items removed: ${f.removed.length ? list(f.removed) : 'none'}`);
  lines.push(`- Items whose class or release state changed: ${changedState.length ? list(changedState.map((n) => `${n} (${prev.files[n]} → ${snap.files[n]})`)) : 'none'}`);
  lines.push(`- Modifiers added: ${m.added.length ? list(m.added) : 'none'}`);
  lines.push(`- Modifiers removed: ${m.removed.length ? list(m.removed) : 'none'}`, '');
  lines.push(`**Trading on poe.ninja${prev.league !== snap.league ? ` (league changed: ${prev.league} → ${snap.league})` : ''}**`, '');
  for (const type of NINJA_TYPES) {
    if (!snap.trades[type] || !prev.trades?.[type]) continue;
    const t = diffSets(prev.trades[type], snap.trades[type]);
    if (t.added.length || t.removed.length) lines.push(`- ${type}: new ${t.added.length ? list(t.added) : 'none'}; gone ${t.removed.length ? list(t.removed) : 'none'}`);
  }
  lines.push('');
}
const ec = engineCheck(snap);
lines.push('**The engine against what trades**', '');
lines.push(`- Omens the engine prices that no longer trade (maybe removed): ${ec.gone.length ? ec.gone.join(', ') : 'none'}`);
lines.push(`- Omens trading that the engine doesn't price or model: ${ec.unpriced.length ? ec.unpriced.join(', ') : 'none'}`, '');
lines.push(`- Omens in the game files that don't trade this league (likely out of drops): ${ec.dormant.length ? ec.dormant.join(', ') : 'none'}`, '');

const entry = lines.join('\n');
console.log(entry);
if (!DRY) {
  mkdirSync(join(ROOT, 'data/watch'), { recursive: true });
  writeFileSync(join(ROOT, 'data/watch/snapshot.json'), `${JSON.stringify(snap, null, 1)}\n`);
  const log = join(ROOT, 'docs/game-data-changes.md');
  const head = '# Game data changes\n\nWhat was added to or removed from the game, run by run, newest first. Written by `npm run watch-data` (tools/watch/game-data.mjs).\n\n';
  const old = existsSync(log) ? readFileSync(log, 'utf8').replace(head, '') : '';
  writeFileSync(log, `${head}${entry}\n${old}`);
  console.log('wrote data/watch/snapshot.json and docs/game-data-changes.md');
}
