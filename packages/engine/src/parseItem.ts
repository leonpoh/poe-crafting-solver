import { readQualityLine } from './quality.ts';

/**
 * The game's own item text, as Ctrl+C puts it on the clipboard.
 *
 * Path of Exile 2 copies a hovered item as a plain-text block: dashed separators between sections, a
 * header naming the class, rarity and base, then properties, then the modifiers. This turns that back
 * into structure. It reads TEXT ONLY and knows nothing about mod pools — `resolveMods` takes the lines
 * from here and finds the mods, and keeping the two apart is what lets the same parser feed a paste
 * box, a fixture, or anything else that produces the same format.
 *
 * TWO FORMATS, and the difference matters enormously. **Ctrl+C** gives bare lines:
 *
 *     Adds 32 to 59 Physical Damage (fractured)
 *     188% increased Physical Damage
 *
 * **Ctrl+Alt+C** ("advanced") prefixes each modifier with its own header:
 *
 *     { Prefix Modifier "Razor-sharp" (Tier: 3) — Damage, Physical, Attack }
 *     Adds 24(23-35) to 51(39-59) Physical Damage
 *
 * That header carries the affix SIDE and the TIER NAME — and the tier name is spelled exactly as this
 * project's data spells it ("Razor-sharp" is a tier of `Bows/LocalPhysicalDamage`). So an advanced
 * paste answers questions the printed line cannot: two mods on one base can share a text and a range
 * and differ only in being a prefix or a suffix, which no amount of reading the line will settle.
 * Prefer the advanced paste wherever it is available, and say so in the UI.
 *
 * TRACED, NOT ASSUMED. The format here is taken from real items pasted into bug reports against
 * Exiled Exchange 2 (Kvan7/Exiled-Exchange-2 issues #686, #797, #856) rather than from PoE1 habit —
 * `Sockets:`, the `(rune)` and `(desecrated)` annotations and the `109(100-119)%` value-with-range
 * are all PoE2-specific and none of them appear in PoE1's format.
 *
 * UNIQUES ARE OUT OF SCOPE, deliberately. They parse, but nothing this app models can modify a
 * unique's modifiers, and a unique's flavour text is prose in an unlabelled section that no rule here
 * distinguishes from a modifier. A caller should refuse `rarity: 'unique'` rather than plan a craft
 * on one.
 */

/** Where a modifier came from. Only `explicit` is craftable — see `resolveMods`. */
export type ModKind = 'explicit' | 'implicit' | 'rune' | 'enchant';

export interface ParsedMod {
  /**
   * The printed lines, ready for `resolveMods`: annotations removed, rolled values kept, and an
   * advanced paste's `(min-max)` hints stripped back to the roll.
   *
   * More than one line only in an advanced paste, where the braces say which lines belong together.
   * A plain paste cannot say, so a hybrid modifier arrives as two entries of one line each — pass the
   * whole list to `resolveMods` and its window matching will rejoin them.
   */
  readonly lines: readonly string[];
  readonly kind: ModKind;
  /** Locked on the item: never removed, and out of every removal pool. */
  readonly fractured: boolean;
  /** Placed by a Desecration. Gates the Well of Souls and the Omen of Light. */
  readonly desecrated: boolean;
  /** Printed as crafted: an Essence's, an Alloy's or, on a jewel, a liquid emotion's. Absent where the text doesn't say so. */
  readonly crafted?: true;
  /** Advanced paste only — the side the game says this modifier is on. */
  readonly side?: 'prefix' | 'suffix';
  /** Advanced paste only — the tier's name, as `Tier.name` spells it. */
  readonly tierName?: string;
  /** Advanced paste only — the tier number the game prints, 1 = best. Settles a tier whose name several
   *  tiers share (a rune's hybrid prints "Uhtred's" on all three). */
  readonly tierNumber?: number;
  /** The trade site's or a mod list's label on the line, "P1" or "S2": the side it is on, and its tier there (1 = best). */
  readonly label?: { readonly side: 'prefix' | 'suffix'; readonly tier: number };
}

export interface ParsedItem {
  readonly itemClass?: string;
  readonly rarity?: 'normal' | 'magic' | 'rare' | 'unique';
  /**
   * The name lines, verbatim. A Rare or Unique prints two — the rolled name then the base — so the
   * base is the LAST of them. A Normal prints one, which is the base. A Magic item also prints one,
   * but it is the base wrapped in the affixes' words ("Fine Bow of the Wind"), so the base has to be
   * searched for rather than read off; `findBaseInName` does that.
   */
  readonly nameLines: readonly string[];
  readonly itemLevel?: number;
  readonly quality?: number;
  /**
   * The catalyst whose type the quality is, on a ring or amulet: "Quality (Fire Modifiers): +20%" reads
   * `xophs` (`readQualityLine`, quality.ts). Absent for plain quality.
   */
  readonly qualityCatalyst?: string;
  readonly corrupted: boolean;
  /** The item carries the "Unmodifiable" flag. */
  readonly unmodifiable: boolean;
  /** The item carries the "Mirrored" flag (a Mirror of Kalandra copy): it cannot be modified. */
  readonly mirrored: boolean;
  /** The item carries the "Unidentified" flag: its modifiers are not in the text, so none are read. */
  readonly unidentified: boolean;
  /** The item carries the "Sanctified" flag (an Omen of Sanctification and a Divine Orb): most crafting can't touch it. */
  readonly sanctified: boolean;
  readonly mods: readonly ParsedMod[];
  /** True when the paste carried `{ … Modifier … }` headers, so sides and tiers are known. */
  readonly advanced: boolean;
}

/** A line of four or more dashes separates the sections. */
const SEPARATOR = /^-{4,}$/;

/**
 * How to use the item, which the game prints under its modifiers: a jewel's "Place into an allocated Jewel Socket on the
 * Passive Skill Tree. Right click to remove from the Socket." and a quiver's "Can only be equipped if you are wielding a
 * Bow." (both on poe2db's item pages, read 2026-12-24). Read as modifiers, they gave every pasted jewel and quiver a
 * line "not read".
 */
const HELP = /^(?:Place into an? |Can only be equipped |Right[- ]click to |Used (?:automatically )?when )/i;

/** Marks a chat, a forum or a web page adds: a code fence, invisible joiners, no-break spaces and typographic minus signs. */
const plainLine = (line: string): string =>
  (/^\s*```\w*\s*$/.test(line) ? '' : line.replace(/[\u200b\u2060\ufeff]/g, '').replace(/\u00a0/g, ' ').replace(/[\u2011\u2212]/g, '-').trim());

/** `Label: value` — every property line has this shape and no modifier does. */
const PROPERTY = /^[^:]+: /;

/** The flag alone, or with the item's tier after it. */
const UNIDENTIFIED = /^Unidentified(?:\s*\(.*\))?$/;

/** What the game prints above the name of an item the character cannot use; the name then has a section of its own. */
const CANNOT_USE = /^You cannot use this item\b/;

/** Longer than any line of an item, a whole one that lost its line breaks included: a wall of text is no item, and reading one froze the page. */
const LONGEST_LINE = 10_000;

/** Trailing flags that occupy a section of their own. */
const FLAGS = new Set([
  'Corrupted', 'Twice Corrupted', 'Sanctified', 'Fractured Item', 'Mirrored', 'Unmodifiable', 'Split', 'Desecrated',
  'Unidentified', 'Note', 'Can only be equipped by a Mercenary',
]);

/**
 * `{ Prefix Modifier "Razor-sharp" (Tier: 3) — Damage, Physical }` and its plainer variants — including
 * the qualified ones the game prints for a mod with a history: `{ Fractured Suffix Modifier … }`,
 * `{ Desecrated Prefix Modifier … }`, `{ Crafted Suffix Modifier … }`. Group 1 holds the qualifiers.
 */
const GROUP = /^\{\s*((?:\w+\s+)*?)(\w+)\s+Modifier(?:\s+"([^"]*)")?(?:\s+\(Tier:\s*(\d+)\))?/i;

/** What Ctrl+Alt+C prints after a modifier with nothing to scale: "+20% to Maximum Quality — Unscalable Value". */
const UNSCALABLE = /\s*[—–-]+\s*Unscalable Value(?=\s*(?:\(\w+\)\s*)?$)/i;

/** The skill an item brings: its base's own line, unless the game marks it: a Bloodvial's suffix is "(fractured)", under a header of its own on Ctrl+Alt+C. */
const GRANTS_SKILL = /^Grants Skill: /i;

/** A base's own line no modifier shares, on a copy that lost its "(implicit)": a belt's (the modifier says "+1 Charm Slot"), a bow's. */
const BASE_LINE = /^(?:Has \d+ Charm Slots?|\d+% reduced Projectile Range)$/i;

/** An anointed passive ("Allocates Doomsayer") without its "(enchant)"; a modifier only ever says "Allocates a random …". */
const ANOINT = /^Allocates (?!an? )/i;

/** What a socketed rune gives, without its "(rune)": Astrid's Creativity's own line, "Can roll Destruction modifiers" (Thrud's Might and its like), and a bonus the game heads "Bonded:". No modifier says any. */
const RUNE_LINE = /^(?:Can have \d+ additional Crafted Modifiers?$|Can roll \w+ modifiers$|Bonded: )/i;

/** The game's line for a modifier the data names without its verb (`PerfectEssence_EssenceAbyss`). */
const MARK = /^Bears the (?=Mark of the Abyssal Lord$)/i;

/** An annotation the game appends to a modifier line. */
const ANNOTATION = /\s*\((implicit|rune|enchant|fractured|desecrated|crafted|scourge)\)\s*$/i;

/** `109(100-119)%` — an advanced paste shows the roll, then the tier's range. Keep the roll. */
const stripRollHint = (line: string): string =>
  line.replace(/(\d+(?:\.\d+)?)\(-?\d+(?:\.\d+)?(?:-(?:-?\d+(?:\.\d+)?))?\)/g, '$1');

/**
 * `+(150–164) to maximum Mana` — a tier's RANGE with no roll, as a mod list prints it (poe2db, Craft of
 * Exile, the trade site's mod picker). A player asking for a finished item copies those lines, and none
 * was read (a player's Shrine Sceptre, 2026-12-03). Read the range as its middle value: it lies inside
 * that tier, and away from the ends where a neighbouring tier's range can overlap. Integer ends keep an
 * integer middle (rounded down, still inside the range).
 */
const RANGE = /(^|[^\d)])\((-?\d+(?:\.\d+)?)\s*[–—-]\s*(-?\d+(?:\.\d+)?)\)/g;
const middleOfRange = (line: string): string =>
  line.replace(RANGE, (_m, before: string, lo: string, hi: string) => {
    const a = Number(lo);
    const b = Number(hi);
    const mid = Number.isInteger(a) && Number.isInteger(b) ? Math.floor((a + b) / 2) : (a + b) / 2;
    return `${before}${mid}`;
  });

/**
 * `+(42–45) to maximum ManaP1` — a mod list's tier tag (P1 = prefix tier 1, S2 = suffix tier 2), glued to
 * the end of the line when copied; the trade site's own stands in front of it (`looseItem` puts it behind). The game never
 * prints one: it is no part of the line, and it says the side.
 */
const TIER_TAG = /(?:(?<=[a-z%)])|(?<=\S)\s)([PS])(\d{1,2})$/;
const stripTierTag = (line: string): string => line.replace(TIER_TAG, '').trimEnd();
function labelOf(line: string): ParsedMod['label'] {
  const m = TIER_TAG.exec(line);
  return m ? { side: m[1] === 'P' ? 'prefix' : 'suffix', tier: Number(m[2]) } : undefined;
}

const stripRangeHint = (line: string): string => middleOfRange(stripRollHint(stripTierTag(line)));

const RARITIES: Record<string, ParsedItem['rarity']> = {
  normal: 'normal', magic: 'magic', rare: 'rare', unique: 'unique',
};

interface Annotated { readonly text: string; readonly kind?: ModKind; readonly flags?: readonly Flag[] }
type Flag = 'fractured' | 'desecrated' | 'crafted';

/** Split a modifier line from the annotations the game appended to it: a crafted modifier can be fractured too, so there can be two. */
function annotation(printed: string): Annotated {
  const line = printed.replace(UNSCALABLE, '').replace(MARK, '');
  const m = ANNOTATION.exec(line);
  if (GRANTS_SKILL.test(line) && !m) return { text: line, kind: 'implicit' };
  if (!m) return BASE_LINE.test(line) ? { text: line, kind: 'implicit' } : ANOINT.test(line) ? { text: line, kind: 'enchant' } : RUNE_LINE.test(line) ? { text: line, kind: 'rune' } : { text: line };
  const text = line.slice(0, m.index).trimEnd();
  switch (m[1]!.toLowerCase()) {
    case 'implicit': return { text, kind: 'implicit' };
    case 'rune': return { text, kind: 'rune' };
    case 'enchant': return { text, kind: 'enchant' };
    case 'fractured': return flagged(text, 'fractured');
    case 'desecrated': return flagged(text, 'desecrated');
    case 'crafted': return flagged(text, 'crafted');
    default: return { text };   // `scourge` — an explicit mod either way
  }
}

/** A marked line, with any mark printed before that one. */
function flagged(text: string, flag: Flag): Annotated {
  const before = ANNOTATION.test(text) ? annotation(text) : { text };
  return { ...before, flags: [...(before.flags ?? []), flag] };
}

/** A `{ … }` header glued onto the line before it or after it, as a copy that lost its line breaks has it, on a line of its own. */
export const headersApart = (text: string): string => text
  .replace(/(\S)[ \t]*(\{ ?(?:\w+ ){1,4}Modifier\b)/gi, '$1\n$2')
  .replace(/(\{ ?(?:\w+ ){1,4}Modifier\b[^{}\n]*\})[ \t]*(?=\S)/gi, '$1\n');

/** A `{ … }` header a chat or a narrow page broke over a few lines, on one line again. */
function wholeHeaders(lines: readonly string[]): string[] {
  const out: string[] = [];
  for (let i = 0; i < lines.length; i++) {
    const end = /^\{[^}]*$/.test(lines[i]!) ? lines.slice(i, i + 5).findIndex((l) => l.includes('}')) : -1;
    if (end > 0) { out.push(lines.slice(i, i + end + 1).join(' ')); i += end; } else out.push(lines[i]!);
  }
  return out;
}

/**
 * Read one section of modifier lines.
 *
 * In an advanced paste a `{ … }` header opens a group and the lines under it are one modifier; in a
 * plain paste there are no headers and each line stands alone, which is the honest reading since
 * nothing in the text says otherwise.
 */
function readMods(section: readonly string[]): ParsedMod[] {
  const mods: ParsedMod[] = [];
  let open: { side?: 'prefix' | 'suffix'; tierName?: string; tierNumber?: number; kind?: ModKind; fractured?: boolean; desecrated?: boolean; crafted?: boolean; lines: string[] } | undefined;

  const close = () => {
    if (!open || open.lines.length === 0) return;
    const flags = open.lines.map(annotation);
    const label = flags.length === 1 ? labelOf(flags[0]!.text) : undefined;
    mods.push({
      lines: flags.map((f) => stripRangeHint(f.text)),
      // A header that says a side names a modifier, whatever its words are.
      kind: open.kind ?? (open.side || label ? 'explicit' : undefined) ?? flags.find((f) => f.kind)?.kind ?? 'explicit',
      fractured: open.fractured === true || flags.some((f) => f.flags?.includes('fractured')),
      desecrated: open.desecrated === true || flags.some((f) => f.flags?.includes('desecrated')),
      ...(open.crafted === true || flags.some((f) => f.flags?.includes('crafted')) ? { crafted: true as const } : {}),
      ...(open.side ? { side: open.side } : {}),
      ...(open.tierName ? { tierName: open.tierName } : {}),
      ...(open.tierNumber ? { tierNumber: open.tierNumber } : {}),
      ...(label && !open.side ? { label } : {}),
    });
    open = undefined;
  };

  for (const line of section) {
    const g = GROUP.exec(line);
    if (g) {
      close();
      const qualifiers = (g[1] ?? '').toLowerCase();
      const word = g[2]!.toLowerCase();
      open = {
        lines: [],
        ...(word === 'prefix' || word === 'suffix' ? { side: word } : {}),
        ...(g[3] ? { tierName: g[3] } : {}),
        ...(g[4] ? { tierNumber: Number(g[4]) } : {}),
        ...(word === 'implicit' ? { kind: 'implicit' as const } : {}),
        ...(qualifiers.includes('fractured') ? { fractured: true } : {}),
        ...(qualifiers.includes('desecrated') ? { desecrated: true } : {}),
        ...(qualifiers.includes('crafted') ? { crafted: true } : {}),
      };
      continue;
    }
    if (open) { open.lines.push(line); continue; }
    // No header: one line, one modifier.
    open = { lines: [line] };
    close();
  }
  close();
  return mods;
}

/**
 * Parse a Ctrl+C (or Ctrl+Alt+C) item block.
 *
 * Returns `null` for text that is not an item — a paste box gets whatever was on the clipboard, and
 * a wrong guess about arbitrary text is worse than saying nothing.
 */
export function parseItemText(text: string): ParsedItem | null {
  if (text.split(/[\r\n]/).some((l) => l.length > LONGEST_LINE)) return null;
  const lines = wholeHeaders(headersApart(text.replace(/\r\n?/g, '\n')).split('\n').map(plainLine));
  const sections: string[][] = [[]];
  for (const line of lines) {
    if (SEPARATOR.test(line.trim())) sections.push([]);
    else if (line.trim().length > 0) sections[sections.length - 1]!.push(line);
  }
  const head = sections[0];
  if (!head || head.length === 0) return null;

  let itemClass: string | undefined;
  let rarity: ParsedItem['rarity'];
  const nameLines: string[] = [];
  for (const line of head) {
    const cls = /^Item Class:\s*(.+)$/.exec(line);
    const rar = /^Rarity:\s*(.+)$/.exec(line);
    if (cls) itemClass = cls[1]!.trim();
    else if (rar) rarity = RARITIES[rar[1]!.trim().toLowerCase()];
    else if (!CANNOT_USE.test(line)) nameLines.push(line.trim());
  }
  // `Rarity:` is the one line every item has and nothing else does. Without it this is not an item.
  if (rarity === undefined) return null;

  const apart = nameLines.length === 0 && head.some((l) => CANNOT_USE.test(l));
  if (apart) nameLines.push(...(sections[1] ?? []).map((l) => l.trim()));

  let itemLevel: number | undefined;
  let quality: number | undefined;
  let qualityCatalyst: string | undefined;
  let corrupted = false;
  let mirrored = false;
  let unidentified = false;
  let sanctified = false;
  let unmodifiable = false;
  const mods: ParsedMod[] = [];
  let advanced = false;

  const body = sections.slice(apart ? 2 : 1);
  // What stands above the Item Level line is the item's own numbers and requirements, never a modifier: a site's copy
  // prints them over several lines ("Requirements:", "Level: 65", "Dex: 100"), and the first was read as one.
  const levelAt = body.findIndex((section) => section.some((l) => /^Item Level:/.test(l)));
  for (const [at, all] of body.entries()) {
    const section = all.filter((l) => !HELP.test(l));
    if (section.length === 0) continue;
    if (at < levelAt && !section.some((l) => GROUP.test(l) || ANNOTATION.test(l)) && !section.every((l) => PROPERTY.test(l))) {
      const q = section.map(readQualityLine).find((x) => x !== undefined);
      if (q) { quality = q.quality; if (q.catalyst) qualityCatalyst = q.catalyst.id; }
      continue;
    }
    if (section.every((l) => FLAGS.has(l.trim()) || UNIDENTIFIED.test(l) || /^Note:/.test(l))) {
      if (section.some((l) => l.trim() === 'Corrupted' || l.trim() === 'Twice Corrupted')) corrupted = true;
      if (section.some((l) => l.trim() === 'Mirrored')) mirrored = true;
      if (section.some((l) => UNIDENTIFIED.test(l))) unidentified = true;
      if (section.some((l) => l.trim() === 'Sanctified')) sanctified = true;
      if (section.some((l) => l.trim() === 'Unmodifiable')) unmodifiable = true;
      continue;
    }
    // A modifier's header has a colon too ("(Tier: 1)"): over "Grants Skill: Decompose" alone, both lines looked like properties.
    if (section.every((l) => PROPERTY.test(l)) && !section.some((l) => GROUP.test(l))) {
      for (const l of section) {
        const il = /^Item Level:\s*(\d+)/.exec(l);
        const q = readQualityLine(l);
        if (il) itemLevel = Number(il[1]);
        if (q) {
          quality = q.quality;
          if (q.catalyst) qualityCatalyst = q.catalyst.id;
        }
      }
      continue;
    }
    if (section.some((l) => GROUP.test(l))) advanced = true;
    mods.push(...readMods(section));
  }

  return {
    ...(itemClass === undefined ? {} : { itemClass }),
    rarity,
    nameLines,
    ...(itemLevel === undefined ? {} : { itemLevel }),
    ...(quality === undefined ? {} : { quality }),
    ...(qualityCatalyst === undefined ? {} : { qualityCatalyst }),
    corrupted,
    mirrored,
    unidentified,
    sanctified,
    unmodifiable,
    mods,
    advanced,
  };
}

/** The lines of every modifier of one kind, flattened — what `resolveMods` takes. */
export function linesOfKind(item: ParsedItem, kind: ModKind): string[] {
  return item.mods.filter((m) => m.kind === kind).flatMap((m) => [...m.lines]);
}
