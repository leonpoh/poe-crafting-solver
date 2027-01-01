// Which modifiers printed these lines, where one of them may print on two lines. A plain copy prints one line per stat, in an
// order of the game's own: a crossbow's hybrid shows "22% increased Physical Damage", then its flat damage, then "+22 to
// Accuracy Rating", and a second Physical Damage modifier is added into that first line. Matching neighbours alone, 80 of
// 1,090 real Rares lost their hybrid (poe.ninja's gear, 2026-12-30). So the lines a hybrid could have printed are read
// together: every set of modifiers whose numbers add up to what is printed is weighed by how likely an item rolls it (each
// tier's own weight among its side's, times the odds of that very sum), and the likeliest is taken.
import type { ItemBase, Mod, PatchData, Tier } from './types.ts';
import { limitsOf } from './item.ts';
import { familiesOf, resolveMod } from './pool.ts';
import { raisedRange, type RaisedBy } from './raisedRoll.ts';
import { compileWords, itemWords, type ResolvedLine } from './resolveMods.ts';
import { signedPlaces } from './signWords.ts';

/** A printed line and what the game marked it: "fractured", "desecrated", "crafted", or "". */
export interface MarkedLine {
  readonly line: string;
  readonly mark: string;
  /** The trade site's label on it ("P1"): one of its modifiers is on that side, of that tier. */
  readonly label?: { readonly side: 'prefix' | 'suffix'; readonly tier: number };
}

/** A modifier that could have printed some of the lines: which, and the numbers it reads off each. */
interface Part {
  readonly mod: Mod;
  /** Per line of its text: the printed line it is, and the numbers there. */
  readonly on: readonly { readonly at: number; readonly values: readonly number[]; readonly from: number }[];
}

/** One set of modifiers that explains the lines, with a tier each. */
interface Way {
  readonly parts: readonly Part[];
  readonly tiers: readonly Tier[];
  readonly odds: number;
}

/** The odds that whole numbers drawn from these ranges, one each, add up to `v`. */
function oddsOfSum(ranges: readonly (readonly number[])[], v: number): number {
  const [first, ...rest] = ranges;
  if (!first) return v === 0 ? 1 : 0;
  const lo = Math.min(...first);
  const hi = Math.max(...first);
  if (rest.length === 0) return v >= lo && v <= hi ? 1 / (hi - lo + 1) : 0;
  let sum = 0;
  for (let x = lo; x <= hi; x++) sum += oddsOfSum(rest, v - x);
  return sum / (hi - lo + 1);
}

/**
 * The modifiers of `ids` whose every line is printed among `lines`, once for each line it could be: two lines of the same words
 * (a fractured Life beside a hybrid's, copied off a site without their marks) may each be its own.
 */
function partsOn(data: PatchData, ids: readonly string[], lines: readonly { readonly line: string; readonly at: number }[]): Part[] {
  const out: Part[] = [];
  for (const id of ids) {
    const mod = resolveMod(data, id);
    if (mod.text === null || signedPlaces(mod).length > 0) continue;
    let ways: Part['on'][] = [[]];
    for (const words of itemWords(mod).split('\n')) {
      const re = compileWords(words.trim());
      ways = ways.flatMap((on) => lines.filter((l) => !on.some((o) => o.at === l.at) && re.test(l.line)).map((l) => {
        const last = on.at(-1);
        return [...on, { at: l.at, values: re.exec(l.line)!.slice(1).map(Number), from: last ? last.from + last.values.length : 0 }];
      }));
    }
    for (const on of ways) {
      const count = on.reduce((n, o) => n + o.values.length, 0);
      if (count > 0 && mod.tiers.every((t) => t.ranges.length === count && t.ranges.every((r) => r.every(Number.isInteger) && (r.every((n) => n >= 0) || r.every((n) => n <= 0))))) out.push({ mod, on });
    }
  }
  return out;
}

/** A second modifier marked the same is rare: a bone carves one, an item holds one crafted, and an orb locks one (a bought base can hold more). */
const SECOND: Readonly<Record<string, number>> = { desecrated: 1e-9, crafted: 1e-6, fractured: 0.01 };

/**
 * How well a set of modifiers agrees with the line's label. Not a must: what the site prints on a line two modifiers share is
 * untraced, so a set against the label is only taken where no other adds up.
 */
function agrees(label: NonNullable<MarkedLine['label']>, on: readonly { readonly mod: Mod; readonly tier: Tier }[]): number {
  const side = on.filter((x) => x.mod.type === label.side);
  if (side.length === 0) return 1e-9;
  return side.some((x) => x.mod.tiers.length - x.mod.tiers.indexOf(x.tier) === label.tier) ? 1 : 1e-4;
}

/** Every way modifiers of `parts` add up to all of `lines`, no two of one family and no side over its room. */
function waysOf(
  parts: readonly Part[], lines: readonly MarkedLine[], at: readonly number[], level: number | undefined,
  sideWeight: Readonly<Record<'prefix' | 'suffix', number>>, room: Readonly<Record<'prefix' | 'suffix', number>>, by: RaisedBy | undefined, second: number,
): Way[] {
  const out: Way[] = [];
  const rollable = new Map(parts.map((p) => [p, p.mod.tiers.filter((t) => level === undefined || t.ilvl <= level)]));
  const printed = new Map<number, readonly number[]>();
  for (const p of parts) for (const o of p.on) printed.set(o.at, o.values);
  const rangesOn = (chosen: readonly Part[], tiers: readonly Tier[], line: number, k: number): (readonly number[])[] =>
    chosen.flatMap((p, i) => p.on.filter((o) => o.at === line).map((o) => raisedRange(p.mod, tiers[i]!.ranges[o.from + k]!, by).map(Math.abs)));
  const tiersFor = (chosen: readonly Part[], tiers: readonly Tier[], odds: number): void => {
    // Reduced rolls are kept below zero and printed without the sign, so sizes are compared.
    // A number already passed by the least its modifiers so far can print never comes back down.
    for (const o of chosen[tiers.length - 1]?.on ?? []) {
      const over = o.values.some((v, k) => rangesOn(chosen.slice(0, tiers.length), tiers, o.at, k).reduce((sum, r) => sum + Math.min(...r), 0) > v);
      if (over) return;
    }
    const next = chosen[tiers.length];
    if (next) {
      for (const t of rollable.get(next)!) tiersFor(chosen, [...tiers, t], (odds * Math.max(t.weight, 1)) / sideWeight[next.mod.type]);
      return;
    }
    let all = odds * second ** (chosen.length - 1);
    for (const line of at) for (const [k, v] of printed.get(line)!.entries()) all *= all > 0 ? oddsOfSum(rangesOn(chosen, tiers, line, k), v) : 0;
    for (const line of at) {
      const label = lines[line]?.label;
      if (label && all > 0) all *= agrees(label, chosen.flatMap((p, i) => (p.on.some((o) => o.at === line) ? [{ mod: p.mod, tier: tiers[i]! }] : [])));
    }
    if (all > 0) out.push({ parts: chosen, tiers, odds: all });
  };
  const choose = (i: number, chosen: readonly Part[]): void => {
    if (i === parts.length) {
      if (at.every((line) => chosen.some((p) => p.on.some((o) => o.at === line)))) tiersFor(chosen, [], 1);
      return;
    }
    choose(i + 1, chosen);
    const p = parts[i]!;
    // A bone carves one: lines with no marks may be any modifier's, but two desecrated ones are never on an item.
    if (p.mod.source === 'desecrated' && chosen.some((c) => c.mod.source === 'desecrated')) return;
    if (chosen.some((c) => c.mod.family === p.mod.family) || chosen.filter((c) => c.mod.type === p.mod.type).length >= room[p.mod.type]) return;
    choose(i + 1, [...chosen, p]);
  };
  choose(0, []);
  return out.filter((w) => w.parts.every((p) => p.on.every((o) => lines[o.at] !== undefined)));
}

/** The likeliest modifiers behind the lines at `at` (indexes of what was asked), the first of them carrying the rest. */
export interface SharedReading {
  readonly at: readonly number[];
  readonly rows: readonly ResolvedLine[];
  /** The next likeliest set of modifiers that adds up too, and how likely it is beside the one taken (1: just as likely). */
  readonly other?: { readonly rows: readonly ResolvedLine[]; readonly odds: number };
}

/** What the item's other lines already hold: modifiers of each side, their families, and a bone's modifier. */
export interface Others {
  readonly prefix: number;
  readonly suffix: number;
  readonly families: ReadonlySet<string>;
  readonly desecrated: boolean;
}

export interface SharedOptions {
  readonly level?: number;
  readonly raisedBy?: RaisedBy;
  /** The text marks nothing at all (copied off a site): a line may be a desecrated modifier's without saying so. */
  readonly unmarked?: boolean;
  /** How many modifiers of each side the item's other lines are, for the lines at these indexes: they leave less room. */
  readonly others?: (at: readonly number[]) => Others;
}

/** How many lines or modifiers are weighed together: past it nothing is claimed (no base prints as many). */
const MOST = { lines: 6, parts: 14 };

/**
 * The lines among `lines` that a modifier printed on two or more of them could explain, and the likeliest modifiers behind
 * them. Lines the game marked differently are never one modifier's. Undefined tiers above `level` are tried only when no
 * tier of that level adds up.
 */
export function readSharedLines(
  data: PatchData, base: ItemBase, lines: readonly MarkedLine[], opts: SharedOptions = {},
): SharedReading[] {
  const out: SharedReading[] = [];
  const pool = (p: ItemBase['pools']['normal']): string[] => [...p.prefixes, ...p.suffixes];
  const normal = pool(base.pools.normal);
  const weightOf = (ids: readonly string[]): number =>
    Math.max(1, ids.reduce((sum, id) => sum + resolveMod(data, id).tiers.reduce((w, t) => w + (opts.level === undefined || t.ilvl <= opts.level ? t.weight : 0), 0), 0));
  const sideWeight = { prefix: weightOf(base.pools.normal.prefixes), suffix: weightOf(base.pools.normal.suffixes) };
  const limits = limitsOf(base);
  for (const mark of new Set(lines.map((l) => l.mark))) {
    const mine = lines.flatMap((l, at) => (l.mark === mark ? [{ line: l.line, at }] : []));
    const parts = partsOn(data, mark.includes('crafted') ? pool(base.pools.essence) : mark.includes('desecrated') || opts.unmarked === true ? [...normal, ...pool(base.pools.desecrated)] : normal, mine);
    // The lines tied to each other by a modifier printed on several: a hybrid's, and every other's that shares one.
    const left = new Set(parts.filter((p) => p.on.length > 1));
    while (left.size > 0) {
      const at = new Set<number>();
      let grew = true;
      while (grew) {
        grew = false;
        for (const p of left) if (at.size === 0 || p.on.some((o) => at.has(o.at))) { p.on.forEach((o) => at.add(o.at)); left.delete(p); grew = true; }
      }
      const order = [...at].sort((a, b) => a - b);
      const others = opts.others?.(order) ?? { prefix: 0, suffix: 0, families: new Set<string>(), desecrated: false };
      const room = { prefix: limits.prefixes - others.prefix, suffix: limits.suffixes - others.suffix };
      // No item holds two of a family or two of a bone's: what the other lines are leaves these out, unless nothing else adds up.
      const of = (ps: readonly Part[]): Part[] => ps.filter((p) => p.on.every((o) => at.has(o.at)));
      const clashes = (p: Part): boolean => familiesOf(p.mod).some((f) => others.families.has(f)) || (others.desecrated && p.mod.source === 'desecrated');
      const here = of(parts);
      if (at.size > MOST.lines) continue;
      const second = Math.min(1, ...mark.split(' ').map((m) => SECOND[m] ?? 1));
      const at_ = (level: number | undefined, from: readonly Part[] = here): Way[] => (from.length > MOST.parts ? [] : waysOf(from, lines, order, level, sideWeight, room, opts.raisedBy, second));
      let ways = here.some(clashes) ? at_(opts.level, here.filter((p) => !clashes(p))) : [];
      if (ways.length === 0) ways = at_(opts.level);
      if (ways.length === 0 && opts.level !== undefined) ways = at_(undefined);
      // Unmarked text may hide a crafted modifier among them too.
      if (ways.length === 0 && opts.unmarked === true) ways = at_(opts.level, [...here, ...of(partsOn(data, pool(base.pools.essence), mine))]);
      const [took, next] = setsOf(ways);
      if (took) out.push({ at: order, rows: rowsOf(took, lines), ...(next ? { other: { rows: rowsOf(next, lines), odds: oddsOf(next) / oddsOf(took) } } : {}) });
    }
  }
  return out;
}

const oddsOf = (ways: readonly Way[]): number => ways.reduce((sum, w) => sum + w.odds, 0);

/** The ways by which modifiers they hold, the likeliest set first. */
function setsOf(ways: readonly Way[]): Way[][] {
  const sets = new Map<string, Way[]>();
  for (const w of ways) {
    const key = w.parts.map((p) => p.mod.id).join('+');
    sets.set(key, [...(sets.get(key) ?? []), w]);
  }
  return [...sets.values()].sort((a, b) => oddsOf(b) - oddsOf(a));
}

/** One set's rows: each modifier's lines, every tier some way gives it, and the likeliest way's own. */
function rowsOf(best: readonly Way[], lines: readonly MarkedLine[]): ResolvedLine[] {
  const top = best.reduce((p, w) => (p.odds >= w.odds ? p : w));
  return top.parts.map((p, i) => {
    const allowed = new Set(best.map((w) => w.tiers[i]!));
    const tierNames = p.mod.tiers.filter((t) => allowed.has(t)).map((t) => t.name);
    return {
      lines: p.on.map((o) => lines[o.at]!.line), modIds: [p.mod.id], modId: p.mod.id, values: p.on.flatMap((o) => o.values),
      tiersOf: new Map([[p.mod.id, tierNames]]), tierNames, tierName: tierNames.length === 1 ? tierNames[0]! : undefined,
      sanctified: false, likely: top.tiers[i]!.name,
    };
  });
}
