// What the page shows in English, said in the player's language: the game's own names and modifier wording, and the
// site's sentences that are built in English by the planner's words helpers (words.ts, LevelLadder, stateWords).
//
// Two sources, per language. `game`: the game client's text (data/i18n/game/<lang>.json, tools/refresh/game_i18n.mjs,
// from Exiled Exchange 2): a name by its English name, a modifier line by its shape (tools/refresh/modShape.mjs).
// `phrases`: the site's sentences (data/i18n/phrases/<lang>.json), keyed by the English sentence with each part
// that varies written `{name}`: "Aims for {mods}" → "Ziel: {mods}". A part is said in the language in turn, so a
// sentence's modifier, orb or base reads as the game says it. Anything this cannot say is left in English, whole.
//
// Pure: no DOM. src/simple/GameTextLayer.tsx applies it to the page. The page's own words (data/i18n/<lang>.json,
// `t()`) do not come here.
import { VALUE, modShape } from '../../tools/refresh/modShape.mjs';

export interface GameData {
  readonly names: Readonly<Record<string, string>>;
  readonly mods: Readonly<Record<string, string>>;
  /** Other wordings of the same line that a client prints (game_i18n_more.mjs). */
  readonly also?: Readonly<Record<string, readonly string[]>>;
}
export type Phrases = Readonly<Record<string, string>>;

/** Join words: an item's mods "A · B", moves joined "A + B", a list "A or B" / "A and B" / "A, B". */
const LISTS = [' · ', ' / ', ' + ', ' or ', ' and ', ', '] as const;
/** A phrase key's list words, said in the language: `@or`, `@and`, `@comma` in the phrases file ("+", "/" and "·" are the same in all). `@stop`: the full stop. */
const LIST_KEYS: Readonly<Record<(typeof LISTS)[number], string>> = { ' · ': '@dot', ' / ': '@slash', ' + ': '@plus', ' or ': '@or', ' and ': '@and', ', ': '@comma' };
/** A name written with a curly apostrophe ("Serle’s Triumph") is the game's name with a straight one. */
const straight = (s: string): string => s.replace(/’/g, "'");
/** One result of a roll, as the planner words it (words.ts `resultWords`). */
const RESULT = /\b(?:lands?|removed|locks|swapped|fractured)\b/;
/** Whether every bracket opened in `s` is closed in it. */
const closed = (s: string): boolean => s.split('(').length === s.split(')').length;
/** How deep a sentence's parts are said in turn (a part of a part of a part). */
const DEPTH = 10;
/** No breaking a value apart: a word joiner after its sign, a non-breaking hyphen in its range. */
const keepWhole = (v: string): string => v.replace(/^([+-])/, '$1⁠').replace(/(\d)\s*-\s*(\d)/g, '$1‑$2').replace(/(\d)\s*–\s*(\d)/g, '$1⁠–⁠$2');

interface Template { readonly re: RegExp; readonly names: readonly string[]; readonly to: string }

function compile(phrases: Phrases): { exact: Map<string, string>; templates: Template[] } {
  const exact = new Map<string, string>();
  const templates: (Template & { readonly fixed: number })[] = [];
  for (const [en, to] of Object.entries(phrases)) {
    if (en.startsWith('@')) continue;
    if (!/\{\w+\}/.test(en)) { exact.set(en, to); continue; }
    const names: string[] = [];
    const src = en.split(/(\{\w+\})/g).map((part, i, all) => {
      const m = /^\{(\w+)\}$/.exec(part);
      if (!m) return part.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
      names.push(m[1]!);
      // A sentence that starts with its count starts with a number, never with words before it: "Next: 3 Orbs of Annulment" is "Next:"
      // and a move, and "1 in 685.7 million" is a chance. Korean and Japanese write the number elsewhere, so both read as another one:
      // "after the Orb of Annulment: 3", "once in 685.7 … million" (2026-12-31).
      return m[1] !== 'n' ? '(.+?)' : i === 1 && all[0] === '' ? '([^\\p{L}:]*?\\d[^\\p{L}:]*?)' : '((?:(?!: ).)+?)';
    }).join('');
    templates.push({ re: new RegExp(`^${src}$`, 'su'), names, to, fixed: en.replace(/\{\w+\}/g, '').length });
  }
  // The most specific sentence first: the one with the most fixed words.
  templates.sort((a, b) => b.fixed - a.fixed);
  return { exact, templates };
}

/**
 * A low roll's short name on the step cards ("maximum Life", lowRoll.ts) by the line it stands for ("+(60–79) to maximum
 * Life"). The short name is no line of the game's, and says too little to find one ("Accuracy Rating" is a number or a
 * percentage), so whoever makes it says here what it is short for, and the languages say that line.
 */
const LOW = new Map<string, string>();
let lowAt = 0;
/**
 * The numbers of a line as X: a low roll is none of the numbers asked for. A tier can be one number ("20% reduced Attribute
 * Requirements"): it is the first of a line with no range, and a low roll read "20% (niedrig)" (2026-12-30). A number beside a
 * range ("per 100 maximum Life") is every tier's, and stays.
 */
const unnumbered = (line: string): string => {
  const said = line.replace(/\([\d.]+[–-][\d.]+\)/g, 'X');
  return /\bX\b/.test(said) ? said : said.replace(/\d+(?:\.\d+)?/, 'X');
};
export const rememberLow = (short: string, line: string): void => {
  const said = unnumbered(line);
  if (LOW.get(short) !== said) { LOW.set(short, said); lowAt++; }
};

type Sep = (typeof LISTS)[number];
/** How a sentence was put together: from the phrases file's own sentence and its parts, or from others in a row. */
type Made = { readonly en: string; readonly parts: Readonly<Record<string, string>> } | { readonly list: readonly string[]; readonly sep: Sep };
/**
 * The page's sentences by how each was made. The languages used to find a sentence's parts again by its words, and a mod's own words cut
 * it in the wrong place ("A or B lands", "Adds 1 to X … removed"): fifteen of the last scans' card bugs. Whoever builds one says so
 * here (`phrase`, `inRow`), and its parts are said where they stand. The oldest go once there are too many: those are read by their words.
 */
const MADE = new Map<string, Made>();
const MADE_MOST = 20_000;
const made = (s: string, how: Made): string => {
  if (MADE.delete(s) || MADE.size < MADE_MOST) MADE.set(s, how);
  else { MADE.delete(MADE.keys().next().value!); MADE.set(s, how); }
  return s;
};
/**
 * A sentence of the phrases files (`data/i18n/phrases`), with its parts in: `phrase('Aims for {mods}', { mods })`. One kept there as `@…` is
 * never looked for by its words: it would take a longer sentence as its part.
 */
export const phrase = (en: string, parts: Readonly<Record<string, string>>): string => made(en.replace(/\{(\w+)\}/g, (all, n: string) => parts[n] ?? all), { en, parts });
/** Was `s` built from its parts here? */
export const isMade = (s: string): boolean => MADE.has(s);
/** Sentences or names in a row, each said on its own. */
export const inRow = (list: readonly string[], sep: Sep): string => (list.length > 1 ? made(list.join(sep), { list: [...list], sep }) : list[0] ?? '');

export interface TextTranslator {
  /** `s` in the language, or `s` itself when it cannot be said. Surrounding spaces are kept. */
  readonly say: (s: string) => string;
  /** A modifier line in the language, or undefined: the mod search reads it beside the English. */
  readonly mod: (line: string) => string | undefined;
  /** An English name (base, orb, omen…) in the language, or undefined. */
  readonly name: (n: string) => string | undefined;
}

/**
 * The essences that come in one strength only ("Essence of Hysteria") are "Perfect Essence of Hysteria" in the mods file, and
 * so on the cards. The game has no such name: a language read half in English ("Perfect Сущность истерии").
 */
function withPerfect(names: Readonly<Record<string, string>>): Readonly<Record<string, string>> {
  const more: Record<string, string> = {};
  for (const [en, to] of Object.entries(names)) if (en.startsWith('Essence of ') && !names[`Perfect ${en}`]) more[`Perfect ${en}`] = to;
  return { ...names, ...more };
}

/** `onMiss`: told each sentence with letters that nothing could say (to list what the phrases files are missing). */
export function makeTextTranslator(game: GameData | undefined, phrases: Phrases | undefined, onMiss?: (s: string) => void): TextTranslator {
  const names = withPerfect(game?.names ?? {});
  const mods = game?.mods ?? {};
  const { exact, templates } = compile(phrases ?? {});
  // Keyed by depth too: a part met at the cut-off says less than the same words met shallower, and the translator lives
  // for the whole visit, so a depth-blind memo let a sentence first met deep in a list stay English everywhere after.
  const memo = new Map<string, string | null>();
  let memoLow = lowAt;

  const name = (n: string): string | undefined => names[n] ?? names[straight(n)];
  /** The game's names of two words or more, longest first, for finding one inside a sentence said some other way. */
  let inside: RegExp | null | undefined;
  const insideRe = (): RegExp | null => {
    if (inside !== undefined) return inside;
    const many = Object.keys(names).filter((n) => n.includes(' ') && n.length >= 8).sort((a, b) => b.length - a.length);
    inside = many.length ? new RegExp(`(?<!\\p{Script=Latin})(?:${many.map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|')})(?!\\p{Script=Latin})`, 'gu') : null;
    return inside;
  };
  /** `to` with the line's values in its places, or undefined where it has too few places: a number would be lost. */
  const filled = (to: string, values: readonly string[]): string | undefined => {
    let i = 0;
    // `{2}`: the English line's second value, where the language names them in another order (game_i18n_more.mjs).
    const out = to.replace(/([+-]?)(?:#|\{(\d)\})/g, (_, sign: string, n?: string) => {
      i++;
      const value = values[n ? Number(n) - 1 : i - 1] ?? '#';
      // A wording with a sign of its own ("횟수 +#회") takes the line's instead: "++1" was drawn.
      return keepWhole(/^[+-]/.test(value) ? value : sign + value);
    });
    return i >= values.length ? out : undefined;
  };
  const mod = (line: string): string | undefined => {
    // "Adds X to Y …" (words.ts `modName`): the Y is a value too.
    const [two] = /\bX to Y\b/.exec(line) ?? [];
    const plain = two ? line.replace(two, 'X to X') : line;
    const shape = modShape(plain);
    const to = mods[shape];
    if (to === undefined) return undefined;
    const values: string[] = [...(plain.match(VALUE) ?? [])];
    if (two) values[values.indexOf('X') + 1] = 'Y';
    // The wording shown can have a number written out ("pro 100 maximalem Leben") that the English line counts as a value.
    // Another wording of the line then has a place for each one. None does: say nothing rather than drop a number.
    for (const t of [to, ...(game?.also?.[shape] ?? [])]) {
      const said = filled(t, values);
      if (said !== undefined) return said;
    }
    return undefined;
  };

  const comma = phrases?.['@comma'] ?? ', ';
  const stop = phrases?.['@stop'] ?? '.';
  /** Every one of `parts` in the language, or undefined when one of them can't be said. */
  const all = (parts: readonly string[], depth: number): string[] | undefined => {
    const said = parts.map((p) => core(p, depth + 1));
    return said.every((x): x is string => x !== null) ? said : undefined;
  };
  /** `s` by its pieces, each known on its own: its sentences, itself less its full stop or its capital. */
  function pieces(s: string, depth: number): string | null {
    const sentences = s.split(/(?<=[.!?]) (?=\S)/);
    if (sentences.length > 1) return all(sentences, depth)?.join(stop === '.' ? ' ' : '') ?? null;
    if (/[^.]\.$/.test(s)) { const said = core(s.slice(0, -1), depth + 1); return said === null ? null : said + stop; }
    if (/^\p{Lu}\p{Ll}/u.test(s)) {
      const said = core(s.charAt(0).toLowerCase() + s.slice(1), depth + 1);
      return said === null ? null : said.charAt(0).toUpperCase() + said.slice(1);
    }
    return null;
  }

  /** `to` with each part in its place, said in the language, and whether every one could be. */
  function fill(to: string, parts: Readonly<Record<string, string>>, depth: number): { readonly out: string; readonly whole: boolean } {
    let whole = true;
    const out = to.replace(/\{(\w+)\}/g, (all, n: string) => {
      const part = parts[n];
      if (part === undefined) return all;
      // A number, a cost or a step ("2.3", "1.7 div") reads the same in every language.
      if (!/\p{L}/u.test(part.replace(/\b(?:div|ex|chaos)\b/g, ''))) return part;
      const said = core(part, depth + 1);
      if (said === null) whole = false;
      return said ?? part;
    });
    return { out, whole };
  }

  /** The core of `s` in the language, or null when no part of the site's words knows it. */
  function core(s: string, depth: number): string | null {
    if (s === '') return null;
    if (memoLow !== lowAt) { memo.clear(); memoLow = lowAt; }
    const key = `${depth}\u0000${s}`;
    const hit = memo.get(key);
    if (hit !== undefined) return hit;
    const found = ((): string | null => {
      const ex = exact.get(s) ?? name(s);
      if (ex !== undefined) return ex;
      // A line with no number is one too ("Loads an additional bolt"): asked for by its numbers alone, it stayed in English.
      const m = mod(s);
      if (m !== undefined) return m;
      if (depth >= DEPTH) return null;
      // Said as it was made, where its maker told: no guess at where its parts begin.
      const how = MADE.get(s);
      if (how && 'list' in how) {
        const said = all(how.list, depth);
        if (said) return said.join(phrases?.[LIST_KEYS[how.sep]] ?? how.sep);
      } else if (how) {
        const to = phrases?.[how.en] ?? phrases?.[`@${how.en}`];
        const { out, whole } = to === undefined ? { out: '', whole: false } : fill(to, how.parts, depth);
        if (whole) return out;
      }
      // The player's own item, whose roll the paste does not show: "+60 or more to maximum Life" is the line, or more.
      if (/\d%? or more\b/.test(s)) {
        const line = mod(s.replace(/(\d%?) or more\b/g, '$1'));
        if (line !== undefined && phrases?.['@orMore']) return phrases['@orMore'].replace('{mod}', line);
      }
      // An item on the plan map, and what is in its way: each is said alone, or a sentence's words would take them as one part.
      // Not a "; " inside brackets ("go to step 4 (Rare · …; Life is below the tier you asked)"): cut there, neither half is a sentence.
      if (s.includes('; ') && s.split('; ').every(closed)) {
        const said = all(s.split('; '), depth);
        if (said) return said.join(phrases?.['@semi'] ?? '; ');
      }
      // A roll's results in a row ("a prefix you did not ask for lands · a suffix you did not want is removed"): each is said alone,
      // or a sentence's words take the row as one part ("удалён лишний выпал лишний префикс · суффикс", 2026-12-30).
      const row = s.split(' · ');
      if (row.length > 1 && row.every((x) => RESULT.test(x))) {
        const said = all(row, depth);
        if (said) return said.join(phrases?.['@dot'] ?? ' · ');
      }
      // An item that holds only a mod in the way ("Magic · Life is below the tier you asked"): its rarity is no part of the mod's name.
      const kind = /^(Magic|Rare) · ([^;·]+ (?:is below the tier you asked|blocks a mod you want|is not one you asked for))$/s.exec(s);
      if (kind) {
        const said = all([kind[1]!, kind[2]!], depth);
        if (said) return said.join(phrases?.['@dot'] ?? ' · ');
      }
      const low = LOW.get(s);
      if (low !== undefined && low !== s) return core(low, depth + 1);
      // A sentence whose every part is said wins; else the first whose fixed words fit, its unknown parts in English.
      let partial: string | null = null;
      // A roll's results in a row ("A lands, B removed"): each is said alone, or a sentence's words would take the row as one part.
      const clauses = s.startsWith('Keep ') ? [s] : s.split(/(?<=\b(?:lands|removed|but below your tier)), (?!but below)/);
      if (clauses.length > 1) {
        const said = all(clauses, depth);
        if (said) return said.join(comma);
      }
      // A line's note in brackets ("Junk: low X (modifier level 46+)") is no part of the mod the line names.
      const noted = /^(?:(.+) )?\(([^()]*)\)$/s.exec(s);
      if (noted) {
        const said = all(noted[1] === undefined ? [noted[2]!] : [noted[1], noted[2]!], depth);
        if (said) return `${said.length > 1 ? `${said[0]!} ` : ''}(${said[said.length - 1]!})`;
      }
      // "<move>, then start over (75%; otherwise go to step 3 (…))": first by what follows the move, or a sentence naming a bone
      // and its omens takes all of it as the omens.
      const other = /^(.+) \((\d+%); otherwise (.+)\)$/s.exec(s);
      const otherTo = phrases?.['{next} ({p}; otherwise {then})'];
      if (other && otherTo) {
        const said = all([other[1]!, other[3]!], depth);
        if (said) return otherTo.replace(/\{(\w+)\}/g, (_, n: string) => (n === 'p' ? other[2]! : said[n === 'next' ? 0 : 1]!));
      }
      for (const tp of templates) {
        const got = tp.re.exec(s);
        if (!got) continue;
        const { out, whole } = fill(tp.to, Object.fromEntries(tp.names.map((n, i) => [n, got[i + 1]!])), depth);
        if (whole) return out;
        partial ??= out;
      }
      // A mod of two lines ("increased Armour", "to Stun Threshold"): each line is a line of the game's.
      if (s.includes('\n')) {
        const said = all(s.split('\n'), depth);
        if (said) return said.join('\n');
      }
      for (const sep of LISTS) {
        if (!s.includes(sep)) continue;
        // "Prefix, for part 2" is one of an item's mods, not two.
        const parts = sep === ', ' ? s.split(/, (?!for part \d)/) : s.split(sep);
        if (parts.length < 2) continue;
        const said = parts.map((p) => core(p, depth + 1));
        if (said.every((x): x is string => x !== null)) return said.join(phrases?.[LIST_KEYS[sep]] ?? sep);
      }
      const whole = pieces(s, depth);
      if (whole !== null) return whole;
      return partial;
    })();
    memo.set(key, found);
    return found;
  }

  const say = (s: string): string => {
    const m = /^(\s*)([\s\S]*?)(\s*)$/.exec(s)!;
    let said = core(m[2]!, 0);
    if (said === null) {
      // Words said elsewhere (the page's own catalog) can still carry a game name in English: say the name alone.
      const re = insideRe();
      const named = re ? m[2]!.replace(re, (n) => names[n] ?? n) : m[2]!;
      if (named !== m[2]) said = named;
    }
    if (said === null) { if (onMiss && /\p{L}{2}/u.test(m[2]!)) onMiss(m[2]!); return s; }
    return `${m[1]}${said}${m[3]}`;
  };
  return { say, mod, name };
}

/** English: nothing to say, everything as it is. */
export const SAME: TextTranslator = { say: (s) => s, mod: () => undefined, name: () => undefined };

let current: TextTranslator = SAME;
/** The page's translator, for the pure helpers that search what the player types (the mod and base searches). */
export const currentText = (): TextTranslator => current;
export const setCurrentText = (t: TextTranslator): void => { if (t === current) return; current = t; watching.forEach((f) => f()); };
const watching = new Set<() => void>();
/** Calls `f` whenever the page's translator changes, until the returned stop is called. */
export const watchCurrentText = (f: () => void): (() => void) => { watching.add(f); return () => { watching.delete(f); }; };
