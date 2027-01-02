// A wanted item pasted as something other than the game's own copy: a trade listing, a chat message, a build guide's list,
// or a few words the player typed ("+100 life, fire res"). 211 visits in the first 15 hours it was counted had a line the page
// could not read (2026-12-24). This turns such text into the lines the item reader takes (packages/engine/src/parseItem.ts):
// what is no modifier is left out, what a site or a person adds around one is taken off, and a line in the player's own
// words becomes the game's line for the one modifier it can mean on that base (looseMatch.ts `textMeant`). A line that
// could mean two stays as it is, and the page says it was not read.
import type { ItemBase, Mod, PatchData } from '../../packages/engine/src/types.ts';
import { resolveMod } from '../../packages/engine/src/pool.ts';
import { headersApart } from '../../packages/engine/src/parseItem.ts';
import { shapeOfLine } from '../lib/rejoin.ts';
import { startTier } from './modPick.ts';
import { textMeant } from './looseMatch.ts';
import { labelsBehind, listingOf } from './listing.ts';
import { baseNameIndex, findBaseInName } from '../../packages/engine/src/baseLookup.ts';

/** A line about the item, its sale or its sockets, with no modifier in it. */
const NOT_A_MOD = [
  /^-{3,}$/,
  /^(?:item class|rarity|item level|ilvl|level|quality(?: \([^)]*\))?|requires|requirements?|str|dex|int|sockets?|armou?r|evasion(?: rating)?|energy shield|runic ward|block chance|spirit|physical damage|elemental damage|(?:fire|cold|lightning|chaos) damage|critical hit chance|attacks per second|reload time|dps|(?:total|physical|elemental|chaos) dps|note|price|asking price|league|seller|prefix(?:es)?|suffix(?:es)?|mods?|modifiers?|implicits?|explicits?|runes?|limited to|radius|stack size)\s*:/i,
  /^requires level \d+/i,
  /^(?:prefix(?:es)?|suffix(?:es)?|mods?|modifiers?|explicits?|implicits?)$/i,
  /^(?:corrupted|mirrored|split|sanctified|unidentified|fractured?(?: item)?|desecrated|rare|magic|normal)$/i,
  // What this page's own item card and target list print beside the modifiers.
  /^(?:any tier|or better|any (?:prefix|suffix)|(?:desecrated|fractured|crafted) (?:prefix|suffix)(?: modifier)?|[ps]\d{1,2}|(?:item level|ilvl) \d+)$/i,
  /^prefix(?:es)? \d+ of \d+/i,
  /^grants skill:/i,
  // An advanced copy's header, or a piece of one broken over lines.
  /^\{/, /^[^{]*\}$/,
  /^~(?:b\/o|price)\b/i,
  // The game's own explanation under a line: "(Recently refers to the past 4 seconds)".
  /^\([a-z][^()]* refers to [^()]*\)$/i,
  /^listed\b.*\bago$/i,
  /^\d+(?:\.\d+)?\s*[x×]\s*(?:divine|exalted|chaos|regal)\b/i,
];

/** A line of a pasted item that holds no modifier. */
export const notAMod = (line: string): boolean => {
  // A second item pasted right behind the first starts on its last rule: "--------Item Class: Spears".
  const l = line.trim().replace(/^-{3,}(?=\S*[a-z])/i, '');
  return NOT_A_MOD.some((re) => re.test(l));
};

/** Labels that head a modifier on their own line: "Prefix: +100 to maximum Life". The rest of the line is the modifier. */
const SIDE_LABEL = /^(?:prefix|suffix|explicit|p|s)\s*\d?\s*[:)]\s+(?=\S)/i;
const BULLET = /^(?:[•·*▪►]|[-–—](?=\s)|\d+[.)](?=\s))\s*/;
const TIER_BEFORE = /^[[(]?(?:[PST]\d{1,2}|tier\s*\d{1,2})[\])]?\s*[:\-–]?\s+/i;
/** What a mod database writes after a weapon's own modifier: "#% increased Physical Damage (Local)", glued on without its brackets by some copies. */
const LOCAL = /(?:\s*\(local\)|(?<=[a-z])local)$/i;
const TIER_AFTER = /\s*[[(]?\b(?:[PST]\d{1,2}|tier\s*\d{1,2})[\])]?$/i;
/** What this page prints behind a wanted modifier. */
const OR_BETTER = /\s+or better$/i;
/** "+61 to Spirit fractured": the game's own mark behind a line, its brackets lost. */
const MARK_AFTER = /(?<=\d.*)\s+(fractured|desecrated|crafted)$/i;
/** "x to y", the two numbers of a list's "# to #". */
const X_TO_Y = /(?<=^|\s)x to y(?=\s)/i;
/** A guide's own remark behind a modifier: "attack speed (low priority)". */
const PRIORITY = /\s*\((?:low|medium|high|top|lowest|highest) priority\)$/i;
/** A second item pasted right behind the last line of the first: "… on killiItem Class: Daggers". */
const NEXT_ITEM = /(?<=\S)\s*item class:.*$/i;
/** "add level to melee skills": a level is the "+# to Level of" of the game. */
const ADD_LEVEL = /^add(?:s|ed)?\s+(?=levels?\s+(?:to|of)\b)/i;
/** A list's "#% increased Slowing Potency": the game only has it reduced. With a number it would say the opposite, so only for "#". */
const SLOWING = /^#% increased (?=slowing potency of debuffs on you$)/i;
/** A tier list's own word behind a modifier: "+2 to Level of all Attack Skills highest available". */
const HIGHEST = /\s*\(?highest available\)?$/i;
/** "Onslaught on Kill", the short way to say the one Onslaught a weapon can have; a stray letter stood behind it in the paste. */
const ON_KILL = /(?<=\bonslaught on )killi?$/i;
/** "+20-30 Maximum Impales": the game puts words around it. */
const IMPALES = /^(\+?[#\d(][#\d()\s–—-]*)maximum impales$/i;
/** `41-45%` or `41% - 45%`, a range written without the game's brackets. */
const BARE_RANGE = /(^|[\s+])\+?(\d+(?:\.\d+)?)%?\s*[-–—]\s*(\d+(?:\.\d+)?)(%?)(?=\s)/;

/** One pasted line with what a site or a person puts around a modifier taken off. */
export function bareLine(line: string): string {
  let l = line.trim().replace(BULLET, '').replace(NEXT_ITEM, '').replace(OR_BETTER, '').replace(HIGHEST, '').replace(PRIORITY, '').replace(ON_KILL, 'Killing Hits with this Weapon').replace(ADD_LEVEL, '').replace(SLOWING, '#% reduced ');
  l = l.replace(SIDE_LABEL, '').replace(TIER_BEFORE, '').replace(TIER_AFTER, '').replace(LOCAL, '').replace(MARK_AFTER, ' ($1)').replace(X_TO_Y, '# to #').replace(IMPALES, 'You can apply $1Maximum Impales on targets');
  return l.replace(BARE_RANGE, (_m, before: string, lo: string, hi: string, unit: string) => `${before}(${lo}-${hi})${unit}`).trim();
}

/** Several modifiers on one line, each starting with its own number: "+40% to Fire Resistance, +100 to maximum Life", or with a mod list's tier tag: "… S1 22% increased …". */
const apart = (line: string): string[] => line.split(/\s*[,;|]\s*(?=[+\-(]?\d)|\s+[/|]\s+(?=[+\-(]?\d)|(?<=[a-z])\.\s+(?=[+\-(]?\d)|\s+(?=[PS]\d{1,2}\s+[+\-(]?\d)/).filter(Boolean);

const squash = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim();

/** The base whose name a Magic item's line holds, as the data spells it. */
function baseInside(data: PatchData, names: ReadonlyMap<string, string>, line: string): string | undefined {
  if (findBaseInName(baseNameIndex(data), line).ids.length === 0) return undefined;
  const hay = ` ${squash(line)} `;
  return [...names].filter(([n]) => hay.includes(` ${n} `)).sort((a, b) => b[0].length - a[0].length)[0]?.[1];
}

export interface LooseItem {
  readonly lines: readonly string[];
  readonly baseName?: string;
  /** How a listing names the item: on one line with its base inside, as a Magic item's is, or by its base alone. A Rare's own name stands above. */
  readonly named?: 'inside' | 'alone';
}

/** A pasted text with no `Rarity:` line, as its modifier lines, and the base when a line is one's name alone. */
export function looseItem(data: PatchData, text: string): LooseItem {
  const names = new Map<string, string>();
  for (const b of data.bases.values()) for (const n of b.bases ?? []) names.set(squash(n), n);
  // "Bow" alone: the kind of item, as a site prints it.
  const kinds = new Set([...data.bases.values()].flatMap((b) => { const k = squash(b.category.replace(/_/g, ' ')); return [k, k.replace(/^(one|two)hand /, '$1 hand ')].flatMap((n) => [n, n.replace(/s$/, '')]); }));
  const out: string[] = [];
  let baseName: string | undefined;
  let named: LooseItem['named'];
  const split = headersApart(text).split(/\r\n?|\n/);
  // Only a listing's labels say whose line they are: this page's own target list prints them too, behind the line.
  const level = listingOf(text) !== undefined;
  for (const raw of level ? labelsBehind(split) : split) {
    const line = raw.replace(/[\u200b\u2060\ufeff]/g, '').replace(/\u00a0/g, ' ').replace(NEXT_ITEM, '').trim();
    if (!line || /^```/.test(line)) continue;
    const exact = names.get(squash(line).replace(/^(?:superior|exceptional) /, ''));
    if (exact !== undefined && baseName === undefined) {
      // A Rare prints its own name on the line above its base's: nothing before the base is a modifier.
      baseName = exact;
      if (level && out.length === 0) named = 'alone';
      if (out.length <= 1 && !/\d/.test(out[0] ?? '')) out.length = 0;
      continue;
    }
    // A Magic item's one name line has its base inside: "Glinting Engraved Knife of the Lynx".
    if (level && baseName === undefined && out.length === 0 && !/\d/.test(line)) {
      const inside = baseInside(data, names, line);
      if (inside !== undefined) { baseName = inside; named = 'inside'; continue; }
    }
    if (kinds.has(squash(line))) continue;
    // A Bloodvial's skill is a modifier, and the site labels it like one; a base's own skill has no label.
    if (/^grants skill:.*\s[PS]\d{1,2}$/i.test(line)) { out.push(line); continue; }
    if (notAMod(line)) {
      // "Prefix: +100 to maximum Life" is a heading and its modifier on one line.
      const rest = line.replace(SIDE_LABEL, '');
      if (rest !== line && rest) out.push(...apart(rest));
      continue;
    }
    out.push(...apart(line));
  }
  return { lines: out, ...(baseName === undefined ? {} : { baseName }), ...(named === undefined ? {} : { named }) };
}

/** Every rolled modifier of a base, one per text (an essence's or a desecrated twin says the same words). */
function rolledTexts(data: PatchData, base: ItemBase): Map<string, Mod> {
  const out = new Map<string, Mod>();
  for (const pool of [base.pools.normal, base.pools.desecrated]) {
    for (const id of [...pool.prefixes, ...pool.suffixes]) {
      const mod = resolveMod(data, id);
      if (mod.text !== null && !out.has(mod.text)) out.set(mod.text, mod);
    }
  }
  return out;
}

/** A text's numbers: `#`, or one the data holds as a plain number ("Adds 1 to # Lightning Damage", "+1 to Trap Limit"). */
const NUMBER = /#|\d+(?:\.\d+)?/g;
const NUMBER_IN = /[#\d]/;
/** "Adds # to 3 Physical Damage": one modifier printing its low and its high number. */
const LOW_TO_HIGH = /(?:#|\d) to (?:#|\d)/;
/** `5-100` as `bareLine` writes it, before a word. */
const TWO_ENDS = /(^|[\s+])\((\d+(?:\.\d+)?)-(\d+(?:\.\d+)?)\)(?!%)/;

const middle = (lo: number, hi: number): number => {
  const mid = (lo + hi) / 2;
  return Number.isInteger(lo) && Number.isInteger(hi) ? Math.floor(mid) : mid;
};

/**
 * A modifier's text with the player's numbers in it, or undefined where they don't fit its own. A number the data
 * holds as a plain one is either a roll that never left it at the worst tier (the 1 of "Adds 1 to #", which rolls 1 to
 * 10) or part of the words ("further than 6m"); the tiers' ranges tell which, one per number where every number rolls.
 */
function printed(text: string, mod: Mod, line: string, level: number): string | undefined {
  const own = text.match(NUMBER) ?? [];
  const holes = own.filter((n) => n === '#').length;
  const allRoll = mod.tiers.every((t) => t.ranges.length === own.length);
  const put = (values: readonly (number | string)[]): string => { let i = 0; return text.replace(NUMBER, () => String(values[i++])); };
  /** `values` for the `#`s alone, the text's own numbers kept. */
  const inHoles = (values: readonly number[]): string => { let i = 0; return put(own.map((n) => (n === '#' ? values[i++]! : n))); };

  const values = (line.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  if (values.length === 0) {
    if (holes === 0) return text;
    const open = mod.tiers.filter((t) => t.ilvl <= level);
    const tiers = open.length > 0 ? open : mod.tiers;
    // Tiers run worst first, the pickers' numbers best first.
    const tier = tiers[Math.max(0, tiers.length - startTier(tiers.length))]!;
    // The data holds a "reduced" modifier's roll as a negative number; the word already says so, and the game prints it bare.
    const bare = /\breduced\b/i.test(text);
    const mids = tier.ranges.map((r) => middle(Math.min(...r), Math.max(...r))).map((n) => (bare ? Math.abs(n) : n));
    if (allRoll) return put(mids);
    return mids.length < holes ? undefined : inHoles(mids.slice(-holes));
  }
  const pairs = values.length % 2 === 0 ? Array.from({ length: values.length / 2 }, (_, i) => middle(values[2 * i]!, values[2 * i + 1]!)) : [];
  // Every number of the text said: those that are its words have to be the same.
  const whole = [values, pairs].find((v) => v.length === own.length && v.every((n, i) => allRoll || own[i] === '#' || Number(own[i]) === n));
  if (whole) return put(whole);
  const some = [values, pairs].find((v) => v.length === holes);
  if (!some || holes === 0) return undefined;
  const filled = inHoles(some);
  // One number for a "low to high" roll is its high one ("60 lightning damage": "Adds 1 to 60"), never "Adds 20 to 3".
  const said = (filled.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  return holes < own.length && LOW_TO_HIGH.test(text) && said[0]! > said[1]! ? undefined : filled;
}

/** A bare line with a range of whole numbers as the two ends of one roll: "(5-100) lightning dmg" → "5 to 100 lightning dmg". */
export const asEnds = (bare: string): string => bare.replace(TWO_ENDS, '$1$2 to $3');

/**
 * A line in the player's own words as the game would print it, or undefined where it could mean no modifier of this
 * base or more than one. A line with no number asks for the tier a modifier added by the search asks for (`startTier`).
 * `line` has a range read as its middle ("100-119 life"); `ends` is the same line with it left as two numbers, which is
 * what a range means on a modifier that prints a low and a high one ("5-100 lightning dmg").
 */
export function gameLine(data: PatchData, base: ItemBase, line: string, level: number, ends: string = line): string | undefined {
  const mods = rolledTexts(data, base);
  const saying = (text: string): string | undefined => printed(text, mods.get(text)!, LOW_TO_HIGH.test(text) ? ends : line, level);
  const text = textMeant([...mods.keys()], line, saying);
  return text === undefined ? undefined : saying(text);
}

/**
 * A line with "#" for a number that never rolls ("+# to Level of all Attack Skills", an essence's +2 or +3), as the one
 * modifier of this base that says it, or undefined where none or two do.
 */
export function fixedLine(data: PatchData, base: ItemBase, line: string): string | undefined {
  // "+ to Level of all Attack Skills": the number left out, its sign kept.
  const numbered = line.replace(/^\s*\+\s+(?=to\b)/i, '+# ');
  if (!numbered.includes('#') || /\d/.test(numbered)) return undefined;
  const plain = (s: string): string => squash(s).replace(/^\+/, '');
  const said = plain(numbered);
  const { normal, desecrated, essence } = base.pools;
  const texts = [normal, desecrated, essence].flatMap((p) => [...p.prefixes, ...p.suffixes]).map((id) => resolveMod(data, id).text)
    .filter((t): t is string => t !== null && !t.includes('#') && plain(t.replace(NUMBER, '#')) === said);
  return new Set(texts).size === 1 ? texts[0] : undefined;
}

/**
 * A modifier's one line pasted without its other ("15% increased Light Radius", which only comes with Accuracy), as the
 * whole modifier's lines at the tier that rolls the number given, or undefined where no one modifier fits.
 */
export function wholeOf(data: PatchData, base: ItemBase, line: string): string[] | undefined {
  const shape = shapeOfLine(line);
  const said = (line.match(/\d+(?:\.\d+)?/g) ?? []).map(Number);
  const lines = (mods: Iterable<Mod>): string[] => [...mods].flatMap((mod): string[] => {
    const parts = mod.text!.split('\n');
    const at = parts.findIndex((p) => shapeOfLine(p) === shape);
    if (parts.length < 2 || at < 0) return [];
    // A modifier with no number in its words (the sword's Sand Disks) has no roll to fit.
    if (!NUMBER_IN.test(mod.text!)) return [mod.text!];
    const from = parts.slice(0, at).join('\n').match(NUMBER)?.length ?? 0;
    // Tiers run worst first: the best that rolls every number said.
    const tier = [...mod.tiers].reverse().find((t) => t.ranges.length === (mod.text!.match(NUMBER) ?? []).length
      && said.every((n, i) => n >= Math.min(...t.ranges[from + i]!) && n <= Math.max(...t.ranges[from + i]!)));
    if (!tier) return [];
    let i = 0;
    return [mod.text!.replace(NUMBER, () => { const n = i++; return String(said[n - from] ?? middle(Math.min(...tier.ranges[n]!), Math.max(...tier.ranges[n]!))); })];
  });
  const rolled = lines(rolledTexts(data, base).values());
  // An essence's half only where no item has it as a modifier of its own: "+10 to all Attributes" is most often a base's line.
  const alone = (): boolean => [...data.mods.values()].some((m) => m.text !== null && shapeOfLine(m.text) === shape);
  const fits = rolled.length > 0 || alone() ? rolled : [...new Set(lines(forcedMods(data, base)))];
  return fits.length === 1 ? fits[0]!.split('\n') : undefined;
}

/** The modifiers of a base no orb rolls: an essence's (an alloy's with them) and a Bloodvial's. */
const forcedMods = (data: PatchData, base: ItemBase): Mod[] =>
  [base.pools.essence, ...Object.values(base.pools.bloodforged ?? {})].flatMap((p) => [...p.prefixes, ...p.suffixes]).map((id) => resolveMod(data, id)).filter((m) => m.text !== null);

/** A modifier's two lines pasted as one ("+69 to Evasion Rating +23 to maximum Energy Shield"), as the two, or undefined where no modifier of this base says it. */
export function brokenLine(data: PatchData, base: ItemBase, line: string): string[] | undefined {
  const said = shapeOfLine(line);
  const text = [...rolledTexts(data, base).values(), ...forcedMods(data, base)].map((m) => m.text!).find((t) => t.includes('\n') && shapeOfLine(t) === said);
  if (text === undefined) return undefined;
  // Broken after as many words as each of the modifier's own lines has.
  const words = line.trim().split(/\s+/);
  return text.split('\n').map((p) => words.splice(0, p.trim().split(/\s+/).length).join(' '));
}
