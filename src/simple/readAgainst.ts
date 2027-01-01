// Reading a paste on the plan form: a whole item copied in game, or bare mod lines read against the base the
// player picked.
import type { ItemBase, PatchData } from '../../packages/engine/src/types.ts';
import { baseNameIndex, findBase } from '../../packages/engine/src/baseLookup.ts';
import { parseItemText } from '../../packages/engine/src/parseItem.ts';
import { limitsOf, magicLimits } from '../../packages/engine/src/item.ts';
import { resolveMods } from '../../packages/engine/src/resolveMods.ts';
import { withRunes } from '../../packages/engine/src/runes.ts';
import { NO_CHOICES, englishCopy, readPastedItem, type PasteReading } from '../lib/pasteItem.ts';
import { shapeOfLine } from '../lib/rejoin.ts';
import { asEnds, bareLine, brokenLine, fixedLine, gameLine, looseItem, wholeOf, type LooseItem } from './looseLines.ts';
import { baseImplicits } from './art.ts';
import { listingOf, withOwnLines } from './listing.ts';
import { runesInText } from './pastedRunes.ts';

/** A game base name that only this base id answers to, so a header-less paste can be read against it. */
function uniqueBaseName(data: PatchData, baseId: string): string | undefined {
  const idx = baseNameIndex(data);
  const names = data.bases.get(baseId)?.bases ?? [];
  return names.find((n) => (idx.get(n.toLowerCase().replace(/\s+/g, ' ').trim()) ?? [baseId]).length === 1) ?? names[0];
}

/**
 * The data bare lines are read in: the picked base answers to its own names. A Genesis Tree ring shares the plain
 * Rings row's names and the name index leaves it out (`baseNameIndex`, since nothing on a copied ring says the tree
 * grew it), so its stand-in name found plain Rings: the tree's mods ("% increased Spell Damage") went unread and the
 * page moved the picked base to Rings (2026-12-17). The rows that share its names are set aside for this read only.
 */
function pickedAnswers(data: PatchData, baseId: string): PatchData {
  const picked = data.bases.get(baseId);
  if (!picked || picked.genesis === undefined) return data;
  const names = new Set(picked.bases ?? []);
  const bases = new Map([...data.bases].filter(([id, b]) => id === baseId || !(b.bases ?? []).some((n) => names.has(n))));
  const { genesis: _tree, ...plain } = picked;
  return { ...data, bases: bases.set(baseId, plain) };
}

/** The data without the Genesis Tree's rows, for a wanted item read onto a held one: the held base's mods are all it can get. */
export const withoutTree = (data: PatchData): PatchData => ({ ...data, bases: new Map([...data.bases].filter(([, b]) => b.genesis === undefined)) });

/** The lines with each one the reader can't take tried again without its trimmings, then in the game's own words. */
function readable(data: PatchData, whole: (lines: readonly string[]) => string, lines: readonly string[], level: number, socketed: readonly string[]): string[] {
  const read = readPastedItem(data, whole(lines));
  const base = read?.baseId === undefined ? undefined : data.bases.get(read.baseId);
  if (!read || !base) return [...lines];
  const runes = [...new Set([...runesInText(lines.join('\n'), base), ...socketed])];
  const on = runes.length ? withRunes(base, runes) : base;
  const left = new Set(read.unresolved);
  const reads = (line: string): boolean => {
    const r = resolveMods(data, on, [line], { level });
    return r.unresolved.length === 0 && r.resolved.length > 0;
  };
  const said = (line: string): string | undefined => {
    const bare = bareLine(line);
    const plain = parsedLine(bare);
    return reads(plain) ? bare : gameLine(data, on, plain, level, parsedLine(asEnds(bare))) ?? fixedLine(data, on, plain);
  };
  return lines.flatMap((printed) => {
    if (!left.has(printed) && !left.has(parsedLine(printed))) return [printed];
    // A label stays behind whatever the line becomes.
    const label = / [PS]\d{1,2}$/.exec(printed)?.[0] ?? '';
    const line = printed.slice(0, printed.length - label.length);
    return inGameWords(line).map((l) => `${l}${label}`);
  });
  function inGameWords(line: string): string[] {
    const one = said(line);
    if (one !== undefined) return [one];
    const both = brokenLine(data, on, parsedLine(bareLine(line))) ?? wholeOf(data, on, parsedLine(bareLine(line)));
    if (both) return both;
    // "+100 life, fire res": a list on one line, taken apart only where every part reads.
    const parts = line.split(/\s*(?:[,;]|->)\s*/).filter(Boolean).map(said);
    return parts.length > 1 && parts.every((x) => x !== undefined) ? parts : [line];
  }
}

/** A line as the item reader hands it to the mod matcher: its annotation gone and its range read as one value. */
const parsedLine = (line: string): string => parseItemText(`Rarity: Rare\nX\n--------\n${line}`)?.mods[0]?.lines[0] ?? line;

/** "1. … 2. …": a numbered list says one modifier a number, so two of its lines are never one modifier's two halves. */
const NUMBERED = /^\d+[.)]\s/;
function readList(data: PatchData, full: string, numbered: boolean): PasteReading | null {
  const read = readPastedItem(data, full);
  const joined = numbered ? (read?.rows ?? []).filter((r) => r.lines.length > 1).map((r) => r.key) : [];
  return joined.length === 0 ? read : readPastedItem(data, full, { ...NO_CHOICES, split: new Set(joined) });
}

/**
 * The reading with a base's own lines ("25% increased Melee Strike Range with this weapon") that lost their "(implicit)" listed
 * as such: a line no modifier of the base says, and one of the base's names prints.
 */
function withBaseLines(data: PatchData, read: PasteReading | null, named: boolean): PasteReading | null {
  if (!read || read.unresolved.length === 0) return read;
  // Bare lines name no base of the kind: any of them may be the one meant.
  const names = named ? [read.baseName] : data.bases.get(read.baseId ?? '')?.bases ?? [];
  const own = new Set(names.flatMap(baseImplicits).map((l) => shapeOfLine(l).replace(/\(#-#\)/g, '#')));
  const lines = read.unresolved.filter((l) => own.has(shapeOfLine(l)));
  if (lines.length === 0) return read;
  const said = read.skipped.find((s) => s.kind === 'implicit')?.lines ?? [];
  return {
    ...read,
    unresolved: read.unresolved.filter((l) => !lines.includes(l)),
    skipped: [{ kind: 'implicit', lines: [...said, ...lines] }, ...read.skipped.filter((s) => s.kind !== 'implicit')],
  };
}

/**
 * Read a paste; if it has no item header, read its lines against the chosen base. `socketed`: the runes ticked on the page,
 * whose own mods (Thrud's Might's on a Spear) are in no pool of the bare base.
 */
export function readAgainst(shipped: PatchData, pasted: string, baseId: string, level: number, socketed: readonly string[] = []): PasteReading | null {
  const header = readPastedItem(shipped, pasted) !== null;
  return withBaseLines(shipped, readWithRunes(shipped, pasted, baseId, level, socketed), header);
}

/** The plain row of a base's name. */
const findOn = (data: PatchData, name: string | undefined): ItemBase | undefined => data.bases.get(findBase(baseNameIndex(data), name ?? '').id ?? '');

/**
 * A listing prints no rarity: its name says it. Every one was read as a Rare until 2027-01-01, so a Magic item to start from was
 * planned with the orbs of a Rare. One that holds more than a Magic item can is a Rare whose two names stand on one line.
 */
function listedRarity(base: ItemBase | undefined, read: PasteReading | null, named: LooseItem['named']): 'Magic' | 'Normal' | 'Rare' {
  if (!base || !read || named === undefined) return 'Rare';
  if (named === 'alone') return read.rows.length + read.unresolved.length === 0 ? 'Normal' : 'Rare';
  const most = magicLimits(limitsOf(base));
  const on = (side: 'prefix' | 'suffix'): number => read.rows.filter((r) => (r.side ?? r.assumed?.side) === side).length;
  return on('prefix') <= most.prefixes && on('suffix') <= most.suffixes ? 'Magic' : 'Rare';
}

function readWithRunes(shipped: PatchData, pasted: string, baseId: string, level: number, socketed: readonly string[]): PasteReading | null {
  // Bare lines in another language read as their English, as a whole item's do.
  const text = englishCopy(shipped, pasted);
  // A whole item copy names its own base; bare lines are read on the base the player picked.
  const header = readPastedItem(shipped, text) !== null;
  const data = header ? shipped : pickedAnswers(shipped, baseId);
  const loose = header ? undefined : looseItem(data, text);
  // A listing copied off a site names its base without the game's header; one the player picked already stays.
  const own = loose?.baseName !== undefined && !(data.bases.get(baseId)?.bases ?? []).includes(loose.baseName) ? loose.baseName : undefined;
  // What a listing says of the item holds for it: its level, its catalysts, that it is Corrupted, and which base's own lines it prints.
  const listing = loose?.baseName === undefined ? undefined : listingOf(text);
  const name = own ?? (listing ? loose?.baseName : undefined) ?? uniqueBaseName(data, baseId);
  if (!header && !name) return null;
  const at = listing?.level ?? level;
  const whole = (lines: readonly string[]): string => `Rarity: Rare\nYour Item\n${name}\n--------\n${listing?.quality ? `${listing.quality}\n--------\n` : ''}Item Level: ${at}\n--------\n${lines.join('\n')}${(listing?.flags ?? []).map((f) => `\n--------\n${f}`).join('')}`;
  const marked = (lines: readonly string[]): string[] => (listing ? withOwnLines(data, findOn(data, name), name ?? '', lines) : [...lines]);
  const full = loose ? whole(readable(data, whole, marked(loose.lines), at, socketed)) : text;
  // Read against the base WITH the runes the text names, so a rune's own mods (Chronomancy…) resolve.
  const numbered = loose !== undefined && loose.lines.length > 1 && loose.lines.every((l) => NUMBERED.test(l));
  const first = readList(data, full, numbered);
  /** The reading once its rarity is known. */
  const settled = (on: PatchData, read: PasteReading | null): PasteReading | null => {
    const rarity = listedRarity(on.bases.get(read?.baseId ?? ''), read, loose?.named);
    return rarity === 'Rare' ? read : readList(on, full.replace(/^Rarity: Rare$/m, `Rarity: ${rarity}`), numbered);
  };
  const id = first?.baseId ?? baseId;
  const runes = [...new Set([...runesInText(text, data.bases.get(id)), ...socketed])];
  const base = data.bases.get(id);
  if (!base || runes.length === 0) return settled(data, first);
  const withTheRunes = { ...data, bases: new Map(data.bases).set(id, withRunes(base, runes)) };
  return settled(withTheRunes, readList(withTheRunes, full, numbered));
}
