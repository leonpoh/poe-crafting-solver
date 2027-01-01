// Imported from the modules themselves, NEVER from `packages/engine/src/index.ts`. That barrel
// re-exports `loadPatch`, which imports `node:fs` — so one convenient import of it would drag a Node
// builtin into the browser bundle and fail the build. (It did. See bundleIsolation.test.ts, which
// walks the graph so the next one fails in the suite instead.)
import type { ItemBase, PatchData } from '../../packages/engine/src/types.ts';
import { TABLET_CATEGORY } from '../../packages/engine/src/types.ts';
import { parseItemText } from '../../packages/engine/src/parseItem.ts';
import former from '../../data/former-base-names.json';
import type { ModKind, ParsedMod } from '../../packages/engine/src/parseItem.ts';
import { resolveMods } from '../../packages/engine/src/resolveMods.ts';
import type { RaisedBy } from '../../packages/engine/src/raisedRoll.ts';
import type { ResolvedLine } from '../../packages/engine/src/resolveMods.ts';
import { baseNameIndex, findBaseInName, treeRowsNamed, type BaseMatch } from '../../packages/engine/src/baseLookup.ts';
import { ALLOWED_PREFIX_MOD, ALLOWED_SUFFIX_MOD, roomierBy } from '../../packages/engine/src/comesFractured.ts';
import { familiesOf, resolveMod } from '../../packages/engine/src/pool.ts';
import { tierDisplay } from '../../packages/engine/src/tierFit.ts';
import { DEFAULT_LIMITS, limitsOf } from '../../packages/engine/src/item.ts';
import type { ItemModInput } from './engineTypes.ts';
import { englishItemText, twinBases, twinLines } from './itemTextLang.ts';
import { readSharedLines, type MarkedLine, type Others, type SharedReading } from '../../packages/engine/src/sharedLines.ts';
import { rejoinedOrders } from './rejoin.ts';

/**
 * A pasted item, read into the shape the Item tab holds.
 *
 * The engine half of this — parse the text, find the base, resolve the lines — is three pure
 * functions in `packages/engine`. This is the layer between them and the UI: it runs them in order,
 * turns tier NAMES into the tier DISPLAY numbers the pickers use, and carries the player's answers to
 * the questions the text cannot settle.
 *
 * NO REACT HERE, deliberately, and for the same reason `solve.ts` has none: the interesting behaviour
 * is "what did we read out of this text", and a test of that should not have to mount a component.
 *
 * WHAT IT REFUSES TO GUESS. Three things about a pasted item are genuinely undecidable from the text,
 * and every one of them changes the craft:
 *   - which mod a line is, when a base carries two with the same text and overlapping ranges;
 *   - which tier, when tier ranges overlap;
 *   - whether two adjacent lines are one hybrid modifier or two ordinary ones.
 * Each is surfaced as a choice keyed on the printed lines, and `readPastedItem` is re-run with the
 * answer. Keying on the LINES rather than on a row index is what makes that stable: answering one
 * question re-groups the rows, and an index would then point at a different row than it did.
 */

/** The player's answers, keyed by a row's `key` (its printed lines, joined). */
export interface PasteChoices {
  /** Rows to read as one modifier per line instead of one hybrid. */
  readonly split: ReadonlySet<string>;
  readonly modId: ReadonlyMap<string, string>;
  readonly tier: ReadonlyMap<string, number>;
}

export const NO_CHOICES: PasteChoices = { split: new Set(), modId: new Map(), tier: new Map() };

export interface PasteTier {
  /** 1 = best, matching every tier picker in the app. */
  readonly display: number;
  readonly name: string;
}

export interface PasteRow {
  /** Stable identity: the printed lines, joined. Choices are keyed on this. */
  readonly key: string;
  readonly lines: readonly string[];
  /** Every mod the line could be, in pool order. Longer than one means a real question. */
  readonly modIds: readonly string[];
  readonly modId: string | undefined;
  /** Every tier the roll allows, best-first. Longer than one means a real question. */
  readonly tiers: readonly PasteTier[];
  readonly tierDisplay: number | undefined;
  readonly side: 'prefix' | 'suffix' | undefined;
  /** Every candidate's tiers by name (`ResolvedLine.tiersOf`). */
  readonly tiersOf: ReadonlyMap<string, readonly string[]>;
  readonly fractured: boolean;
  readonly desecrated: boolean;
  /** The text calls it crafted. Absent where it doesn't. */
  readonly crafted?: true;
  /** Set when these lines also read as one modifier per line — the grouping is a question. */
  readonly canSplit: boolean;
  /** The roll is above anything the mod can produce, so it was Sanctified and reads as the best
   *  tier. Worth showing: it is the difference between "your best mod" and "unreadable". */
  readonly sanctified: boolean;
  /** This row's mod shares a printed line with the row before it: the game summed their values
   *  (see `ResolvedLine.alongside`). */
  readonly sharesLine: boolean;
  /**
   * What a page that asks the player nothing goes ahead on: the answer where there is one, else the
   * FIRST candidate mod (pool order, so the normal one before an essence or desecrated twin) at the
   * WORST tier the roll allows — the roll proves at least that much and no more. Undefined when the
   * line gives no tier at all.
   *
   * Without it the home page silently dropped such lines from the item it planned on: `Adds 26 to 44
   * Physical Damage` fits two tiers of the bow's flat prefix, so the prefix vanished and the plan
   * treated a full item as having a free slot (found 2026-11-18). `assumed` differs from the settled
   * reading exactly when `isSettled` is false, and the page says so.
   */
  readonly assumed: {
    readonly modId: string;
    readonly tierDisplay: number;
    /** The BEST tier the roll allows: what a target read off this line asks for. */
    readonly best: number;
    readonly side: 'prefix' | 'suffix';
  } | undefined;
}

/**
 * Printed lines that fit two sets of modifiers about as well, and nothing in the text says which: a helmet's Energy Shield with
 * Life or with Mana, when it prints both. `took` is in the reading's rows, `other` is what the same lines could be instead.
 */
export interface TwoWays {
  readonly lines: readonly string[];
  readonly took: readonly PasteRow[];
  readonly other: readonly PasteRow[];
}

/**
 * How likely the second reading has to be beside the first for the player to be told. Of 1,082 real Rares (2027-01-01) 16 had one
 * at a fifth or more, every misread one among them; at a twentieth 75 had, and no more were misread.
 */
const WORTH_SAYING = 0.2;

export interface PasteReading {
  /** The base as the data names it ("Engraved Knife"), even inside a Magic item's name line; the printed line when no base matches. */
  readonly baseName: string;
  readonly baseId: string | undefined;
  readonly baseIds: readonly string[];
  readonly level: number | undefined;
  readonly rarity: 'magic' | 'rare' | undefined;
  /** A Ctrl+Alt+C paste, which states sides and tiers and so leaves far less to guess. */
  readonly advanced: boolean;
  readonly rows: readonly PasteRow[];
  /** Lines no mod in the base's pools claims. */
  readonly unresolved: readonly string[];
  readonly twoWays: readonly TwoWays[];
  /** Runes, implicits and enchants. Listed rather than dropped, so the player can see they were read
   *  and understood — they are simply not craftable, so they are not part of the item we plan on. */
  readonly skipped: readonly { readonly kind: ModKind; readonly lines: readonly string[] }[];
  /** Why this paste cannot be used as it stands. Empty means it can. */
  readonly problems: readonly string[];
}

const keyOf = (lines: readonly string[]): string => lines.join('\n');

/** Engine tiers run worst-first; every picker in the app runs best-first from 1. One copy of that
 *  inversion, in `tierFit.ts`, shared with the profile reader. */
const displayOf = (data: PatchData, modId: string, tierName: string): number =>
  tierDisplay(resolveMod(data, modId), tierName);

function toRow(
  data: PatchData, line: ResolvedLine, from: readonly ParsedMod[], choices: PasteChoices, sharesLine = false,
): PasteRow {
  const key = keyOf(line.lines);
  // A chosen mod only counts if it was actually a candidate — a stale choice from an earlier paste
  // must not put a mod on the item that this text never mentioned.
  const chosen = choices.modId.get(key);
  const modId = chosen !== undefined && line.modIds.includes(chosen) ? chosen : line.modId;
  // An advanced paste states the tier outright; otherwise the roll narrows it and the player settles
  // whatever is left.
  const stated = from.map((m) => m.tierName).find((t) => t !== undefined);
  // The tiers of whatever mod is in play — the player's answer, not the default pick, which is why
  // `tiersOf` carries every candidate's.
  const allowed = modId === undefined ? [] : line.tiersOf.get(modId) ?? [];
  // The stated tier wins over the roll when the mod has a tier of that name: a Sanctified roll
  // (`73(75-79)%`) sits outside its own tier's range, and the header still names the tier it is.
  const ownsStated = stated !== undefined && modId !== undefined
    && resolveMod(data, modId).tiers.some((t) => t.name === stated);
  const names = stated !== undefined && (allowed.includes(stated) || ownsStated) ? [stated] : allowed;
  // The trade site's label is the modifier's own only where no other shares the line.
  const label = sharesLine || line.alongside || line.sanctified ? undefined : from[0]?.label;
  const statedNumber = from.map((m) => m.tierNumber).find((t) => t !== undefined)
    ?? (label && modId !== undefined && resolveMod(data, modId).type === label.side ? label.tier : undefined);
  // A name several tiers share (a rune hybrid prints "Uhtred's" on every tier) names no tier by
  // itself: the printed tier number does, as long as the mod has that many tiers.
  const shared = modId !== undefined && stated !== undefined
    && resolveMod(data, modId).tiers.filter((t) => t.name === stated).length > 1;
  const tierCount = modId === undefined ? 0 : resolveMod(data, modId).tiers.length;
  const tiers = modId === undefined ? []
    : shared && statedNumber !== undefined && statedNumber >= 1 && statedNumber <= tierCount
      ? [{ display: statedNumber, name: stated }]
      : names.map((name) => ({ display: displayOf(data, modId, name), name }))
        .sort((a, b) => a.display - b.display);
  const pickedTier = choices.tier.get(key);
  // The tier number an advanced paste prints settles the tier when its name alone cannot — but only if
  // the roll allows that tier, so a renumbered patch can never put a tier on the item the text rules out.
  const tierDisplay = tiers.some((t) => t.display === pickedTier) ? pickedTier
    : tiers.length === 1 ? tiers[0]!.display
    : statedNumber !== undefined && tiers.some((t) => t.display === statedNumber) ? statedNumber : undefined;
  return {
    key,
    lines: line.lines,
    modIds: line.modIds,
    modId,
    tiers,
    tierDisplay,
    side: modId === undefined ? undefined : resolveMod(data, modId).type,
    tiersOf: line.tiersOf,
    fractured: from.some((m) => m.fractured),
    desecrated: from.some((m) => m.desecrated),
    ...(from.some((m) => m.crafted) ? { crafted: true as const } : {}),
    canSplit: line.alternative !== undefined,
    sanctified: line.sanctified,
    sharesLine,
    assumed: assume(data, line, modId, tiers, tierDisplay),
  };
}

function assume(
  data: PatchData, line: ResolvedLine, modId: string | undefined, tiers: readonly PasteTier[], tierDisplay: number | undefined,
): PasteRow['assumed'] {
  const id = modId ?? line.modIds[0];
  if (id === undefined) return undefined;
  const shown = modId !== undefined ? tiers.map((t) => t.display)
    : (line.tiersOf.get(id) ?? []).map((n) => displayOf(data, id, n));
  if (shown.length === 0) return undefined;
  // A line two modifiers share says their sum: the likeliest pair adds up to it, where the two worst tiers would not.
  const likely = line.likely === undefined || tierDisplay !== undefined ? undefined : displayOf(data, id, line.likely);
  const display = modId !== undefined && tierDisplay !== undefined ? tierDisplay : likely ?? Math.max(...shown);
  return { modId: id, tierDisplay: display, best: likely ?? Math.min(...shown), side: resolveMod(data, id).type };
}

/**
 * What each open row is assumed to be, with the item's other modifiers in mind: one of a kind and no side past its limit. Item
 * Rarity is a prefix and a suffix in the same words, and a ring's rolled 17% beside its desecrated 19% was assumed the prefix
 * the other already was, and dropped (2026-12-30). A row the text settles keeps its answer.
 */
function onFreeSides(data: PatchData, base: ItemBase, rows: readonly PasteRow[]): PasteRow[] {
  const limits = limitsOf(base);
  const count = { prefix: 0, suffix: 0 };
  const held = new Set<string>();
  const place = (id: string): void => { const mod = resolveMod(data, id); count[mod.type]++; familiesOf(mod).forEach((f) => held.add(f)); };
  const open = rows.filter((r) => r.modId === undefined && r.modIds.length > 1 && r.assumed);
  if (open.length === 0) return [...rows];
  for (const r of rows) if (!open.includes(r) && r.assumed) place(r.assumed.modId);
  const free = (id: string): boolean => {
    const mod = resolveMod(data, id);
    return count[mod.type] < (mod.type === 'prefix' ? limits.prefixes : limits.suffixes) && !familiesOf(mod).some((f) => held.has(f));
  };
  return rows.map((r) => {
    if (!open.includes(r)) return r;
    const id = free(r.assumed!.modId) ? r.assumed!.modId : r.modIds.find((x) => (r.tiersOf.get(x)?.length ?? 0) > 0 && free(x)) ?? r.assumed!.modId;
    place(id);
    const tiers = r.tiersOf.get(id);
    if (id === r.assumed!.modId || !tiers) return r;
    const shown = tiers.map((n) => displayOf(data, id, n));
    return { ...r, assumed: { modId: id, tierDisplay: Math.max(...shown), best: Math.min(...shown), side: resolveMod(data, id).type } };
  });
}

/** The rows that read as a prefix or a suffix in the same words (Item Rarity), where the item has room for it on either side. */
function eitherSide(data: PatchData, base: ItemBase, rows: readonly PasteRow[]): TwoWays[] {
  const limits = limitsOf(base);
  return rows.flatMap((r) => {
    if (r.modId !== undefined || !r.assumed) return [];
    const others = rows.flatMap((x) => (x !== r && x.assumed ? [resolveMod(data, x.assumed.modId)] : []));
    const id = r.modIds.find((x) => {
      const mod = resolveMod(data, x);
      return mod.type !== r.assumed!.side && (r.tiersOf.get(x)?.length ?? 0) > 0 && !familiesOf(mod).some((f) => others.some((o) => familiesOf(o).includes(f)))
        && others.filter((o) => o.type === mod.type).length < (mod.type === 'prefix' ? limits.prefixes : limits.suffixes);
    });
    if (id === undefined) return [];
    const shown = r.tiersOf.get(id)!.map((n) => displayOf(data, id, n));
    const side = resolveMod(data, id).type;
    return [{ lines: r.lines, took: [r], other: [{ ...r, side, assumed: { modId: id, tierDisplay: Math.max(...shown), best: Math.min(...shown), side } }] }];
  });
}

/** What a jewel's "54% increased Effect of Prefixes" and "… of Suffixes" raise the numbers of each side by, if it has either. */
function raisedSides(lines: readonly string[]): RaisedBy['sides'] {
  const of = (side: string): number | undefined => {
    const found = lines.map((l) => new RegExp(`^(\\d+)% increased Effect of ${side}$`, 'i').exec(l.trim())?.[1]).find((x) => x !== undefined);
    return found === undefined ? undefined : Number(found);
  };
  const [prefix, suffix] = [of('Prefixes'), of('Suffixes')];
  return prefix === undefined && suffix === undefined ? undefined : { ...(prefix === undefined ? {} : { prefix }), ...(suffix === undefined ? {} : { suffix }) };
}

/** What the game marked a line with, as one string. */
const markOf = (mod: ParsedMod): string => [mod.fractured && 'fractured', mod.desecrated && 'desecrated', mod.crafted && 'crafted'].filter(Boolean).join(' ');

/** What tells each line's modifier from its neighbour's: the game's mark, and the trade site's label where every line has one (a mod list labels a modifier's last line alone). */
const tellsApart = (mods: readonly ParsedMod[]): string[] => {
  const labelled = mods.every((m) => m.label !== undefined);
  return mods.map((m) => (labelled ? `${markOf(m)} ${m.label!.side}${m.label!.tier}` : markOf(m)));
};

/** A reading and the printed lines it took, by index. */
interface Found { readonly line: ResolvedLine; readonly at: number[] }

/**
 * The readings with those of a plain copy's shared lines put right (sharedLines.ts): the reader above takes neighbours for a
 * two-line modifier and no others. A group it already read as the same modifiers keeps that reading.
 */
function withSharedLines(
  data: PatchData, base: ItemBase, lines: readonly MarkedLine[], found: Found[], opts: { level?: number; raisedBy?: RaisedBy; unmarked?: boolean },
  again: (at: readonly number[]) => readonly ResolvedLine[] | undefined, twoWays: (group: SharedReading) => void,
): Found[] {
  const idOf = (l: ResolvedLine): string | undefined => l.modId ?? l.modIds[0];
  const idsOf = (l: ResolvedLine): (string | undefined)[] => [idOf(l), ...(l.alongside ?? []).map(idOf)];
  let out = found;
  const others = (at: readonly number[]): Others => {
    const n = { prefix: 0, suffix: 0, families: new Set<string>(), desecrated: false };
    for (const f of out) if (!f.at.some((i) => at.includes(i))) {
      for (const l of [f.line, ...(f.line.alongside ?? [])]) {
        // A line that could be of either side (Item Rarity) takes no side's room: which one it is may hang on this.
        const sides = new Set(l.modIds.map((id) => resolveMod(data, id).type));
        if (sides.size === 1) n[[...sides][0]!]++;
        if (l.modId === undefined) continue;
        const mod = resolveMod(data, l.modId);
        familiesOf(mod).forEach((x) => n.families.add(x));
        if (mod.source === 'desecrated') n.desecrated = true;
      }
    }
    return n;
  };
  for (const group of readSharedLines(data, base, lines, { ...opts, others })) {
    const mine = out.filter((f) => f.at.some((i) => group.at.includes(i)));
    // A reading that reaches past the group keeps its lines, unless it joined lines marked differently: a fractured "+5 to Armour"
    // over its "11% increased Armour" lost that half to the plain Life under it (2026-12-30). What it held besides is read again.
    const past = mine.flatMap((f) => f.at.filter((i) => !group.at.includes(i)));
    const mixed = mine.filter((f) => f.at.some((i) => !group.at.includes(i))).every((f) => new Set(f.at.map((i) => lines[i]!.mark)).size > 1);
    const besides = past.length === 0 ? [] : mixed ? again(past) : undefined;
    if (!besides) continue;
    if (group.other && group.other.odds >= WORTH_SAYING) twoWays(group);
    const same = [...mine.flatMap((f) => idsOf(f.line))].sort().join() === [...group.rows.map((x) => x.modId)].sort().join();
    if (same) continue;
    // One row a printed line starts; a modifier whose lines are all taken shares one.
    const taken = new Set<number>();
    const rows: Found[] = [];
    let from = 0;
    const alone: Found[] = besides.map((line) => { const at = past.slice(from, from + line.lines.length); from += line.lines.length; return { line, at }; });
    for (const row of [...group.rows].sort((a, b) => b.lines.length - a.lines.length)) {
      const at = row.lines.map((l) => group.at.find((i) => lines[i]!.line === l)!);
      const host = rows.findIndex((x) => at.some((i) => x.at.includes(i)));
      if (host < 0 || at.some((i) => !taken.has(i))) rows.push({ line: row, at });
      else rows[host] = { ...rows[host]!, line: { ...rows[host]!.line, alongside: [...(rows[host]!.line.alongside ?? []), row] } };
      at.forEach((i) => taken.add(i));
    }
    const first = out.findIndex((f) => mine.includes(f));
    const rest = out.filter((f) => !mine.includes(f));
    const place = first < 0 ? rest.length : out.slice(0, first).length;
    out = [...rest.slice(0, place), ...rows, ...alone, ...rest.slice(place)];
  }
  return out;
}

/** One of two bases of one name (Energy Blade, a one-hand sword and a two-hand one) by the item's own class line. */
function ofClass(data: PatchData, match: BaseMatch, itemClass: string | undefined): BaseMatch {
  if (match.ids.length < 2 || itemClass === undefined) return match;
  const letters = (s: string): string => s.toLowerCase().replace(/[^a-z]/g, '');
  const ids = match.ids.filter((id) => letters(data.bases.get(id)?.category ?? '') === letters(itemClass));
  return ids.length === 1 ? { ids, id: ids[0] } : match;
}

/** The longest of `names` printed as whole words in `line`, case and spacing aside (`findBaseInName`'s rule). */
function baseInLine(names: readonly string[], line: string): string | undefined {
  const squash = (s: string): string => s.toLowerCase().replace(/\s+/g, ' ').trim();
  const hay = ` ${squash(line)} `;
  let best: string | undefined;
  for (const n of names) if (hay.includes(` ${squash(n)} `) && (best === undefined || n.length > best.length)) best = n;
  return best;
}

/**
 * Read a Ctrl+C (or Ctrl+Alt+C) paste against the shipped data.
 *
 * Returns `null` when the text is not an item at all — a paste box gets whatever was on the
 * clipboard, and a wrong guess about arbitrary text is worse than saying nothing.
 */
export function readPastedItem(
  data: PatchData, text: string, choices: PasteChoices = NO_CHOICES,
): PasteReading | null {
  return readEnglish(data, englishCopy(data, text, choices), choices);
}

/**
 * A copy from a game client in the page's language as its English text (itemTextLang.ts). Where the language has one name for
 * two bases, the base is the one that reads more of the item's lines, and more of their numbers: a Druidic Crown and a Druidic
 * Circlet are one name in Portuguese. Whatever translates a paste before reading it goes through here, or the base is a guess.
 */
export function englishCopy(data: PatchData, text: string, choices: PasteChoices = NO_CHOICES): string {
  const english = englishItemText(text);
  if (english === text) return text;
  const read = readEnglish(data, english, choices);
  const bad = (r: PasteReading | null): number => (r?.baseId === undefined ? Infinity : r.unresolved.length + r.rows.filter((x) => !x.assumed).length);
  const lines = english.split('\n');
  const at = read ? lines.findIndex((l) => l.trim() === read.baseName) : -1;
  if (!read || at < 0 || bad(read) === 0) return english;
  let best = { text: english, bad: bad(read) };
  for (const n of twinBases(read.baseName)) {
    const as = lines.map((l, i) => (i === at ? n : l)).join('\n');
    const b = bad(readEnglish(data, as, choices));
    if (b < best.bad) best = { text: as, bad: b };
  }
  return best.text;
}

/** Base names an earlier patch had, by the row they were in. */
const formerNames: Readonly<Record<string, readonly string[]>> = former.names;

/** `readPastedItem` of a text already in English. */
function readEnglish(data: PatchData, english: string, choices: PasteChoices): PasteReading | null {
  const parsed = parseItemText(english);
  if (!parsed) return null;

  const problems: string[] = [];
  const nameLine = parsed.nameLines.at(-1) ?? '';
  const match = ofClass(data, findBaseInName(baseNameIndex(data, former.names), nameLine), parsed.itemClass);
  const found = match.id === undefined ? undefined : data.bases.get(match.id);
  // A Magic item prints its base inside its name ("Glinting Engraved Knife of the Lynx"): the reading names the base
  // itself, as the data spells it, so the page can find its picture, stats and family member. Read off the whole line,
  // a Magic dagger's target once fell back to the family's first base (Bloodletting Dagger).
  const baseName = (found && baseInLine([...(found.bases ?? []), ...(formerNames[found.id] ?? [])], nameLine)) ?? nameLine;
  // A tablet is craftable, just not here: the gear pickers list gear only (`listBases`), so
  // loading one would leave its base selector blank. Say where it goes instead.
  const tablet = found?.category === TABLET_CATEGORY;
  const base = tablet ? undefined : found;

  const rarity = parsed.rarity === 'rare' || parsed.rarity === 'magic' ? parsed.rarity : undefined;
  if (parsed.rarity === 'unique') problems.push('Unique items cannot be crafted — no currency this app models can change a unique’s modifiers.');
  else if (parsed.rarity === 'normal') problems.push('This is a white item with no modifiers. Start from a plain white base instead.');
  // Where the planner page plans one: Atlas crafting, then Precursor Tablets (SiteNav `way.tab`, AtlasView).
  if (tablet) problems.push(`${nameLine} is a Precursor Tablet — plan it under Atlas crafting, Precursor Tablets.`);
  else if (!base) {
    problems.push(match.ids.length > 1
      ? `“${nameLine}” could be ${match.ids.join(' or ')} — pick the base by hand.`
      : `“${nameLine}” is not a base in the ${data.patch} data. It may be from a newer patch.`);
  }
  if (parsed.corrupted) problems.push('This item is Corrupted, so no currency can modify it further.');
  // poe2db, Mirror of Kalandra (read 2026-11-24): "Mirrored copies cannot be modified."
  if (parsed.mirrored) problems.push('This item is Mirrored, so no currency can modify it.');
  // Neutral on purpose: what an unidentified item holds is not read here, so no plan can start from it.
  if (parsed.unidentified) problems.push('This item is Unidentified, so its modifiers cannot be read. Identify it, then copy it again.');
  if (parsed.unmodifiable) problems.push('This item is Unmodifiable, so no currency can modify it.');
  if (parsed.sanctified) problems.push('This item is Sanctified, so most crafting can no longer modify it.');

  const explicit = parsed.mods.filter((m) => m.kind === 'explicit');
  const skipped = (['implicit', 'rune', 'enchant'] as const)
    .map((kind) => ({ kind, lines: parsed.mods.filter((m) => m.kind === kind).flatMap((m) => m.lines) }))
    .filter((s) => s.lines.length > 0);

  const readOn = (on: ItemBase): { base: ItemBase; rows: PasteRow[]; unresolved: string[]; twoWays: TwoWays[] } => {
    const rows: PasteRow[] = [];
    const unresolved: string[] = [];
    const twoWays: TwoWays[] = [];
    const opts = parsed.itemLevel === undefined ? {} : { level: parsed.itemLevel };
    if (parsed.advanced) {
      // The braces already say which lines belong together, so each modifier is its own question and
      // the grouping never is.
      for (const mod of explicit) {
        // `sums: false`: an advanced paste prints each modifier with its own value, so no line is a sum.
        const stated = { ...(mod.side ? { side: mod.side } : {}), ...(mod.tierName !== undefined ? { tierName: mod.tierName } : {}) };
        const read = (lines: readonly string[]): ReturnType<typeof resolveMods> => resolveMods(data, on, lines, {
          ...opts, sums: false, sanctified: parsed.sanctified, stated, desecrated: lines.map(() => mod.desecrated), crafted: lines.map(() => mod.crafted === true),
        });
        let r = read(mod.lines);
        if (r.unresolved.length > 0) {
          const left = r.unresolved.map((u) => u.line);
          const again = [
            ...rejoinedOrders(data, on, mod.lines, left).map((o) => read(o.map((i) => mod.lines[i]!))),
            ...left.flatMap((u) => twinLines(u).map((t) => read(mod.lines.map((l) => (l.trim() === u ? t : l))))),
          ];
          r = again.find((x) => x.unresolved.length < r.unresolved.length) ?? r;
        }
        // One header is one modifier. Two read under it are the halves of one the data words the other way round.
        if (r.resolved.length > 1) {
          r = rejoinedOrders(data, on, mod.lines, [mod.lines[0]!.trim()]).map((o) => read(o.map((i) => mod.lines[i]!)))
            .find((x) => x.unresolved.length === 0 && x.resolved.length === 1) ?? r;
        }
        for (const line of r.resolved) {
          rows.push(toRow(data, line, [mod], choices));
          for (const also of line.alongside ?? []) rows.push(toRow(data, also, [mod], choices, true));
        }
        for (const u of r.unresolved) unresolved.push(u.line);
      }
    } else {
      // Each line's `(desecrated)` mark goes with it: no crafted mod may claim a carved line.
      let flat = explicit.flatMap((m) => m.lines.map((line) => ({ line, mod: m })));
      // Catalyst quality is in the numbers a plain copy prints. A Ctrl+Alt+C copy's header names the tier itself.
      const magnitude = flat.map((x) => /^(\d+)% increased Explicit Resistance Modifier magnitudes$/i.exec(x.line.trim())?.[1]).find((x) => x !== undefined);
      const catalyst = parsed.quality !== undefined && parsed.qualityCatalyst !== undefined;
      const sides = raisedSides(flat.map((x) => x.line));
      const raisedBy = catalyst || magnitude !== undefined || sides ? { raisedBy: {
        quality: catalyst ? parsed.quality : 0, catalyst: catalyst ? parsed.qualityCatalyst : '', ...(magnitude === undefined ? {} : { resistances: Number(magnitude) }),
        ...(sides ? { sides } : {}),
      } } : {};
      const read = (list: typeof flat): ReturnType<typeof resolveMods> => resolveMods(data, on, list.map((x) => x.line), {
        ...opts, ...raisedBy, unmarkedRolled: true, sanctified: parsed.sanctified, desecrated: list.map((x) => x.mod.desecrated),
        crafted: list.map((x) => x.mod.crafted === true),
        // Nor may one modifier claim two lines marked differently: a fractured line and the plain one under it.
        marks: tellsApart(list.map((x) => x.mod)), sides: list.map(({ mod }) => mod.label?.side),
      });
      let r = read(flat);
      // A two-line modifier printed apart or the other way round reads once its lines stand together (rejoin.ts).
      for (let tries = 0; r.unresolved.length > 0 && tries < 3; tries++) {
        const before = r.unresolved.length;
        const left = r.unresolved.map((u) => u.line);
        // Or two English lines are one in the language it was copied in: the base's own is meant.
        const others = [
          ...rejoinedOrders(data, on, flat.map((x) => x.line), left, tellsApart(flat.map((x) => x.mod))).map((order) => order.map((i) => flat[i]!)),
          ...left.flatMap((u) => twinLines(u).map((t) => flat.map((x) => (x.line.trim() === u ? { ...x, line: t } : x)))),
        ];
        for (const next of others) {
          const again = read(next);
          if (again.unresolved.length < r.unresolved.length) { flat = next; r = again; break; }
        }
        if (r.unresolved.length === before) break;
      }
      // A plain paste is one line per parsed modifier, so a resolved row consumes exactly as many of
      // them as it has lines — which is how a hybrid's flags reach the row that swallowed both. A line
      // nothing reads takes no row, so each row first steps past any such line to its own: counting
      // rows alone once moved every flag below an unread line up a row (a fracture onto the mod above).
      const printed = flat.map((x) => ({ line: x.line.trim(), mod: x.mod }));
      // A game copy names its class and marks what is desecrated; text selected on a site does neither.
      const unmarkedText = parsed.itemClass === undefined && flat.every((x) => markOf(x.mod) === '');
      let at = 0;
      let found: { line: ResolvedLine; at: number[] }[] = r.resolved.map((line) => {
        while (at < printed.length && printed[at]!.line !== line.lines[0]) at++;
        const own = line.lines.map((_, k) => at + k);
        at += line.lines.length;
        return { line, at: own };
      });
      if (!parsed.sanctified) found = withSharedLines(data, on, printed.map((x) => ({ line: x.line, mark: markOf(x.mod), ...(x.mod.label ? { label: x.mod.label } : {}) })), found, { ...opts, ...raisedBy, ...(unmarkedText ? { unmarked: true } : {}) }, (at) => {
        const part = read(at.map((i) => ({ line: printed[i]!.line, mod: printed[i]!.mod })));
        return part.unresolved.length === 0 ? part.resolved : undefined;
      }, ({ at, rows: took, other }) => {
        // As sharing a line: a label on it may be the other modifier's.
        const asRow = (l: ResolvedLine): PasteRow => toRow(data, l, [printed[at.find((i) => printed[i]!.line === l.lines[0])!]!.mod], NO_CHOICES, true);
        twoWays.push({ lines: at.map((i) => printed[i]!.line), took: took.map(asRow), other: other!.rows.map(asRow) });
      });
      for (const { line, at: own } of found) {
        const take = own.map((i) => printed[i]!.mod);
        const split = choices.split.has(keyOf(line.lines)) ? line.alternative : undefined;
        if (split) split.forEach((alt, i) => rows.push(toRow(data, alt, take.slice(i, i + 1), choices)));
        else {
          rows.push(toRow(data, line, take, choices));
          // A mod whose value the game summed into one of these lines (see `ResolvedLine.alongside`)
          // carries that line's flags.
          for (const also of line.alongside ?? []) {
            const k = line.lines.indexOf(also.lines[0]!);
            rows.push(toRow(data, also, take.slice(k, k + 1), choices, true));
          }
        }
      }
      const readAt = new Set(found.flatMap((f) => f.at));
      printed.forEach((x, i) => { if (!readAt.has(i) && x.line !== '') unresolved.push(x.line); });
    }
    const settled = onFreeSides(data, on, rows);
    // A reading the player split, or a later group read over, is no longer the one taken.
    const held = new Set(settled.map((x) => x.assumed?.modId));
    return {
      base: on, rows: settled, unresolved,
      twoWays: [...twoWays.filter((w) => w.took.every((x) => held.has(x.assumed?.modId))), ...(parsed.advanced ? [] : eitherSide(data, on, settled))],
    };
  };
  let best = base && readOn(base);
  // A ring or belt the Breach Genesis Tree grew says so nowhere, but rolls mods no other one does ("% increased Spell
  // Damage"): when the plain row leaves lines unread, the tree's rows of that name are tried, and the one that reads
  // the most wins, the plain row on a tie (as profileItems.ts does). A copied caster ring lost three mods (2026-12-25).
  // A game copy marks every desecrated modifier, so an unmarked line only a boss's mod claims is misread too: a tree
  // belt's mana regeneration is worded like Kurgal's, and the belt read as already desecrated (2026-12-25). Text with no
  // "Item Class:" was typed or listed, where a missing mark says nothing.
  const unmarked = (r: { rows: readonly PasteRow[] }): number => (parsed.itemClass === undefined ? 0
    : r.rows.filter((x) => !x.desecrated && data.mods.get(x.modId ?? x.assumed?.modId ?? '')?.source === 'desecrated').length);
  if (best && best.unresolved.length + unmarked(best) > 0) {
    for (const row of treeRowsNamed(data, baseName)) {
      const read = readOn(row);
      const fewer = read.unresolved.length - best.unresolved.length || unmarked(read) - unmarked(best);
      if (fewer < 0) best = read;
    }
  }
  const { rows, unresolved, twoWays } = best ?? { rows: [], unresolved: [], twoWays: [] };

  return {
    baseName,
    baseId: best?.base.id,
    baseIds: tablet ? [] : match.ids,
    level: parsed.itemLevel,
    rarity,
    advanced: parsed.advanced,
    rows,
    unresolved,
    twoWays,
    skipped,
    problems,
  };
}

/** Only a row that knows its mod AND its tier can go on the item. */
export const isSettled = (r: PasteRow): boolean => r.modId !== undefined && r.tierDisplay !== undefined;

/**
 * The settled rows, as the Item tab's two lists.
 *
 * Over-full sides are TRUNCATED rather than rejected, and the caller is told how many were dropped:
 * an item that reads as four prefixes is a misread — almost always a hybrid grouping the player has
 * yet to answer — and refusing the whole paste over it would hide the four they could have fixed.
 *
 * `caps` is the base's own limits, one per side (`limitsOf`, with any socketed runes). Both pages once
 * passed the larger of the two as one number, so a Penumbra Amulet (5 + 1) kept two suffixes, went to the
 * solver one over its cap, and came back as a craft with no finite cost.
 */
export function itemModsFrom(
  reading: PasteReading, caps: { readonly prefixes: number; readonly suffixes: number } = DEFAULT_LIMITS,
  opts: { readonly assume?: boolean } = {},
): { prefixes: ItemModInput[]; suffixes: ItemModInput[]; dropped: number } {
  const prefixes: ItemModInput[] = [];
  const suffixes: ItemModInput[] = [];
  let dropped = 0;
  // A jewel holding Potent Liquid Contempt's mod has a slot more on the other side: its third suffix is no misread.
  const room = roomierBy(caps, reading.rows.map((r) => r.modId ?? ''));
  for (const r of reading.rows) {
    // `assume`: a page that asks no questions takes the row's stated assumption (see `PasteRow.assumed`).
    const got = opts.assume ? r.assumed : isSettled(r) ? { modId: r.modId!, tierDisplay: r.tierDisplay!, side: r.side } : undefined;
    if (!got) continue;
    const into = got.side === 'prefix' ? prefixes : suffixes;
    if (into.length >= (got.side === 'prefix' ? room.prefixes : room.suffixes)) { dropped++; continue; }
    into.push({
      modId: got.modId,
      tierDisplay: got.tierDisplay,
      ...(r.fractured ? { fractured: true } : {}),
      ...(r.desecrated ? { desecrated: true } : {}),
      // Only a jewel's changes the plan (a liquid emotion's mod, which can be one that also rolls): elsewhere, and
      // for Potent Liquid Contempt's, the mod says so itself.
      ...(r.crafted && got.modId.startsWith('Jewels/') && got.modId !== ALLOWED_SUFFIX_MOD && got.modId !== ALLOWED_PREFIX_MOD ? { crafted: true } : {}),
    });
  }
  return { prefixes, suffixes, dropped };
}
