// The mod search's second and third try. `matchesSearch` (words.ts) wants every typed word inside the modifier's text, so
// the words players use for a modifier ("hp", "crit multi", "phys dmg", "armor") and a slip of the keyboard
// ("critcal") found nothing (96 visits in the first 15 hours it was counted, 2026-12-24). Here a player's word also
// stands for the game's, and a misspelt word for the nearest one. Only tried where the plain search finds nothing,
// so a search that worked reads as it always did; the one exception is a whole word that is a known short form
// ("es", "ms"), whose letters turn up inside unrelated words ("resistance", "items").
import { matchesSearch, modWords } from './words.ts';

/** A player's word → what the game writes, each choice being words that must all appear. */
export const MEANS: Readonly<Record<string, readonly string[]>> = {
  hp: ['life'], health: ['life'], es: ['energy shield'], eshield: ['energy shield'], ar: ['armour'], armor: ['armour'], ev: ['evasion'], eva: ['evasion'],
  ms: ['movement speed'], movespeed: ['movement speed'], run: ['movement'], running: ['movement'], move: ['movement'], moving: ['movement'],
  as: ['attack speed'], aspd: ['attack speed'], ias: ['attack speed'], atk: ['attack'], att: ['attack'], cs: ['cast speed'], cspd: ['cast speed'], spd: ['speed'],
  res: ['resistance'], resist: ['resistance'], resists: ['resistance'], ress: ['resistance'], rez: ['resistance'], rezist: ['resistance'], ele: ['elemental'], elem: ['elemental'], light: ['lightning', 'light'],
  dmg: ['damage'], dam: ['damage'], damages: ['damage'], phys: ['physical'], phy: ['physical'], physical: ['physical'],
  crit: ['critical'], crits: ['critical'], multi: ['damage bonus'], multiplier: ['damage bonus'], cc: ['critical hit chance'],
  mf: ['rarity'], iir: ['rarity'], magic: ['rarity', 'magic'], find: ['found'], drop: ['found'],
  stats: ['attributes'], attribute: ['attribute'], str: ['strength'], dex: ['dexterity'], int: ['intelligence'],
  dot: ['damage over time'], aoe: ['area of effect'], area: ['area'], cdr: ['cooldown recovery'], cd: ['cooldown'],
  pen: ['penetrates', 'penetration'], penetration: ['penetrates', 'penetration'], penetrate: ['penetrates'],
  lvl: ['level'], lvls: ['level'], gem: ['skill'], gems: ['skill'], proj: ['projectile'], arrow: ['arrow', 'projectile'], extra: ['extra', 'additional'],
  regen: ['regeneration'], ally: ['allies'], gained: ['gain'], added: ['adds', 'added'], add: ['adds'], defence: ['armour'], defense: ['armour'],
  defences: ['armour, evasion', 'armour', 'evasion', 'energy shield'], defenses: ['armour, evasion', 'armour', 'evasion', 'energy shield'],
  max: ['maximum'], min: ['minion', 'minimum'],
  // Searches that found nothing (2026-12-28).
  ice: ['ice', 'cold'], casting: ['cast'], resistencia: ['resistance'],
  // 2026-12-29.
  faster: ['faster', 'speed'], pyh: ['physical'],
  // 2027-01-01. "energy she": "sheild", half typed.
  allied: ['allies'], pys: ['physical'], pjy: ['physical'], she: ['shield'],
  // 2027-01-02.
  chrit: ['critical'], pgy: ['physical'], psy: ['physical'], py: ['physical'], sir: ['spirit'],
};
/** Words that say nothing about which modifier: they never rule one out. */
export const FILLER = new Set(['flat', 'the', 'a', 'an', 'of', 'to', 'with', 'and', 'or', 'for', 'on', 'in', 'my', 'more', 'increased', 'increase', 'inc',
  'total', 'tier', 'roll', 'mod', 'mods', 'prefix', 'suffix', 'x', 'percent', 'plus', 'rating', 'chance', 'item', 'items', 'global']);
/** Short forms the plain search answers with unrelated modifiers. */
const SHORT = new Set(['hp', 'es', 'ar', 'ev', 'ms', 'as', 'cs', 'cc', 'mf', 'cd', 'dot', 'int']);

/** The typed text as words: signs, numbers, brackets, tier tags and punctuation dropped. */
export function queryWords(query: string): string[] {
  return query.toLowerCase()
    .replace(/[\u2060\u200b]/g, '').replace(/[\u2010-\u2015\u2212]/g, '-')
    .replace(/\b[pst]\d{1,2}\b/g, ' ')
    // The first game's words for it. Any other "strike" is a word of the modifier's own ("Strike Skills").
    .replace(/\b(crit(?:ical)?) strikes?\b/g, '$1')
    // "as" alone is attack speed; here it is the game's own word.
    .replace(/\brecouped as\b/g, 'recouped')
    .replace(/\bdamage as (?=(?:life|mana|extra)\b)/g, 'damage ')
    // "add to melee": the "+#" of the game, not its "Adds # to #".
    .replace(/^\s*add(?:ed)? to\s+/, '')
    // The mark a page prints behind a modifier, copied glued onto it: "maximum Lifedesecrated".
    .replace(/(?<=[a-z]{3})(?:desecrated|fractured|crafted)$/, '')
    // What a mod database writes after a weapon's own modifier.
    .replace(/\(local\)/g, ' ')
    .replace(/[+-]?\d+(?:[.,]\d+)?/g, ' ')
    .split(/[^\p{L}\p{M}']+/u).filter(Boolean);
}

const wordsIn = (text: string): string[] => modWords(text).toLowerCase().split(/[^\p{L}\p{M}']+/u).filter((w) => w && w !== 'x');

/** Edits between two words, a swap of neighbours counting as one; gives up past `most`. */
function edits(a: string, b: string, most: number): number {
  if (Math.abs(a.length - b.length) > most) return most + 1;
  let before: number[] = [];
  let row = Array.from({ length: b.length + 1 }, (_, j) => j);
  for (let i = 1; i <= a.length; i++) {
    const next = [i];
    for (let j = 1; j <= b.length; j++) {
      const same = a[i - 1] === b[j - 1];
      let v = Math.min(row[j]! + 1, next[j - 1]! + 1, row[j - 1]! + (same ? 0 : 1));
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) v = Math.min(v, before[j - 2]! + 1);
      next.push(v);
    }
    before = row;
    row = next;
  }
  return row[b.length]!;
}

const sorted = (w: string): string => [...w].sort().join('');
/** The words of `known` a misspelt word may be: one slip from four letters, two from eight. */
function nearest(word: string, known: ReadonlySet<string>): string[] {
  const near = nearestTo(word, known);
  if (near.length > 0 || word.length < 4) return near;
  // The word typed twice ("physphys"), a letter typed twice ("phhy"), or a word's own letters out of order ("phsyci").
  const once = /^(.{3,})\1$/.exec(word)?.[1] ?? word.replace(/(.)\1/g, '$1');
  const starts = once !== word && once.length >= 3 ? [...known].filter((k) => k.startsWith(once)) : [];
  if (starts.length > 0 || word.length < 6) return starts;
  return [...known].filter((k) => k[0] === word[0] && sorted(k.slice(0, word.length)) === sorted(word));
}
function nearestTo(word: string, known: ReadonlySet<string>): string[] {
  const most = word.length >= 8 ? 2 : word.length >= 4 ? 1 : 0;
  if (most === 0) return [];
  let best = most;
  let out: string[] = [];
  for (const k of known) {
    // A word still being typed is held against the start of the known one, and one that lost or gained a letter against one letter more ("acurac") or, from six letters, one less ("projke").
    const d = Math.min(edits(word, k, most), ...[word.length, word.length + 1, ...(word.length >= 6 ? [word.length - 1] : [])].map((n) => (k.length > n ? edits(word, k.slice(0, n), most) : most + 1)));
    if (d > best) continue;
    if (d < best) { best = d; out = []; }
    out.push(k);
  }
  return out;
}

/** Each typed word's readings: the word itself, its singular, and the game's word for it. */
function readings(word: string): string[] {
  const singular = word.length > 3 && word.endsWith('s') && !word.endsWith('ss') ? word.slice(0, -1) : undefined;
  return [...(MEANS[word] ?? (singular ? MEANS[singular] : undefined) ?? []), ...(MEANS[word] ? [] : [word]), ...(singular && !MEANS[word] ? [singular] : [])];
}

/** Two words typed as one ("bloodpool"), the second maybe still being typed ("spellda"), as the two; undefined where it is no such pair. */
function pair(word: string, known: ReadonlySet<string>): readonly [string, string] | undefined {
  for (let i = word.length - 2; i >= 4; i--) {
    const rest = word.slice(i);
    if (known.has(word.slice(0, i)) && [...known].some((k) => k.startsWith(rest))) return [word.slice(0, i), rest];
  }
  return undefined;
}

/** Latin letters without their accents: "degats" is typed for "dégâts"; and hiragana as katakana: a Japanese keyboard shows "すぴ" until the word is turned into "スピ". */
const unaccented = (s: string): string => s.replace(/[\u00c0-\u017f]/g, (c) => c.normalize('NFD').replace(/\p{M}/gu, ''))
  .replace(/[\u3041-\u3096]/g, (c) => String.fromCharCode(c.charCodeAt(0) + 0x60));

const has = (hay: string, words: readonly string[], phrase: string): boolean =>
  phrase.split(/[ ,]+/).every((w) => (w.length <= 3 ? words.includes(w) : hay.includes(w)));

/** Every typed word is in the text, in one of its readings. `typing`: the last word may be the start of one ("lighting re"). */
function reads(text: string, typed: readonly (readonly string[])[], typing = false): boolean {
  const hay = modWords(text).toLowerCase();
  const words = wordsIn(text);
  return typed.every((alts, i) => alts.some((a) => has(hay, words, a) || (typing && i > 0 && i === typed.length - 1 && words.some((w) => w.startsWith(a)))));
}

/**
 * Does the text print the typed numbers itself, beside every other typed word? A modifier that only ever has one value has
 * it in its text ("+1 to Level of all Skills", Ulaman's on an amulet), where `matchesSearch` reads a typed number as a
 * rolled one, the text's X.
 */
function printsTyped(text: string, query: string): boolean {
  if (!/\d/.test(query) || !/\d/.test(text)) return false;
  const hay = modWords(text.replace(/\u2060/g, '').replace(/\u2011/g, '-')).toLowerCase();
  return query.toLowerCase().split(/\s+/).filter(Boolean).every((w) => {
    if (!/\d/.test(w)) return hay.includes(w);
    // The whole number: "30%" is not in "130%", nor "2" in "20".
    const n = w.replace(/^[+-]/, '').replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return new RegExp(`(?:^|[^\\d.,])${n}(?![.,]?\\d)`).test(hay);
  });
}

/**
 * The texts of `texts` that answer what the player typed: the plain search's own, or where it finds none, those that
 * hold the game's words for the typed ones, or the nearest words to a misspelt one; and always those that print the typed
 * numbers themselves. `said`: the same modifier's line in the page's language, searched beside the English.
 */
export function searchTexts(texts: readonly string[], typed: string, said: (text: string) => string | undefined = () => undefined): ReadonlySet<string> {
  const query = unaccented(typed);
  const also = (text: string): string | undefined => { const s = said(text); return s === undefined ? undefined : unaccented(s); };
  const printed = texts.filter((t) => printsTyped(t, query) || printsTyped(also(t) ?? '', query));
  const found = wordsFound(texts, query, also);
  return printed.length > 0 ? new Set([...found, ...printed]) : found;
}

function wordsFound(texts: readonly string[], query: string, also: (text: string) => string | undefined): ReadonlySet<string> {
  const q = query.trim();
  if (!q) return new Set();
  const all = queryWords(q);
  const plain = texts.filter((t) => matchesSearch(t, q) || matchesSearch(also(t) ?? '', q));
  if (plain.length > 0 && !all.some((w) => SHORT.has(w))) return new Set(plain);
  const told = all.filter((w) => !FILLER.has(w));
  const words = told.length > 0 ? told : all;
  if (words.length === 0) return new Set(plain);
  const find = (typed: readonly (readonly string[])[], typing = false): string[] => texts.filter((t) => reads(t, typed, typing) || reads(also(t) ?? '', typed, typing));
  const meant = find(words.map(readings));
  if (meant.length > 0) return new Set(meant);
  if (plain.length > 0) return new Set(plain);
  const known = new Set(texts.flatMap((t) => [...wordsIn(t), ...wordsIn(also(t) ?? '')]));
  const spelt = words.flatMap((w): string[][] => {
    const r = readings(w);
    if (r.some((a) => a.split(/[ ,]+/).every((x) => [...known].some((k) => k.startsWith(x))))) return [r];
    // A misspelt short form's own word counts too ("resistence", "armor").
    const near = new Set([...known, ...Object.keys(MEANS).filter((k) => k.length >= 5)]);
    // Its singular too: "levles" is two slips from "level", "levle" one.
    const close = [w, ...r].map((x) => nearest(x, near)).find((x) => x.length > 0);
    const two = close ? undefined : pair(w, known);
    return two ? two.map((x) => [x]) : [(close ?? []).flatMap((k) => (known.has(k) ? [k] : readings(k)))];
  });
  if (spelt.some((r) => r.length === 0)) return new Set();
  const found = find(spelt);
  return new Set(found.length > 0 ? found : find(spelt, true));
}

/** Words a modifier's text may hold beyond the player's own and still be the one they mean ("life": "+# to maximum Life"). */
const UNSAID = new Set(['maximum', 'items', 'found', 'rate', 'recovery', 'hit', 'bonus', 'level', 'skills', 'adds', 'all', 'per', 'second', 'taken', 'as', 'gain']);
/** Where "maximum" makes a modifier of its own ("+#% to Maximum Fire Resistance" beside "+#% to Fire Resistance"), it has to be said. */
const OWN_MAXIMUM = /maximum .*(?:Resistances?|Block chance)$/i;

/** Always a share, so its number needs no "%": "fire res 40", "30 movement speed", "52 more spell damage", "35 armour also applies to elemental damage", "18 mana cost efficiency". */
const ALWAYS_SHARE = /(?:Resistances?|Speed|also applies to Elemental Damage|more Spell Damage|Mana Cost Efficiency)$/;
/** What "add cold" and "increased phys" stand for: the "Damage" (and a glove's "to Attacks") may be left out, beside "add" or "increased" alone. */
const ADDS_DAMAGE = /^Adds .* (?:Physical|Fire|Cold|Lightning|Chaos) Damage(?: to Attacks)?$/i;
const INCREASED_DAMAGE = /increased (?:Physical|Fire|Cold|Lightning|Chaos|Elemental|Spell) Damage$/i;
/** "57% more spell": of a spell only its damage is ever "more". */
const MORE_SPELL = /^#% more Spell Damage$/i;
/** The game leeches from Physical Damage only, so "mana leech" says it all. */
const LEECH = /^Leech(?:es)? #% of Physical (?:Attack )?Damage as (?:Life|Mana)$/i;

/** Things a player counts ("+2 arrows"): with no word for a level beside them they never mean "+# to Level of all Projectile Skills". */
const COUNTED = new Set(['arrow', 'arrows', 'projectiles']);
/** "all physical skills": the game only raises one damage type's skills as Spell Skills, so "Spell" may be left out beside the type, never without one ("all skills"). */
const TYPED_SPELLS = /to Level of all \w+ Spell Skills$/i;
const LEVEL_WORDS = new Set(['level', 'levels', 'lvl', 'lvls', 'skill', 'skills', 'gem', 'gems']);

/**
 * The one text of `texts` a line in a player's own words stands for ("+40% fire res", "max life"), or undefined where
 * none does or two could. Stricter than the search, which only offers: nothing but the common words above may be left
 * unsaid, and "%", "increased" and "flat" have to agree with the text. `print`: the text with the line's
 * numbers in it, undefined where they don't fit; two texts that print the same are one meaning. Where two fit, one
 * that is all resistances wins over one that is only the elemental ones.
 */
export function textMeant(texts: readonly string[], line: string, print: (text: string) => string | undefined = (t) => t): string | undefined {
  const all = queryWords(line);
  const words = all.filter((w) => !FILLER.has(w));
  if (words.length === 0) return undefined;
  const known = new Set(texts.flatMap(wordsIn));
  const typed = words.map((w, i) => {
    const r = readings(w);
    if (known.has(w) || MEANS[w] || r.some((a) => known.has(a))) return r;
    // A selection that began inside the first word: "rity of Items found".
    const cut = i === 0 && w.length >= 4 ? [...known].filter((k) => k.endsWith(w)) : [];
    return cut.length > 0 ? cut : nearest(w, known);
  });
  if (typed.some((r) => r.length === 0)) return undefined;
  const flat = all.some((w) => w === 'flat' || w === 'added' || w === 'adds');
  const counts = words.some((w) => COUNTED.has(w)) && !words.some((w) => LEVEL_WORDS.has(w));
  const adds = all.some((w) => w === 'add' || w === 'added' || w === 'adds');
  const increase = all.some((w) => w.startsWith('increase'));
  // "69 increase armour": an increase is a share, its "%" said or not.
  const share = /%/.test(line) || (increase && !flat);
  const more = all.includes('more');
  const leech = words.some((w) => w.startsWith('leech'));
  // A site's list prints "#" where the number goes: "+# to Armour" is the flat one.
  const numbered = /[\d#]/.test(line);
  const fits = texts.filter((t) => {
    if (t.includes('\n') || !reads(t, typed)) return false;
    const isShare = /(?:#|\d)%/.test(t);
    if (flat && isShare) return false;
    if (counts && /to Level of all /i.test(t)) return false;
    // A number with no "%" is a flat value and one with it a share; with no number at all either may be meant.
    // A resistance is always a share, so "fire res 40" says enough.
    if ((share || numbered) && isShare !== share && !(isShare && (ALWAYS_SHARE.test(t) || LEECH.test(t)))) return false;
    if (increase && !/increased/i.test(t)) return false;
    const said = new Set(typed.flat().flatMap((a) => a.split(/[ ,]+/)));
    const unsaid = (adds && ADDS_DAMAGE.test(t)) || (increase && INCREASED_DAMAGE.test(t)) ? ['damage', 'attacks'] : more && MORE_SPELL.test(t) ? ['damage'] : leech && LEECH.test(t) ? ['physical', 'attack', 'damage'] : [];
    // Never the damage type itself: "add damage" could be any.
    return wordsIn(t).every((w) => FILLER.has(w) || unsaid.includes(w) || (UNSAID.has(w) && !(w === 'maximum' && OWN_MAXIMUM.test(t))) || (w === 'spell' && TYPED_SPELLS.test(t)) || said.has(w) || (w === 'elemental' && said.has('all')) || [...said].some((x) => x.length > 3 && w.startsWith(x)));
  });
  const able = fits.filter((t) => print(t) !== undefined);
  const plain = able.length > 1 && !typed.flat().includes('elemental') ? able.filter((t) => !/\belemental\b/i.test(t)) : able;
  return new Set(plain.map(print)).size === 1 ? plain[0] : undefined;
}
