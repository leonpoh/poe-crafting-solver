#!/usr/bin/env node
// The game's own wording, per language, for every name and modifier line the site shows: base items, orbs, omens,
// essences, bones, runes, and the text of each modifier. Writes data/i18n/game/<lang>.json; idempotent.
//
// WHERE THE WORDS COME FROM. Exiled Exchange 2 (MIT, https://github.com/Kvan7/Exiled-Exchange-2) ships the game
// client's text for each language it supports: `items.ndjson` (an item's name with its English `refName`) and
// `stats.ndjson` (each stat's English `ref` with its wordings, `matchers`, in that language, in the same order as the
// English file's). The same pinned commit gear_trade_stats.mjs reads. Simplified Chinese (the China client) and Thai
// are not in it: those pages keep English names and say so (lang.notice.names).
//
// WHAT IS KEPT. Only what the site can show: a name kept is one that appears, whole, as a string somewhere in the data
// the site ships (data/) or in the source (src/); a modifier wording kept is one whose shape (`modShape`) matches a
// line of the shipped data. Keys are English, as the site writes them; `mods` is keyed by shape ("# to maximum Life"),
// and its value keeps one `#` per value, in the order the language writes them (src/lib/gameText.ts fills them).
//
// Usage: node tools/refresh/game_i18n.mjs
// Reads:  data/**/*.json, src/**/*.ts(x) (+ the pinned EE2 files over the network)
// Writes: data/i18n/game/<lang>.json for ko, ru, pt-BR, de, fr, es, ja

import { mkdirSync, readFileSync, readdirSync, statSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { modShape } from './modShape.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const EE2_COMMIT = '572c1925e4737d2c5f79143d03280df9660c1d8f';
const ee2 = (lang, file) => `https://raw.githubusercontent.com/Kvan7/Exiled-Exchange-2/${EE2_COMMIT}/renderer/public/data/${lang}/${file}`;
/** The site's language code → EE2's folder. */
const LANGS = { ko: 'ko', ru: 'ru', 'pt-BR': 'pt', de: 'de', fr: 'fr', es: 'es', ja: 'ja' };

async function ndjson(url) {
  const res = await fetch(url);
  if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
  return (await res.text()).split('\n').filter((l) => l.trim()).map((l) => JSON.parse(l));
}

/** Every file under `dir` whose name passes `keep`. */
function files(dir, keep) {
  const out = [];
  for (const name of readdirSync(dir)) {
    const p = join(dir, name);
    if (statSync(p).isDirectory()) out.push(...files(p, keep));
    else if (keep(p)) out.push(p);
  }
  return out;
}

// Every string the site ships: the data's JSON string values, the source's quoted literals.
const shipped = new Set();
const walk = (v) => {
  if (typeof v === 'string') { for (const l of v.split('\n')) shipped.add(l.trim()); }
  else if (Array.isArray(v)) v.forEach(walk);
  else if (v && typeof v === 'object') { for (const [k, x] of Object.entries(v)) { shipped.add(k); walk(x); } }
};
for (const f of files(join(ROOT, 'data'), (p) => p.endsWith('.json') && !p.includes(`${join('data', 'i18n')}`) && !p.includes('__fixtures__'))) {
  walk(JSON.parse(readFileSync(f, 'utf8')));
}
for (const f of files(join(ROOT, 'src'), (p) => /\.tsx?$/.test(p) && !/\.test\.tsx?$/.test(p))) {
  for (const m of readFileSync(f, 'utf8').matchAll(/'([^'\n]{3,80})'|"([^"\n]{3,80})"/g)) shipped.add((m[1] ?? m[2]).trim());
}
// The one wording the data does not hold: the tier of "Leech Life #% faster" that rolls below zero is shown as the game
// prints it (`textFor`, packages/engine/src/signWords.ts).
shipped.add('Leech Life #% slower');
const shapes = new Set([...shipped].filter((s) => /#|\d/.test(s)).map(modShape));

const enItems = await ndjson(ee2('en', 'items.ndjson'));
const enStats = await ndjson(ee2('en', 'stats.ndjson'));
const enByRef = new Map(enStats.map((r) => [r.ref, r]));
const wantedNames = new Set(enItems.map((i) => i.refName).filter((n) => n && shipped.has(n)));

/**
 * The words a copied item (Ctrl+C) is printed with in this language, from EE2's `client_strings.js` (a JS module: read
 * its `KEY: 'text'` and `KEY: /regex/` lines, never run it). src/lib/itemTextLang.ts turns such a copy back into the
 * English text the item reader (packages/engine/src/parseItem.ts) reads.
 */
const ITEM_KEYS = {
  RARITY: 'rarity', ITEM_CLASS: 'itemClass', ITEM_LEVEL: 'itemLevel', QUALITY: 'quality',
  RARITY_NORMAL: 'normal', RARITY_MAGIC: 'magic', RARITY_RARE: 'rare', RARITY_UNIQUE: 'unique',
  CORRUPTED: 'corrupted', MIRRORED: 'mirrored', FRACTURED_ITEM: 'fracturedItem', SANCTIFIED: 'sanctified',
  UNMODIFIABLE: 'unmodifiable', PREFIX_MODIFIER: 'prefix', SUFFIX_MODIFIER: 'suffix', IMPLICIT_MODIFIER: 'implicit',
  CRAFTED_MODIFIER: 'crafted', FRACTURED_MODIFIER: 'fractured', DESECRATED_MODIFIER: 'desecrated',
};
function itemWords(js) {
  const out = {};
  for (const m of js.matchAll(/^\s*([A-Z_]+):\s*'((?:[^'\\]|\\.)*)',?\s*$/gm)) {
    const key = ITEM_KEYS[m[1]];
    if (key) out[key] = m[2].replace(/\\'/g, "'").trim().replace(/(\s*[:«])+$/, '').trim();
  }
  const unid = /^\s*UNIDENTIFIED:\s*\/\^([^(\\/]+)/m.exec(js);
  if (unid) out.unidentified = unid[1].trim();
  // The tier's label in an advanced copy's header: `(Tier: 3)` in English, `(Stufe: 3)`… as the game prints it.
  const tier = /MODIFIER_LINE:.*?\\\(([^:()\\]+?)\s*:\s*\(\?<tier>/.exec(js);
  if (tier) out.tier = tier[1].trim();
  return out;
}

mkdirSync(join(ROOT, 'data', 'i18n', 'game'), { recursive: true });
for (const [lang, folder] of Object.entries(LANGS)) {
  const items = await ndjson(ee2(folder, 'items.ndjson'));
  const stats = await ndjson(ee2(folder, 'stats.ndjson'));
  const names = {};
  for (const it of items) {
    if (it.refName && wantedNames.has(it.refName) && it.name && it.name !== it.refName) names[it.refName] = it.name;
  }
  const mods = {};
  for (const row of stats) {
    const en = enByRef.get(row.ref);
    if (!en) continue;
    en.matchers.forEach((m, i) => {
      const local = row.matchers[i]?.string;
      const shape = modShape(m.string);
      if (!local || !shapes.has(shape) || shape in mods) return;
      // The game data writes a value as `#` and leaves out a leading "+": the site's line brings its own sign.
      mods[shape] = local.trim().replace(/\s+/g, ' ');
    });
  }
  const item = itemWords(await (await fetch(ee2(folder, 'client_strings.js'))).text());
  const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));
  const out = {
    about: `The game's own wording in this language for the names and modifier lines the site shows. Built by tools/refresh/game_i18n.mjs from Exiled Exchange 2 (MIT, https://github.com/Kvan7/Exiled-Exchange-2). mods: keyed by the English line's shape (modShape), one # per value.`,
    ee2Commit: EE2_COMMIT,
    names: sorted(names),
    mods: sorted(mods),
    item,
  };
  writeFileSync(join(ROOT, 'data', 'i18n', 'game', `${lang}.json`), `${JSON.stringify(out, null, 0)}\n`);
  console.log(`${lang}: ${Object.keys(names).length} names of ${wantedNames.size}, ${Object.keys(mods).length} modifier wordings`);
}
