#!/usr/bin/env node
// Fills what Exiled Exchange 2's text (game_i18n.mjs) lacks in data/i18n/game/<lang>.json, and writes the two Chinese
// files, which it has none for. Run after game_i18n.mjs; idempotent.
//
// WHERE THE WORDS COME FROM. RePoE's export (https://repoe-fork.github.io/poe2/<Language>/), the game client's own text:
// the same modifier and base item ids in every language, so a line pairs with its English by id, never by guess. It has
// Traditional Chinese (the global client) and no Simplified. Simplified Chinese (the China client) is poe2db's, whose
// /cn/ pages hold the same modifiers in the same order as /us/ (checked by count and by each line's numbers); its /tw/
// pages also give the radius jewels' lines, which RePoE prints without their "in Radius" words.
//
// WHAT IS KEPT is game_i18n.mjs's rule: a shape or a name the site can show. An Exiled Exchange 2 wording stays the one
// shown. Another wording of the same line goes in `also`: a client prints that one, so the item reader takes it,
// and the page shows it where the first has a number written out and so no place for one of the line's values.
// A value is `#` where the language keeps the English order of values and `{1}`, `{2}`… (the English value it is) where
// not: "Recover #% of maximum Life when you expend at least # Combo" names the combo first in Korean, Japanese, Chinese.
//
// Usage: node tools/refresh/game_i18n_more.mjs [cacheDir=tools/refresh/cache/i18n]
import { existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { modShape, VALUE } from './modShape.mjs';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..');
const GAME = join(ROOT, 'data', 'i18n', 'game');
const CACHE = process.argv[2] ?? join(ROOT, 'tools', 'refresh', 'cache', 'i18n');
const REPOE = 'https://repoe-fork.github.io/poe2';
/** The site's language → RePoE's folder. */
const LANGS = { ko: 'Korean', ru: 'Russian', 'pt-BR': 'Portuguese', de: 'German', fr: 'French', es: 'Spanish', ja: 'Japanese', 'zh-TW': 'Traditional Chinese' };
/** The site's Chinese file → poe2db's language. */
const DB_LANGS = { 'zh-CN': 'cn', 'zh-TW': 'tw' };
const ATTRS = ['str', 'dex', 'int', 'str_dex', 'str_int', 'dex_int', 'str_dex_int'];
const DB_PAGES = [
  ...['Boots', 'Gloves', 'Helmets', 'Body_Armours'].flatMap((c) => ATTRS.map((a) => `${c}_${a}`)),
  ...['Rings', 'Amulets', 'Belts', 'Quivers', 'Bows', 'Crossbows', 'Wands', 'Staves', 'Sceptres', 'Foci', 'Spears', 'Quarterstaves', 'Daggers', 'Traps',
    'Talismans', 'One_Hand_Maces', 'Two_Hand_Maces', 'One_Hand_Swords', 'Two_Hand_Swords', 'Bucklers', 'Tower_Shields', 'Crest_Shields', 'Targes', 'Shields_str',
    'Ruby', 'Emerald', 'Sapphire', 'Diamond', 'Time-Lost_Ruby', 'Time-Lost_Emerald', 'Time-Lost_Sapphire', 'Time-Lost_Diamond', 'Jewels', 'Tablet', 'Tablets', 'Abyss_Tablet', 'Breach_Tablet', 'Delirium_Tablet', 'Expedition_Tablet', 'Irradiated_Tablet', 'Overseer_Tablet', 'Ritual_Tablet', 'Temple_Tablet', 'Waystones',
    'Stackable_Currency', 'Currency', 'Omen', 'Essence', 'Rune', 'Augment', 'Catalysts', 'Liquid_Emotions', 'Forgemarks', 'Bones', 'Verisium', 'Modifiers',
    'Desecrated_Modifiers', 'Reforging_Bench', 'Keywords', 'Map_Fragments', 'Pinnacle_Keys'],
];

/**
 * How Chinese clients print a copied item's own labels. EE2 has none for them. Several spellings are given where a client
 * has printed more than one; src/lib/itemTextLang.ts takes any.
 */
const CHINESE_ITEM = JSON.parse(readFileSync(join(ROOT, 'tools', 'refresh', 'chinese-item-words.json'), 'utf8'));

async function kept(name, url) {
  const file = join(CACHE, name);
  if (!existsSync(file)) {
    const res = await fetch(url);
    if (res.status === 404) { writeFileSync(file, ''); return ''; }
    if (!res.ok) throw new Error(`${url}: HTTP ${res.status}`);
    writeFileSync(file, await res.text());
  }
  return readFileSync(file, 'utf8');
}

/** RePoE marks a keyword `[Trap|陷阱]`: the words after the bar are the ones printed. */
export const plainText = (s) => s.replace(/\[([^\]|]*)\|([^\]]*)\]/g, '$2').replace(/\[([^\]]*)\]/g, '$1');

const bare = (v) => v.replace(/^[+-]/, '').replace(/[()\s]/g, '').replace(/[–—]/g, '-').replace(/(^|-)-/g, '$1');
const DASHED = /—/g;

/**
 * The language's wording of one English line, its values as `#` (or numbered where their order differs), or undefined
 * where the two lines' values don't match, or match in more than one way (`sure` false).
 */
export function wordingOf(en, local) {
  const from = (en.match(VALUE) ?? []).map(bare);
  const to = (local.match(VALUE) ?? []).map(bare);
  // A number the language writes where English says it in words ("an additional" is "1" in Korean) stays as it is.
  const own = to.map((v) => !from.includes(v));
  const text = (put) => { let i = 0; let n = 0; return local.replace(VALUE, (v) => (own[i++] ? v : put(n++))).replace(/\s+/g, ' ').trim(); };
  for (let i = to.length - 1; i >= 0; i--) if (own[i]) to.splice(i, 1);
  if (from.length !== to.length || [...from].sort().join() !== [...to].sort().join()) return undefined;
  if (from.join() === to.join()) return { text: text(() => '#'), sure: new Set(from).size === from.length };
  if (new Set(from).size !== from.length) return undefined;
  return { text: text((i) => `{${from.indexOf(to[i]) + 1}}`), sure: true };
}

/** Counts each shape's wordings over every pair of lines. */
export function wordings(pairs, wanted) {
  const out = new Map();
  for (const [en, local] of pairs) {
    // The data names this one without its verb (`PerfectEssence_EssenceAbyss`).
    const a = en.replace(/^Bears the (?=Mark of the Abyssal Lord$)/, '').split('\n');
    const b = local.split('\n');
    if (a.length !== b.length) continue;
    a.forEach((line, i) => {
      const shape = modShape(line);
      if (!wanted.has(shape)) return;
      const w = wordingOf(line, b[i]);
      if (!w) return;
      const seen = out.get(shape) ?? new Map();
      // Two equal values can't say which comes first: such a line counts only where no other does.
      seen.set(w.text, (seen.get(w.text) ?? 0) + (w.sure ? 1000 : 1));
      out.set(shape, seen);
    });
  }
  // The commonest first. Where the order is known, a wording that lost it (equal values) is dropped.
  return new Map([...out].map(([shape, seen]) => {
    const list = [...seen].sort((x, y) => y[1] - x[1]).map(([t]) => t);
    const orderless = (t) => t.replace(/\{\d\}/g, '#');
    const ordered = new Set(list.filter((t) => t.includes('{1}')).map(orderless));
    return [shape, list.filter((t) => t.includes('{1}') || !ordered.has(t))];
  }));
}

/** Words that say a value goes down. EE2 keys some lines' "reduced" wording by the "increased" line, and some with "2 m" for
 *  the distance: shown, they say the opposite of the mod, or a wrong number. */
const DOWN = {
  de: /verringert/i, es: /reducid/i, fr: /réduction/i, 'pt-BR': /reduzid|^-/i, ru: /уменьшение|снижение/i, ko: /감소/, ja: /減少/,
  'zh-CN': /降低|减少/, 'zh-TW': /減少|降低/,
};
/** Words that say a value goes up, or a thing goes slower. EE2 lists some lines' two directions in another order than the English
 *  (Portuguese "slower" first), or more wordings of them, so its file took the other direction's by position. */
const UP = {
  de: /erhöht/i, es: /aumentad/i, fr: /augmentation/i, 'pt-BR': /aumentad/i, ru: /увеличение|повышение|усиление/i, ko: /증가/, ja: /増加/,
  'zh-CN': /提高|增加/, 'zh-TW': /增加|提高/,
};
const SLOWER = {
  de: /langsamer/i, es: /más (?:lent|despacio)/i, fr: /plus lent/i, 'pt-BR': /mais (?:lent|devagar)/i, ru: /медленнее|замедление/i, ko: /감속|느리/, ja: /遅く/,
  'zh-CN': /减慢|减缓/, 'zh-TW': /減慢|減緩/,
};
/** Whether a wording can't be the line's: the other direction's, or a number the English line has no trace of. */
export function wrongWay(lang, shape, said) {
  if (/ increased /.test(` ${shape}`) && !/reduce|less|lower|slower|fewer/.test(shape) && DOWN[lang].test(said)) return true;
  if (/ reduced /.test(` ${shape}`) && !/increase|more|higher|faster/.test(shape) && UP[lang].test(said) && !DOWN[lang].test(said)) return true;
  if (/ faster\b/.test(shape) && !/slow/.test(shape) && SLOWER[lang].test(said)) return true;
  return /within #m/.test(shape) && !/#[^#]*#|\{2\}/.test(said);
}

/** Languages that write a thing the same way for one and for many. */
const ONE_FORM = new Set(['ko', 'ja', 'zh-CN', 'zh-TW']);
/** The English line with its plurals and "an additional" as one shape: "map contains an additional shrine", "… # additional shrines". */
const countless = (shape) => shape.replace(/\ban additional\b/g, '# additional').replace(/\b([a-z]{2,}[a-rt-z])s\b/g, '$1');
/**
 * Fills a wanted line the files lack from the same line said of another number of things ("Grenade Skills have # Cooldown Use"
 * from "… Uses"), in the languages that have one form for both. `an additional` has no number to put in a `#`: it is written 1.
 */
export function fillNumbers(lang, mods, wanted) {
  if (!ONE_FORM.has(lang)) return;
  const known = new Map(Object.keys(mods).map((k) => [countless(k), k]));
  for (const shape of wanted) {
    const twin = shape in mods ? undefined : known.get(countless(shape));
    if (twin === undefined) continue;
    const places = (s) => (s.match(/#/g) ?? []).length;
    if (places(twin) === places(shape)) mods[shape] = mods[twin];
    else if (places(shape) === 0 && places(twin) === 1 && (mods[twin].match(/#/g) ?? []).length === 1) mods[shape] = mods[twin].replace(/[+-]?#/, '1');
  }
}

/** Whether a wording is `other` with its last word missing: EE2's French ends "Converted to Cold" at "Dégâts de". Only one
 *  left hanging on a joining word counts, as a longer wording can be the one that is wrong. */
export function cutShort(said, other) {
  return other.length > said.length && other.startsWith(`${said} `) && / (?:de|des|du|of|von|do|da|em|en)$/i.test(said) && !/ (?:de|des|du|of|von|do|da|em|en)$/i.test(other);
}

const unescape = (s) => s.replace(/&lt;/g, '<').replace(/&gt;/g, '>').replace(/&quot;/g, '"').replace(/&#0?39;|&apos;/g, "'").replace(/&nbsp;/g, ' ').replace(/&amp;/g, '&');
const stripTags = (s) => unescape(s.replace(/<br\s*\/?>/gi, '\n').replace(/<[^>]+>/g, '')).replace(DASHED, '-').split('\n').map((l) => l.replace(/\s+/g, ' ').trim()).filter(Boolean).join('\n');
/** Every modifier line a poe2db page embeds, in its order. */
const dbMods = (page) => [...page.matchAll(/"str":("(?:[^"\\]|\\.)*")/g)].map((m) => plainText(stripTags(JSON.parse(m[1]))));
/** Every base's own line on it, in its order. It writes "1 additional Projectiles" where the game says "an additional Projectile". */
export const dbImplicits = (page) => [...page.matchAll(/class="implicitMod">([\s\S]*?)<\/div>/g)]
  .map((m) => plainText(stripTags(m[1])).replace(/\b1 additional (\w+?)s\b/g, 'an additional $1'));
/** Every link's words by its address, the first that has any. */
function dbLinks(page) {
  const out = new Map();
  for (const m of page.replace(/\\"/g, '"').replace(/\\\//g, '/').matchAll(/<a\b[^>]*href="(?:\/\w\w\/)?([^"/?#]+)"[^>]*>([\s\S]*?)<\/a>/g)) {
    const words = stripTags(m[2]).replace(/\n/g, ' ').trim();
    if (words && !out.has(m[1])) out.set(m[1], words);
  }
  return out;
}

const sorted = (o) => Object.fromEntries(Object.entries(o).sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0)));

async function main() {
  mkdirSync(CACHE, { recursive: true });
  // What the site can show: every modifier line of the shipped data, and every name an EE2 file kept or the data holds.
  const patch = join(ROOT, 'data', 'patches', '0.5.0');
  const shippedMods = JSON.parse(readFileSync(join(patch, 'mods.json'), 'utf8'));
  const wanted = new Set(['leech life #% slower']);
  const all = new Set();
  const walk = (v) => {
    if (typeof v === 'string') for (const l of v.split('\n')) { all.add(l.trim()); if (/#|\d/.test(l)) wanted.add(modShape(l)); }
    else if (v && typeof v === 'object') for (const [k, x] of Object.entries(v)) { all.add(k); walk(x); }
  };
  for (const f of ['patches/0.5.0/mods.json', 'patches/0.5.0/base_items.json', 'patches/0.5.0/essences.json', 'patches/0.5.0/prices.json']) walk(JSON.parse(readFileSync(join(ROOT, 'data', f), 'utf8')));
  for (const m of Object.values(shippedMods.mods ?? shippedMods)) for (const l of (m.text ?? '').split('\n')) if (l) wanted.add(modShape(l));
  // A base's own lines stand on every item box: 82 of them were in English in every language (2026-12-30).
  const implicits = Object.values(JSON.parse(readFileSync(join(ROOT, 'data', 'simple', 'base_art.json'), 'utf8')).implicits).flat();
  for (const l of implicits) wanted.add(modShape(l));
  const koFile = JSON.parse(readFileSync(join(GAME, 'ko.json'), 'utf8'));
  for (const n of Object.keys(koFile.names)) all.add(n);
  for (const s of Object.keys(koFile.mods)) wanted.add(s);

  const repoe = async (folder, file) => JSON.parse(await kept(`${folder || 'English'}.${file}.json`, `${REPOE}/${folder ? `${encodeURIComponent(folder)}/` : ''}${file}.min.json`));
  const enMods = await repoe('', 'mods');
  const enItems = await repoe('', 'base_items');
  const itemNames = new Set([...Object.values(enItems).map((i) => i.name), ...Object.keys(koFile.names)].filter((n) => all.has(n)));
  const db = Object.fromEntries(await Promise.all(['us', ...Object.values(DB_LANGS)].map(async (l) => {
    const pages = [];
    for (const p of DB_PAGES) pages.push(await kept(`db.${l}.${p}.html`, `https://poe2db.tw/${l}/${p}`));
    return [l, pages];
  })));

  for (const lang of [...Object.keys(LANGS), 'zh-CN']) {
    const file = join(GAME, `${lang}.json`);
    const own = existsSync(file) && !lang.startsWith('zh') ? JSON.parse(readFileSync(file, 'utf8')) : { names: {}, mods: {} };
    const pairs = [];
    const names = { ...own.names };
    if (LANGS[lang]) {
      const mods = await repoe(LANGS[lang], 'mods');
      const items = await repoe(LANGS[lang], 'base_items');
      for (const [id, m] of Object.entries(enMods)) if (m.text && mods[id]?.text) pairs.push([plainText(m.text), plainText(mods[id].text)]);
      for (const [id, it] of Object.entries(enItems)) {
        const said = items[id]?.name;
        if (said && said !== it.name && all.has(it.name)) names[it.name] ??= said;
      }
    }
    const dbPairs = [];
    // Apart, and read last: a mod's own wording comes first.
    const dbBasePairs = [];
    if (DB_LANGS[lang]) {
      DB_PAGES.forEach((p, i) => {
        const [us, local] = [db.us[i], db[DB_LANGS[lang]][i]];
        for (const [read, into] of [[dbMods, dbPairs], [dbImplicits, dbBasePairs]]) {
          const [a, b] = [read(us), read(local)];
          if (a.length === b.length) a.forEach((l, k) => into.push([l, b[k]]));
          else console.log(`${lang} ${p}: ${a.length} lines against ${b.length}, left out`);
        }
        const said = dbLinks(local);
        for (const [href, en] of dbLinks(us)) if (itemNames.has(en) && said.get(href) && said.get(href) !== en) names[en] ??= said.get(href);
      });
    }
    const mods = { ...own.mods };
    const also = {};
    for (const found of [wordings(pairs, wanted), wordings(dbPairs, wanted), wordings(dbBasePairs, wanted)]) {
      for (const [shape, every] of found) {
        const list = every.filter((t) => !wrongWay(lang, shape, t));
        if (!list.length) continue;
        if (shape in mods && (wrongWay(lang, shape, mods[shape]) || list.some((t) => cutShort(mods[shape], t)))) delete mods[shape];
        // A value order EE2's file can't hold is the one thing taken from here over its wording.
        if (!(shape in mods) || (list[0].includes('{1}') && !mods[shape].includes('{1}'))) mods[shape] = list[0];
        for (const t of list) if (t !== mods[shape] && !(also[shape] ?? []).includes(t)) (also[shape] ??= []).push(t);
      }
    }
    // No right wording found: better in English than the opposite.
    for (const shape of Object.keys(mods)) if (wrongWay(lang, shape, mods[shape])) delete mods[shape];
    fillNumbers(lang, mods, wanted);
    const about = lang.startsWith('zh')
      ? 'The game\'s own wording in this language for the names and modifier lines the site shows, from RePoE (https://github.com/repoe-fork/repoe-fork, Traditional) and poe2db (https://poe2db.tw). Built by tools/refresh/game_i18n_more.mjs; `also`: other wordings a client prints.'
      : `${own.about.split(' More:')[0]} More: tools/refresh/game_i18n_more.mjs, from RePoE (https://github.com/repoe-fork/repoe-fork); \`also\`: other wordings a client prints.`;
    const out = { about, ...(own.ee2Commit ? { ee2Commit: own.ee2Commit } : {}), names: sorted(names), mods: sorted(mods), also: sorted(also), item: lang.startsWith('zh') ? CHINESE_ITEM[lang] : own.item };
    writeFileSync(file, `${JSON.stringify(out)}\n`);
    const lines = new Set(Object.values(shippedMods.mods ?? shippedMods).flatMap((m) => (m.text ?? '').split('\n')).filter(Boolean).map(modShape));
    const missing = [...lines].filter((s) => !(s in mods));
    console.log(`${lang}: ${Object.keys(names).length} names, ${Object.keys(mods).length} wordings (+${Object.values(also).flat().length} others); ${missing.length} of ${lines.size} shipped lines untranslated`);
    if (process.env.SHOW) console.log(missing.slice(0, 30));
  }
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) await main();
